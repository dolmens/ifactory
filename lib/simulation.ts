import type { Database } from "./database";
import { getSimulationIntervalMs, isSimulationEnabled } from "./simulation-config";
import type { Device, InjectedFault, Tag } from "./types";

const SECOND_LIMIT = 60 * 60;
const FAULT_STATE_KEY = "scada_faults";

type FaultState = Record<string, { startedAt: string }>;

type FaultScenario = {
  code: string;
  title: string;
  deviceId: string;
  tagId: string;
  alarmCode: string;
  value: number;
  recoveryValue: number;
  jitter: number;
  message: string;
};

export const faultScenarios: FaultScenario[] = [
  {
    code: "coolant_low",
    title: "冷却液低液位",
    deviceId: "coolant-tank-01",
    tagId: "coolant-level",
    alarmCode: "COOLANT_LOW",
    value: 8.8,
    recoveryValue: 62,
    jitter: 0.4,
    message: "注入冷却液低液位，触发 CNC 启动限制和低液位报警。"
  },
  {
    code: "spindle_hot",
    title: "主轴温度过高",
    deviceId: "cnc-mill-01",
    tagId: "mill-spindle-temp",
    alarmCode: "SPINDLE_HOT",
    value: 95,
    recoveryValue: 68,
    jitter: 1.2,
    message: "注入加工中心主轴高温，触发冷却风机联动。"
  },
  {
    code: "hydraulic_low",
    title: "液压压力不足",
    deviceId: "hydraulic-01",
    tagId: "hydraulic-pressure",
    alarmCode: "HYD_LOW",
    value: 3.6,
    recoveryValue: 5.6,
    jitter: 0.08,
    message: "注入液压压力不足，触发钻孔攻丝单元保护停机。"
  },
  {
    code: "air_high",
    title: "气源压力偏高",
    deviceId: "air-compressor-01",
    tagId: "air-pressure",
    alarmCode: "AIR_HIGH",
    value: 0.82,
    recoveryValue: 0.62,
    jitter: 0.02,
    message: "注入气源压力偏高，触发泄压阀联动。"
  },
  {
    code: "chip_block",
    title: "排屑机堵转",
    deviceId: "chip-conveyor-01",
    tagId: "chip-conveyor-load",
    alarmCode: "CHIP_BLOCK",
    value: 98,
    recoveryValue: 44,
    jitter: 2,
    message: "注入排屑机堵转负载，触发排屑机停机保护。"
  },
  {
    code: "furnace_over",
    title: "热处理炉超温",
    deviceId: "furnace-01",
    tagId: "furnace-temp",
    alarmCode: "FURNACE_OVER",
    value: 768,
    recoveryValue: 680,
    jitter: 4,
    message: "注入热处理炉超温，触发加热停止保护。"
  },
  {
    code: "spindle_vibration",
    title: "主轴振动偏高",
    deviceId: "cnc-lathe-01",
    tagId: "lathe-vibration",
    alarmCode: "SPINDLE_VIB",
    value: 10.8,
    recoveryValue: 3.4,
    jitter: 0.25,
    message: "注入 1# CNC 车床主轴振动偏高报警。"
  }
];

export async function runSimulation(database: Database) {
  if (!isSimulationEnabled("SCADA")) return;

  const nowMs = Date.now();
  const state = (await database.prepare("SELECT value_json FROM simulation_state WHERE key = 'last_tick'").get()) as
    | { value_json: string }
    | undefined;
  const lastTick = state ? Number(JSON.parse(state.value_json)) : nowMs;
  const elapsedMs = nowMs - lastTick;
  const minIntervalMs = getSimulationIntervalMs("SCADA");
  if (elapsedMs < minIntervalMs) return;

  const steps = Math.max(1, Math.min(4, Math.floor(elapsedMs / 1000)));

  for (let i = 0; i < steps; i++) {
    await tick(database, new Date(lastTick + (i + 1) * 1000));
  }

  const now = new Date().toISOString();
  await database
    .prepare(
      "INSERT INTO simulation_state(key, value_json, updated_at) VALUES ('last_tick', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
    )
    .run(JSON.stringify(nowMs), now);

  await cleanup(database);
}

async function tick(database: Database, date: Date) {
  const now = date.toISOString();
  await updateDeviceStates(database, now);
  await updateTagValues(database, now);
  await applyRules(database, now);
}

async function updateDeviceStates(database: Database, now: string) {
  const devices = (await database.prepare("SELECT * FROM devices").all()) as Device[];
  const update = database.prepare(`
    UPDATE devices
    SET actual_state = ?, runtime_seconds = ?, current_speed_percent = ?, health_score = ?, updated_at = ?
    WHERE id = ?
  `);

  for (const device of devices) {
    let actual = device.actual_state;
    if (device.online_status === "offline" || device.interlock_state === "blocked") {
      actual = "stopped";
    } else if (device.command_state === "run" && actual === "stopped") {
      actual = "starting";
    } else if (device.command_state === "run" && actual === "starting") {
      actual = "running";
    } else if (device.command_state === "stop" && actual === "running") {
      actual = "stopping";
    } else if (device.command_state === "stop" && actual === "stopping") {
      actual = "stopped";
    }

    const target = actual === "running" || actual === "starting" ? device.target_speed_percent : 0;
    const speed = approach(device.current_speed_percent, target, 9);
    const runtime = actual === "running" ? device.runtime_seconds + 1 : device.runtime_seconds;
    const health = clamp(device.health_score - (actual === "running" ? 0.0008 : 0.0001), 55, 100);

    await update.run(actual, runtime, round(speed), round(health, 2), now, device.id);
  }
}

async function updateTagValues(database: Database, now: string) {
  const devices = Object.fromEntries(((await database.prepare("SELECT * FROM devices").all()) as Device[]).map((device) => [device.id, device]));
  const tags = (await database.prepare("SELECT * FROM tags WHERE enabled = 1").all()) as Tag[];
  const faults = await readFaultState(database);
  const update = database.prepare("UPDATE tags SET current_value = ? WHERE id = ?");
  const insertReading = database.prepare("INSERT INTO tag_readings(tag_id, value, granularity, recorded_at) VALUES (?, ?, 'second', ?)");

  for (const tag of tags) {
    const device = devices[tag.device_id];
    const running = device?.actual_state === "running";
    const speed = device?.current_speed_percent ?? 0;
    let next = tag.current_value;

    switch (tag.id) {
      case "coolant-level":
        next += (devices["coolant-pump-01"]?.actual_state === "running" ? -0.018 : 0.012) + jitter(0.06);
        next = clamp(next, 8, 94);
        break;
      case "coolant-concentration":
        next = clamp(next + jitter(0.02), 4, 13);
        break;
      case "coolant-flow":
        next = approach(next, running ? 45 + jitter(4) : 0, 5);
        break;
      case "hydraulic-pressure":
        next = approach(next, running ? 5.6 + jitter(0.12) : 1.2, 0.18);
        if (Math.random() < 0.003) next -= 1.2;
        break;
      case "air-pressure":
        next = approach(next, running ? 0.62 + jitter(0.04) : 0.28, 0.04);
        if (devices["relief-valve-01"]?.actual_state === "running") next -= 0.08;
        break;
      case "lathe-spindle-temp":
      case "mill-spindle-temp":
        next = approach(next, running ? 58 + speed * 0.24 + jitter(1.1) : 34, 1.1);
        break;
      case "lathe-spindle-load":
      case "mill-spindle-load":
        next = approach(next, running ? speed * 0.78 + 12 + jitter(5) : 0, 7);
        break;
      case "lathe-vibration":
        next = approach(next, running ? 2.1 + speed * 0.035 + jitter(0.25) : 0.7, 0.22);
        if (Math.random() < 0.004) next += 2.8;
        break;
      case "mill-feed":
        next = approach(next, running ? 90 + jitter(6) : 0, 8);
        break;
      case "tool-life":
        next = clamp(next - (devices["cnc-mill-01"]?.actual_state === "running" ? 0.01 : 0.001), 4, 100);
        break;
      case "work-conveyor-speed":
      case "chip-conveyor-speed":
        next = approach(next, speed, 10);
        break;
      case "work-conveyor-current":
        next = approach(next, running ? 3.2 + speed * 0.085 + jitter(0.8) : 0.2, 1.2);
        break;
      case "chip-conveyor-load":
        next = approach(next, running ? 36 + speed * 0.28 + jitter(7) : 12 + jitter(1), 5);
        if (Math.random() < 0.004) next += 25;
        break;
      case "furnace-temp":
        next = approach(next, running ? 680 + jitter(12) : 120, 8);
        if (Math.random() < 0.004) next += 32;
        break;
      case "washing-pressure":
        next = approach(next, running ? 0.38 + jitter(0.04) : 0.08, 0.04);
        break;
      case "cycle-time":
        next = approach(next, devices["cnc-lathe-01"]?.actual_state === "running" ? 48 + jitter(4) : 0, 4);
        break;
      case "quality-rate":
        next = clamp(97.2 + jitter(0.4) - (Number(await tagValue(database, "lathe-vibration")) > 7 ? 3 : 0), 88, 99.8);
        break;
      default:
        next = clamp(next + jitter(1), 0, 100);
    }

    next = applyFaultOverride(tag.id, next, faults);
    next = round(next, tag.unit === "MPa" ? 2 : 1);
    await update.run(next, tag.id);
    await insertReading.run(tag.id, next, now);
  }
}

async function applyRules(database: Database, now: string) {
  const enabledRules = new Set(
    ((await database.prepare("SELECT code FROM control_rules WHERE enabled = 1").all()) as Array<{ code: string }>).map((rule) => rule.code)
  );

  const coolantLevel = Number(await tagValue(database, "coolant-level"));
  const spindleTemp = Math.max(Number(await tagValue(database, "lathe-spindle-temp")), Number(await tagValue(database, "mill-spindle-temp")));
  const hydraulicPressure = Number(await tagValue(database, "hydraulic-pressure"));
  const airPressure = Number(await tagValue(database, "air-pressure"));
  const chipLoad = Number(await tagValue(database, "chip-conveyor-load"));
  const conveyorSpeed = Number(await tagValue(database, "work-conveyor-speed"));
  const conveyorCurrent = Number(await tagValue(database, "work-conveyor-current"));
  const furnaceTemp = Number(await tagValue(database, "furnace-temp"));
  const vibration = Number(await tagValue(database, "lathe-vibration"));

  if (enabledRules.has("COOLANT_LOW_LIMIT")) {
    if (coolantLevel < 25) {
      await raiseAlarm(database, "coolant-tank-01", "coolant-level", "COOLANT_LOW", "冷却液液位偏低", "冷却液液位不足，CNC 启动受到限制。", coolantLevel < 12 ? "critical" : "warning", coolantLevel, 25, now);
      if (coolantLevel < 12) {
        await stopDevice(database, "cnc-lathe-01", "rule-coolant-low", "冷却液严重低液位，停止 1# CNC 车床。", now);
        await stopDevice(database, "cnc-mill-01", "rule-coolant-low", "冷却液严重低液位，停止 CNC 加工中心。", now);
      }
    } else {
      await clearAlarm(database, "COOLANT_LOW", now);
    }
  }

  if (enabledRules.has("SPINDLE_HIGH_TEMP")) {
    if (spindleTemp > 80) {
      await raiseAlarm(database, "cnc-mill-01", "mill-spindle-temp", "SPINDLE_HOT", "主轴温度过高", "主轴温度超过阈值，冷却风机已接管。", spindleTemp > 92 ? "critical" : "warning", spindleTemp, 80, now);
      await startDevice(database, "cooling-fan-01", "rule-spindle-hot", "主轴温度过高，启动冷却风机。", now);
    } else if (spindleTemp < 65) {
      await clearAlarm(database, "SPINDLE_HOT", now);
      await stopDevice(database, "cooling-fan-01", "rule-spindle-hot", "主轴温度恢复，停止冷却风机。", now);
    }
  }

  if (enabledRules.has("HYD_PRESSURE_LOW")) {
    if (hydraulicPressure < 4.5) {
      await raiseAlarm(database, "hydraulic-01", "hydraulic-pressure", "HYD_LOW", "液压压力不足", "液压压力不足，相关加工设备已保护停机。", "critical", hydraulicPressure, 4.5, now);
      await stopDevice(database, "drill-tap-01", "rule-hydraulic-low", "液压压力不足，停止钻孔攻丝单元。", now);
    } else {
      await clearAlarm(database, "HYD_LOW", now);
    }
  }

  if (airPressure > 0.75) {
    await raiseAlarm(database, "air-compressor-01", "air-pressure", "AIR_HIGH", "气源压力偏高", "气源压力超过上限，泄压阀已打开。", "warning", airPressure, 0.75, now);
    await startDevice(database, "relief-valve-01", null, "气压偏高，打开泄压阀。", now);
  } else if (airPressure < 0.55) {
    await clearAlarm(database, "AIR_HIGH", now);
    await stopDevice(database, "relief-valve-01", null, "气压恢复，关闭泄压阀。", now);
  }

  if (enabledRules.has("CHIP_CONVEYOR_BLOCK")) {
    if (chipLoad > 92) {
      await raiseAlarm(database, "chip-conveyor-01", "chip-conveyor-load", "CHIP_BLOCK", "排屑机堵转", "排屑机负载异常升高，设备已停止。", "emergency", chipLoad, 92, now);
      await stopDevice(database, "chip-conveyor-01", "rule-chip-block", "排屑机堵转，停止设备。", now);
    } else if (chipLoad < 70) {
      await clearAlarm(database, "CHIP_BLOCK", now);
    }
  }

  if (enabledRules.has("WORK_CONVEYOR_LOAD") && conveyorSpeed > 80 && conveyorCurrent > 12) {
    await setDeviceSpeed(database, "work-conveyor-01", 60, "rule-conveyor-load", "工件输送线负载偏高，自动降速到 60%。", now);
  }

  if (enabledRules.has("FURNACE_OVER_TEMP")) {
    if (furnaceTemp > 735) {
      await raiseAlarm(database, "furnace-01", "furnace-temp", "FURNACE_OVER", "热处理炉温度超限", "热处理炉温度超过工艺上限，加热已停止。", furnaceTemp > 760 ? "emergency" : "critical", furnaceTemp, 735, now);
      await stopDevice(database, "furnace-01", "rule-furnace-hot", "热处理炉超温，停止加热。", now);
    } else if (furnaceTemp < 710) {
      await clearAlarm(database, "FURNACE_OVER", now);
    }
  }

  if (vibration > 7.5) {
    await raiseAlarm(database, "cnc-lathe-01", "lathe-vibration", "SPINDLE_VIB", "主轴振动偏高", "主轴振动持续偏高，建议检查刀具与夹具状态。", vibration > 10 ? "critical" : "warning", vibration, 7.5, now);
  } else if (vibration < 5.5) {
    await clearAlarm(database, "SPINDLE_VIB", now);
  }
}

export async function commandDevice(database: Database, deviceId: string, command: "run" | "stop") {
  const device = (await database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId)) as Device | undefined;
  if (!device) {
    return { ok: false, message: "设备不存在" };
  }
  if (device.online_status === "offline" || device.interlock_state === "blocked" || device.mode === "maintenance") {
    return { ok: false, message: "设备当前不允许操作" };
  }

  const now = new Date().toISOString();
  await database
    .prepare("UPDATE devices SET command_state = ?, mode = 'manual', updated_at = ? WHERE id = ?")
    .run(command, now, deviceId);
  await insertAction(database, null, deviceId, "manual", "command", device.command_state, command, null, "success", `手动${command === "run" ? "启动" : "停止"} ${device.name}`, now);
  return { ok: true };
}

export async function setManualSpeed(database: Database, deviceId: string, targetSpeedPercent: number) {
  const device = (await database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId)) as Device | undefined;
  if (!device) {
    return { ok: false, message: "设备不存在" };
  }
  if (device.online_status === "offline" || device.interlock_state === "blocked" || device.mode === "maintenance") {
    return { ok: false, message: "设备当前不允许调速" };
  }

  const value = clamp(targetSpeedPercent, 0, 100);
  const now = new Date().toISOString();
  await database.prepare("UPDATE devices SET target_speed_percent = ?, mode = 'manual', updated_at = ? WHERE id = ?").run(value, now, deviceId);
  await insertAction(database, null, deviceId, "manual", "set_speed", String(device.target_speed_percent), String(value), value, "success", `手动设定 ${device.name} 速度为 ${value}%`, now);
  return { ok: true };
}

export async function injectFault(database: Database, faultCode: string) {
  const scenario = faultScenarios.find((item) => item.code === faultCode);
  if (!scenario) {
    return { ok: false, message: "故障类型不存在" };
  }

  const now = new Date().toISOString();
  const state = await readFaultState(database);
  state[scenario.code] = state[scenario.code] ?? { startedAt: now };
  await writeFaultState(database, state, now);
  await database.prepare("UPDATE tags SET current_value = ? WHERE id = ?").run(scenario.value, scenario.tagId);
  await database
    .prepare("INSERT INTO tag_readings(tag_id, value, granularity, recorded_at) VALUES (?, ?, 'second', ?)")
    .run(scenario.tagId, scenario.value, now);
  await insertAction(database, null, scenario.deviceId, "manual", "inject_fault", null, scenario.code, scenario.value, "success", scenario.message, now);
  return { ok: true, faults: await getInjectedFaults(database) };
}

export async function clearInjectedFault(database: Database, faultCode: string) {
  const scenario = faultScenarios.find((item) => item.code === faultCode);
  if (!scenario) {
    return { ok: false, message: "故障类型不存在" };
  }

  const now = new Date().toISOString();
  const state = await readFaultState(database);
  delete state[scenario.code];
  await writeFaultState(database, state, now);
  await database.prepare("UPDATE tags SET current_value = ? WHERE id = ?").run(scenario.recoveryValue, scenario.tagId);
  await database
    .prepare("INSERT INTO tag_readings(tag_id, value, granularity, recorded_at) VALUES (?, ?, 'second', ?)")
    .run(scenario.tagId, scenario.recoveryValue, now);
  await clearAlarm(database, scenario.alarmCode, now);
  await insertAction(database, null, scenario.deviceId, "manual", "clear_fault", scenario.code, null, scenario.recoveryValue, "success", `恢复${scenario.title}注入。`, now);
  return { ok: true, faults: await getInjectedFaults(database) };
}

export async function clearAllInjectedFaults(database: Database) {
  const now = new Date().toISOString();
  const state = await readFaultState(database);
  for (const code of Object.keys(state)) {
    const scenario = faultScenarios.find((item) => item.code === code);
    if (!scenario) continue;
    await database.prepare("UPDATE tags SET current_value = ? WHERE id = ?").run(scenario.recoveryValue, scenario.tagId);
    await database
      .prepare("INSERT INTO tag_readings(tag_id, value, granularity, recorded_at) VALUES (?, ?, 'second', ?)")
      .run(scenario.tagId, scenario.recoveryValue, now);
    await clearAlarm(database, scenario.alarmCode, now);
    await insertAction(database, null, scenario.deviceId, "manual", "clear_fault", scenario.code, null, scenario.recoveryValue, "success", `恢复${scenario.title}注入。`, now);
  }
  await writeFaultState(database, {}, now);
  return { ok: true, faults: [] };
}

export async function getInjectedFaults(database: Database): Promise<InjectedFault[]> {
  const state = await readFaultState(database);
  return Object.entries(state)
    .map(([code, value]) => {
      const scenario = faultScenarios.find((item) => item.code === code);
      if (!scenario) return null;
      return {
        code: scenario.code,
        title: scenario.title,
        device_id: scenario.deviceId,
        tag_id: scenario.tagId,
        value: scenario.value,
        started_at: value.startedAt
      };
    })
    .filter((item): item is InjectedFault => Boolean(item));
}

export async function acknowledgeAlarm(database: Database, alarmId: number) {
  const now = new Date().toISOString();
  await database
    .prepare("UPDATE alarms SET status = 'acknowledged', acknowledged_at = ?, updated_at = ? WHERE id = ? AND status = 'active'")
    .run(now, now, alarmId);
}

export async function toggleRule(database: Database, ruleId: string) {
  await database.prepare("UPDATE control_rules SET enabled = CASE enabled WHEN 1 THEN 0 ELSE 1 END WHERE id = ?").run(ruleId);
}

async function startDevice(database: Database, deviceId: string, ruleId: string | null, message: string, now: string) {
  await setCommand(database, deviceId, "run", ruleId, message, now);
}

async function stopDevice(database: Database, deviceId: string, ruleId: string | null, message: string, now: string) {
  await setCommand(database, deviceId, "stop", ruleId, message, now);
}

async function setCommand(database: Database, deviceId: string, command: "run" | "stop", ruleId: string | null, message: string, now: string) {
  const device = (await database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId)) as Device | undefined;
  if (!device || device.mode !== "auto" || device.command_state === command) {
    return;
  }
  await database.prepare("UPDATE devices SET command_state = ?, updated_at = ? WHERE id = ?").run(command, now, deviceId);
  if (ruleId) await database.prepare("UPDATE control_rules SET last_triggered_at = ? WHERE id = ?").run(now, ruleId);
  await insertAction(database, ruleId, deviceId, "rule", "command", device.command_state, command, null, "success", message, now);
}

async function setDeviceSpeed(database: Database, deviceId: string, speed: number, ruleId: string, message: string, now: string) {
  const device = (await database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId)) as Device | undefined;
  if (!device || device.mode !== "auto" || Math.abs(device.target_speed_percent - speed) < 1) {
    return;
  }
  await database.prepare("UPDATE devices SET target_speed_percent = ?, updated_at = ? WHERE id = ?").run(speed, now, deviceId);
  await database.prepare("UPDATE control_rules SET last_triggered_at = ? WHERE id = ?").run(now, ruleId);
  await insertAction(database, ruleId, deviceId, "rule", "set_speed", String(device.target_speed_percent), String(speed), speed, "success", message, now);
}

async function raiseAlarm(
  database: Database,
  deviceId: string,
  tagId: string | null,
  code: string,
  title: string,
  message: string,
  severity: string,
  value: number,
  threshold: number,
  now: string
) {
  const active = (await database
    .prepare("SELECT id FROM alarms WHERE alarm_code = ? AND status != 'cleared' ORDER BY triggered_at DESC LIMIT 1")
    .get(code)) as { id: number } | undefined;
  if (active) {
    await database
      .prepare("UPDATE alarms SET severity = ?, value = ?, threshold = ?, updated_at = ? WHERE id = ?")
      .run(severity, value, threshold, now, active.id);
    return;
  }
  await database
    .prepare(
      "INSERT INTO alarms(device_id, tag_id, alarm_code, title, message, severity, status, value, threshold, triggered_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)"
    )
    .run(deviceId, tagId, code, title, message, severity, value, threshold, now, now, now);
}

async function clearAlarm(database: Database, code: string, now: string) {
  await database
    .prepare("UPDATE alarms SET status = 'cleared', cleared_at = ?, updated_at = ? WHERE alarm_code = ? AND status != 'cleared'")
    .run(now, now, code);
}

async function insertAction(
  database: Database,
  ruleId: string | null,
  deviceId: string,
  source: string,
  actionType: string,
  fromState: string | null,
  toState: string | null,
  setpointValue: number | null,
  result: string,
  message: string,
  now: string
) {
  await database
    .prepare(
      "INSERT INTO control_actions(rule_id, device_id, source, action_type, from_state, to_state, setpoint_value, result, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(ruleId, deviceId, source, actionType, fromState, toState, setpointValue, result, message, now);
}

function applyFaultOverride(tagId: string, value: number, faults: FaultState) {
  const scenario = faultScenarios.find((item) => item.tagId === tagId && faults[item.code]);
  if (!scenario) {
    return value;
  }
  return scenario.value + jitter(scenario.jitter);
}

async function readFaultState(database: Database): Promise<FaultState> {
  const row = (await database.prepare("SELECT value_json FROM simulation_state WHERE key = ?").get(FAULT_STATE_KEY)) as
    | { value_json: string }
    | undefined;
  if (!row) {
    return {};
  }
  try {
    const parsed = JSON.parse(row.value_json) as FaultState;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeFaultState(database: Database, state: FaultState, now: string) {
  await database
    .prepare(
      "INSERT INTO simulation_state(key, value_json, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
    )
    .run(FAULT_STATE_KEY, JSON.stringify(state), now);
}

async function tagValue(database: Database, tagId: string) {
  const tag = (await database.prepare("SELECT current_value FROM tags WHERE id = ?").get(tagId)) as { current_value: number } | undefined;
  return tag?.current_value ?? 0;
}

async function cleanup(database: Database) {
  await database.prepare("DELETE FROM tag_readings WHERE granularity = 'second' AND recorded_at < datetime('now', '-1 hour')").run();
  await database.prepare("DELETE FROM tag_readings WHERE granularity = 'minute' AND recorded_at < datetime('now', '-7 days')").run();
  await database.prepare("DELETE FROM alarms WHERE status = 'cleared' AND cleared_at < datetime('now', '-90 days')").run();
  await database.prepare("DELETE FROM control_actions WHERE created_at < datetime('now', '-90 days')").run();
}

function approach(current: number, target: number, step: number) {
  if (Math.abs(current - target) <= step) {
    return target;
  }
  return current + Math.sign(target - current) * step;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function jitter(amount: number) {
  return (Math.random() - 0.5) * amount;
}

function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
