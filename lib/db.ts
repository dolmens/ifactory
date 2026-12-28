import fs from "node:fs";
import path from "node:path";
import {
  createDatabase,
  createReadyDatabase,
  isLocalDatabaseUrl,
  resolveDatabaseConfig,
  shouldAutoSeedDatabase,
  shouldAutoSetupDatabase,
  type Database
} from "./database";
import type { Alarm, ControlAction, ControlRule, Device, Snapshot, Tag } from "./types";
import { getInjectedFaults, runSimulation } from "./simulation";
import { initializeMesSchema, seedMesIfNeeded } from "./mes-simulation";
import { initializeErpSchema, seedErpIfNeeded } from "./erp-simulation";
import { ensureDefaultPurchaseAgent, initializeErpAiSchema } from "./erp-ai";

const dataDir = path.join(process.cwd(), "data");
const databaseConfig = resolveDatabaseConfig();
const localDatabase = isLocalDatabaseUrl(databaseConfig.url);
const autoSetupDatabase = shouldAutoSetupDatabase();

let databaseInstance: Database | null = null;
let readyPromise: Promise<void> | null = null;

export function db(): Database {
  if (!databaseInstance) {
    if (localDatabase && databaseConfig.url.startsWith("file:")) {
      fs.mkdirSync(dataDir, { recursive: true });
    }

    const rawDatabase = createDatabase(databaseConfig);
    readyPromise = autoSetupDatabase
      ? initializeDatabase(rawDatabase)
      : Promise.resolve().then(() => {
          console.info("[db] 已跳过启动自动建表和播种；如需初始化，请执行 npm run db:seed 或 npm run db:reseed:turso。");
        });
    databaseInstance = createReadyDatabase(rawDatabase, readyPromise);
  }

  return databaseInstance;
}

export async function setupDatabase(
  database: Database,
  options: { seed?: boolean } = {}
) {
  const seed = options.seed ?? shouldAutoSeedDatabase();

  if (isLocalDatabaseUrl(databaseConfig.url)) {
    await database.exec("PRAGMA journal_mode = WAL");
    await database.exec("PRAGMA foreign_keys = ON");
  }

  await initializeSchema(database);
  await initializeMesSchema(database);
  await initializeErpSchema(database);
  await initializeErpAiSchema(database);
  await ensureDefaultPurchaseAgent(database);

  if (seed) {
    await seedIfNeeded(database);
    await seedMesIfNeeded(database);
    await seedErpIfNeeded(database);
  }
}

async function initializeDatabase(database: Database) {
  await setupDatabase(database);
}

async function initializeSchema(database: Database) {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS devices (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      device_type TEXT NOT NULL,
      area TEXT NOT NULL,
      process_stage TEXT NOT NULL,
      mode TEXT NOT NULL,
      command_state TEXT NOT NULL,
      actual_state TEXT NOT NULL,
      online_status TEXT NOT NULL,
      interlock_state TEXT NOT NULL,
      health_score REAL NOT NULL,
      runtime_seconds INTEGER NOT NULL,
      current_speed_percent REAL NOT NULL,
      target_speed_percent REAL NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tags (
      id TEXT PRIMARY KEY,
      device_id TEXT NOT NULL,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      tag_type TEXT NOT NULL,
      unit TEXT NOT NULL,
      current_value REAL NOT NULL,
      warning_low REAL,
      warning_high REAL,
      critical_low REAL,
      critical_high REAL,
      enabled INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (device_id) REFERENCES devices(id)
    );

    CREATE TABLE IF NOT EXISTS tag_readings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag_id TEXT NOT NULL,
      value REAL NOT NULL,
      granularity TEXT NOT NULL,
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (tag_id) REFERENCES tags(id)
    );

    CREATE TABLE IF NOT EXISTS alarms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_id TEXT NOT NULL,
      tag_id TEXT,
      alarm_code TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      value REAL,
      threshold REAL,
      triggered_at TEXT NOT NULL,
      acknowledged_at TEXT,
      cleared_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (device_id) REFERENCES devices(id),
      FOREIGN KEY (tag_id) REFERENCES tags(id)
    );

    CREATE TABLE IF NOT EXISTS control_rules (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL,
      enabled INTEGER NOT NULL,
      priority INTEGER NOT NULL,
      last_triggered_at TEXT
    );

    CREATE TABLE IF NOT EXISTS control_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      rule_id TEXT,
      device_id TEXT NOT NULL,
      source TEXT NOT NULL,
      action_type TEXT NOT NULL,
      from_state TEXT,
      to_state TEXT,
      setpoint_value REAL,
      result TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (device_id) REFERENCES devices(id),
      FOREIGN KEY (rule_id) REFERENCES control_rules(id)
    );

    CREATE TABLE IF NOT EXISTS simulation_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tag_readings_tag_time ON tag_readings(tag_id, recorded_at);
    CREATE INDEX IF NOT EXISTS idx_alarms_status_time ON alarms(status, triggered_at);
    CREATE INDEX IF NOT EXISTS idx_control_actions_device_time ON control_actions(device_id, created_at);
  `);
}

async function seedIfNeeded(database: Database) {
  const count = (await database.prepare("SELECT COUNT(*) AS count FROM devices").get()) as { count: number };
  if (count.count > 0) {
    return;
  }

  const now = new Date().toISOString();
  const devices = [
    ["cnc-lathe-01", "1# CNC 车床", "CNC-L-01", "cnc_lathe", "机加工一区", "CNC 车削", "auto", "run", "running", 88, 92],
    ["cnc-lathe-02", "2# CNC 车床", "CNC-L-02", "cnc_lathe", "机加工一区", "CNC 车削", "auto", "run", "running", 76, 84],
    ["cnc-mill-01", "1# CNC 加工中心", "CNC-M-01", "cnc_machining_center", "机加工二区", "CNC 铣削", "auto", "run", "running", 82, 89],
    ["drill-tap-01", "钻孔攻丝单元", "DRILL-TAP-01", "drilling_tapping_station", "机加工二区", "钻孔/攻丝", "auto", "run", "running", 70, 86],
    ["grinder-01", "精磨单元", "GRIND-01", "grinder", "精加工区", "磨削", "auto", "stop", "stopped", 0, 81],
    ["deburr-01", "去毛刺单元", "DEBURR-01", "deburring_machine", "精加工区", "去毛刺", "auto", "run", "running", 64, 87],
    ["coolant-tank-01", "中央冷却液箱", "COOLANT-T-01", "coolant_tank", "公辅区域", "冷却液系统", "auto", "run", "running", 0, 91],
    ["coolant-pump-01", "冷却液循环泵", "COOLANT-P-01", "coolant_pump", "公辅区域", "冷却液系统", "auto", "run", "running", 78, 90],
    ["lubrication-pump-01", "集中润滑泵", "LUBE-P-01", "lubrication_pump", "公辅区域", "润滑系统", "auto", "run", "running", 55, 88],
    ["hydraulic-01", "液压站", "HYD-01", "hydraulic_station", "公辅区域", "液压系统", "auto", "run", "running", 0, 84],
    ["air-compressor-01", "空压机", "AIR-C-01", "air_compressor", "公辅区域", "气源系统", "auto", "run", "running", 0, 86],
    ["chip-conveyor-01", "1# 排屑机", "CHIP-C-01", "chip_conveyor", "机加工一区", "排屑", "auto", "run", "running", 58, 78],
    ["work-conveyor-01", "工件输送线", "WORK-C-01", "conveyor", "物流通道", "工件转运", "auto", "run", "running", 62, 85],
    ["washing-01", "零件清洗机", "WASH-01", "washing_machine", "清洗区", "清洗/冷却", "auto", "run", "running", 66, 83],
    ["furnace-01", "热处理炉", "FURNACE-01", "heat_treatment_furnace", "热处理区", "热处理", "auto", "run", "running", 0, 79],
    ["cmm-01", "三坐标检测机", "CMM-01", "cmm", "检测区", "尺寸检测", "auto", "run", "running", 0, 93],
    ["vision-01", "视觉检测站", "VISION-01", "vision_inspection", "检测区", "外观检测", "auto", "run", "running", 0, 89],
    ["robot-load-01", "上下料机械手", "ROBOT-L-01", "loading_robot", "机加工一区", "自动上料", "auto", "run", "running", 72, 87],
    ["cooling-fan-01", "主轴冷却风机", "FAN-CNC-01", "fan", "机加工一区", "主轴冷却", "auto", "stop", "stopped", 0, 90],
    ["relief-valve-01", "气路泄压阀", "VALVE-AIR-01", "valve", "公辅区域", "气源系统", "auto", "stop", "stopped", 0, 86]
  ] as const;

  const insertDevice = database.prepare(`
    INSERT INTO devices VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'online', 'clear', ?, 0, ?, ?, ?)
  `);
  for (const device of devices) {
    const [id, name, code, type, area, stage, mode, command, actual, speed, health] = device;
    await insertDevice.run(id, name, code, type, area, stage, mode, command, actual, health, speed, speed, now);
  }

  const tags: Array<[string, string, string, string, string, string, number, number | null, number | null, number | null, number | null]> = [
    ["coolant-level", "coolant-tank-01", "冷却液液位", "COOLANT_LEVEL", "level", "%", 62, 25, 88, 12, 95],
    ["coolant-concentration", "coolant-tank-01", "冷却液浓度", "COOLANT_CONC", "coolant_concentration", "%", 7.8, 5, 11, 3.5, 13],
    ["coolant-flow", "coolant-pump-01", "冷却液流量", "COOLANT_FLOW", "flow", "L/min", 44, 18, 72, 8, 90],
    ["hydraulic-pressure", "hydraulic-01", "液压压力", "HYD_PRESS", "pressure", "MPa", 5.6, 4.5, 7.2, 3.8, 8],
    ["air-pressure", "air-compressor-01", "气源压力", "AIR_PRESS", "pressure", "MPa", 0.62, 0.45, 0.75, 0.35, 0.82],
    ["lathe-spindle-temp", "cnc-lathe-01", "1# 车床主轴温度", "LATHE1_TEMP", "temperature", "°C", 63, null, 80, null, 92],
    ["lathe-spindle-load", "cnc-lathe-01", "1# 车床主轴负载", "LATHE1_LOAD", "spindle_load", "%", 58, null, 86, null, 95],
    ["lathe-vibration", "cnc-lathe-01", "1# 车床振动", "LATHE1_VIB", "vibration", "mm/s", 3.4, null, 7.5, null, 10],
    ["mill-spindle-temp", "cnc-mill-01", "加工中心主轴温度", "MILL1_TEMP", "temperature", "°C", 68, null, 80, null, 92],
    ["mill-spindle-load", "cnc-mill-01", "加工中心主轴负载", "MILL1_LOAD", "spindle_load", "%", 66, null, 88, null, 96],
    ["mill-feed", "cnc-mill-01", "加工中心进给倍率", "MILL1_FEED", "feed_override", "%", 92, 50, 120, 30, 140],
    ["tool-life", "cnc-mill-01", "当前刀具寿命", "MILL1_TOOL_LIFE", "tool_life", "%", 74, 18, null, 8, null],
    ["work-conveyor-speed", "work-conveyor-01", "工件输送线速度", "WORK_CONV_SPEED", "speed", "%", 62, 0, 100, 0, 100],
    ["work-conveyor-current", "work-conveyor-01", "工件输送线电流", "WORK_CONV_CUR", "current", "A", 8.4, null, 15, null, 18],
    ["chip-conveyor-speed", "chip-conveyor-01", "排屑机速度", "CHIP_CONV_SPEED", "speed", "%", 58, 0, 100, 0, 100],
    ["chip-conveyor-load", "chip-conveyor-01", "排屑机负载", "CHIP_CONV_LOAD", "spindle_load", "%", 44, null, 82, null, 92],
    ["furnace-temp", "furnace-01", "热处理炉温度", "FURNACE_TEMP", "temperature", "°C", 680, 520, 735, 450, 760],
    ["washing-pressure", "washing-01", "清洗压力", "WASH_PRESS", "pressure", "MPa", 0.38, 0.22, 0.62, 0.12, 0.72],
    ["cycle-time", "cnc-lathe-01", "加工节拍", "LATHE1_CYCLE", "cycle_time", "s", 47, 25, 80, 18, 100],
    ["quality-rate", "cmm-01", "尺寸合格率", "CMM_QUALITY", "quality_rate", "%", 97.4, 94, null, 90, null]
  ];

  const insertTag = database.prepare(`
    INSERT INTO tags VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);
  for (const tag of tags) {
    await insertTag.run(...tag);
  }

  const rules = [
    ["rule-coolant-low", "冷却液低液位限制加工", "COOLANT_LOW_LIMIT", "冷却液低于 25% 时限制 CNC 启动，并生成低液位报警。", 1, 10],
    ["rule-spindle-hot", "主轴高温冷却", "SPINDLE_HIGH_TEMP", "主轴温度高于 80°C 时启动冷却风机，并降低主轴负载。", 1, 20],
    ["rule-hydraulic-low", "液压压力不足停机", "HYD_PRESSURE_LOW", "液压压力低于 4.5MPa 时停止相关加工设备。", 1, 30],
    ["rule-chip-block", "排屑机堵转保护", "CHIP_CONVEYOR_BLOCK", "排屑机负载过高时停止排屑机并触发严重报警。", 1, 40],
    ["rule-conveyor-load", "工件输送线负载降速", "WORK_CONVEYOR_LOAD", "输送线负载过高且速度较快时自动降速到 60%。", 1, 50],
    ["rule-furnace-hot", "热处理炉超温保护", "FURNACE_OVER_TEMP", "热处理炉温度超过工艺上限时停止加热并启动排风。", 1, 60]
  ];

  const insertRule = database.prepare("INSERT INTO control_rules VALUES (?, ?, ?, ?, ?, ?, NULL)");
  for (const rule of rules) {
    await insertRule.run(...rule);
  }

  const insertReading = database.prepare("INSERT INTO tag_readings(tag_id, value, granularity, recorded_at) VALUES (?, ?, 'minute', ?)");
  for (let minute = 240; minute >= 0; minute--) {
    const recordedAt = new Date(Date.now() - minute * 60_000).toISOString();
    for (const tag of tags) {
      const wave = Math.sin((240 - minute) / 18 + tag[0].length) * 0.08;
      await insertReading.run(tag[0], round(tag[6] * (1 + wave), 2), recordedAt);
    }
  }

  await database.prepare("INSERT INTO simulation_state VALUES ('last_tick', ?, ?)").run(JSON.stringify(Date.now()), now);
}

export async function getSnapshot(): Promise<Snapshot> {
  const database = await db();
  await runSimulation(database);

  const devices = (await database.prepare("SELECT * FROM devices ORDER BY area, process_stage, name").all()) as Device[];
  const tags = (await database.prepare("SELECT * FROM tags WHERE enabled = 1 ORDER BY name").all()) as Tag[];
  const alarms = (await database
    .prepare("SELECT * FROM alarms WHERE status != 'cleared' ORDER BY triggered_at DESC LIMIT 20")
    .all()) as Alarm[];
  const faults = await getInjectedFaults(database);
  const rules = (await database.prepare("SELECT * FROM control_rules ORDER BY priority").all()) as ControlRule[];
  const actions = (await database
    .prepare("SELECT * FROM control_actions ORDER BY created_at DESC LIMIT 20")
    .all()) as ControlAction[];

  const totalDevices = devices.length;
  const runningDevices = devices.filter((device) => device.actual_state === "running").length;
  const onlineDevices = devices.filter((device) => device.online_status === "online").length;
  const activeAlarms = alarms.filter((alarm) => alarm.status === "active").length;
  const criticalAlarms = alarms.filter((alarm) => alarm.severity === "critical" || alarm.severity === "emergency").length;
  const controlActionsToday = (await database
    .prepare("SELECT COUNT(*) AS count FROM control_actions WHERE created_at > datetime('now', 'start of day')")
    .get()) as { count: number };
  const workshopLoad = average(tags.filter((tag) => tag.tag_type === "spindle_load").map((tag) => tag.current_value));
  const energyKw = tags
    .filter((tag) => tag.tag_type === "current" || tag.tag_type === "spindle_load")
    .reduce((sum, tag) => sum + tag.current_value * (tag.tag_type === "current" ? 0.8 : 0.35), 0);
  const healthScore = average(devices.map((device) => device.health_score));

  return {
    timestamp: new Date().toISOString(),
    overview: {
      totalDevices,
      runningDevices,
      onlineDevices,
      activeAlarms,
      criticalAlarms,
      controlActionsToday: controlActionsToday.count,
      workshopLoad: round(workshopLoad, 1),
      energyKw: round(energyKw, 1),
      healthScore: round(healthScore, 1)
    },
    devices,
    tags,
    alarms,
    faults,
    rules,
    actions,
    charts: {
      spindleLoad: await chart(database, "mill-spindle-load"),
      coolantLevel: await chart(database, "coolant-level"),
      hydraulicPressure: await chart(database, "hydraulic-pressure"),
      furnaceTemperature: await chart(database, "furnace-temp")
    }
  };
}

async function chart(database: Database, tagId: string) {
  return (await database
    .prepare(
      "SELECT recorded_at AS time, value FROM tag_readings WHERE tag_id = ? ORDER BY recorded_at DESC LIMIT 60"
    )
    .all(tagId))
    .reverse() as Array<{ time: string; value: number }>;
}

function average(values: number[]) {
  if (!values.length) {
    return 0;
  }
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
