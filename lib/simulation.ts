import { DatabaseSync } from "node:sqlite";
import type { Device, Tag } from "./types";

const SECOND_LIMIT = 60 * 60;

export function runSimulation(database: DatabaseSync) {
  const nowMs = Date.now();
  const state = database.prepare("SELECT value_json FROM simulation_state WHERE key = 'last_tick'").get() as
    | { value_json: string }
    | undefined;
  const lastTick = state ? Number(JSON.parse(state.value_json)) : nowMs;
  const steps = Math.max(1, Math.min(4, Math.floor((nowMs - lastTick) / 1000)));

  for (let i = 0; i < steps; i++) {
    tick(database, new Date(lastTick + (i + 1) * 1000));
  }

  const now = new Date().toISOString();
  database
    .prepare(
      "INSERT INTO simulation_state(key, value_json, updated_at) VALUES ('last_tick', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
    )
    .run(JSON.stringify(nowMs), now);

  cleanup(database);
}

function tick(database: DatabaseSync, date: Date) {
  const now = date.toISOString();
  updateDeviceStates(database, now);
  updateTagValues(database, now);
  applyRules(database, now);
}

function updateDeviceStates(database: DatabaseSync, now: string) {
  const devices = database.prepare("SELECT * FROM devices").all() as Device[];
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

    update.run(actual, runtime, round(speed), round(health, 2), now, device.id);
  }
}

function updateTagValues(database: DatabaseSync, now: string) {
  const devices = Object.fromEntries((database.prepare("SELECT * FROM devices").all() as Device[]).map((device) => [device.id, device]));
  const tags = database.prepare("SELECT * FROM tags WHERE enabled = 1").all() as Tag[];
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
        next = clamp(97.2 + jitter(0.4) - (Number(tagValue(database, "lathe-vibration")) > 7 ? 3 : 0), 88, 99.8);
        break;
      default:
        next = clamp(next + jitter(1), 0, 100);
    }

    next = round(next, tag.unit === "MPa" ? 2 : 1);
    update.run(next, tag.id);
    insertReading.run(tag.id, next, now);
  }
}

function applyRules(database: DatabaseSync, now: string) {
  const enabledRules = new Set(
    (database.prepare("SELECT code FROM control_rules WHERE enabled = 1").all() as Array<{ code: string }>).map((rule) => rule.code)
  );

  const coolantLevel = Number(tagValue(database, "coolant-level"));
  const spindleTemp = Math.max(Number(tagValue(database, "lathe-spindle-temp")), Number(tagValue(database, "mill-spindle-temp")));
  const hydraulicPressure = Number(tagValue(database, "hydraulic-pressure"));
  const airPressure = Number(tagValue(database, "air-pressure"));
  const chipLoad = Number(tagValue(database, "chip-conveyor-load"));
  const conveyorSpeed = Number(tagValue(database, "work-conveyor-speed"));
  const conveyorCurrent = Number(tagValue(database, "work-conveyor-current"));
  const furnaceTemp = Number(tagValue(database, "furnace-temp"));
  const vibration = Number(tagValue(database, "lathe-vibration"));

  if (enabledRules.has("COOLANT_LOW_LIMIT")) {
    if (coolantLevel < 25) {
      raiseAlarm(database, "coolant-tank-01", "coolant-level", "COOLANT_LOW", "冷却液液位偏低", "冷却液液位不足，CNC 启动受到限制。", coolantLevel < 12 ? "critical" : "warning", coolantLevel, 25, now);
      if (coolantLevel < 12) {
        stopDevice(database, "cnc-lathe-01", "rule-coolant-low", "冷却液严重低液位，停止 1# CNC 车床。", now);
        stopDevice(database, "cnc-mill-01", "rule-coolant-low", "冷却液严重低液位，停止 CNC 加工中心。", now);
      }
    } else {
      clearAlarm(database, "COOLANT_LOW", now);
    }
  }

  if (enabledRules.has("SPINDLE_HIGH_TEMP")) {
    if (spindleTemp > 80) {
      raiseAlarm(database, "cnc-mill-01", "mill-spindle-temp", "SPINDLE_HOT", "主轴温度过高", "主轴温度超过阈值，冷却风机已接管。", spindleTemp > 92 ? "critical" : "warning", spindleTemp, 80, now);
      startDevice(database, "cooling-fan-01", "rule-spindle-hot", "主轴温度过高，启动冷却风机。", now);
    } else if (spindleTemp < 65) {
      clearAlarm(database, "SPINDLE_HOT", now);
      stopDevice(database, "cooling-fan-01", "rule-spindle-hot", "主轴温度恢复，停止冷却风机。", now);
    }
  }

  if (enabledRules.has("HYD_PRESSURE_LOW")) {
    if (hydraulicPressure < 4.5) {
      raiseAlarm(database, "hydraulic-01", "hydraulic-pressure", "HYD_LOW", "液压压力不足", "液压压力不足，相关加工设备已保护停机。", "critical", hydraulicPressure, 4.5, now);
      stopDevice(database, "drill-tap-01", "rule-hydraulic-low", "液压压力不足，停止钻孔攻丝单元。", now);
    } else {
      clearAlarm(database, "HYD_LOW", now);
    }
  }

  if (airPressure > 0.75) {
    raiseAlarm(database, "air-compressor-01", "air-pressure", "AIR_HIGH", "气源压力偏高", "气源压力超过上限，泄压阀已打开。", "warning", airPressure, 0.75, now);
    startDevice(database, "relief-valve-01", null, "气压偏高，打开泄压阀。", now);
  } else if (airPressure < 0.55) {
    clearAlarm(database, "AIR_HIGH", now);
    stopDevice(database, "relief-valve-01", null, "气压恢复，关闭泄压阀。", now);
  }

  if (enabledRules.has("CHIP_CONVEYOR_BLOCK")) {
    if (chipLoad > 92) {
      raiseAlarm(database, "chip-conveyor-01", "chip-conveyor-load", "CHIP_BLOCK", "排屑机堵转", "排屑机负载异常升高，设备已停止。", "emergency", chipLoad, 92, now);
      stopDevice(database, "chip-conveyor-01", "rule-chip-block", "排屑机堵转，停止设备。", now);
    } else if (chipLoad < 70) {
      clearAlarm(database, "CHIP_BLOCK", now);
    }
  }

  if (enabledRules.has("WORK_CONVEYOR_LOAD") && conveyorSpeed > 80 && conveyorCurrent > 12) {
    setDeviceSpeed(database, "work-conveyor-01", 60, "rule-conveyor-load", "工件输送线负载偏高，自动降速到 60%。", now);
  }

  if (enabledRules.has("FURNACE_OVER_TEMP")) {
    if (furnaceTemp > 735) {
      raiseAlarm(database, "furnace-01", "furnace-temp", "FURNACE_OVER", "热处理炉温度超限", "热处理炉温度超过工艺上限，加热已停止。", furnaceTemp > 760 ? "emergency" : "critical", furnaceTemp, 735, now);
      stopDevice(database, "furnace-01", "rule-furnace-hot", "热处理炉超温，停止加热。", now);
    } else if (furnaceTemp < 710) {
      clearAlarm(database, "FURNACE_OVER", now);
    }
  }

  if (vibration > 7.5) {
    raiseAlarm(database, "cnc-lathe-01", "lathe-vibration", "SPINDLE_VIB", "主轴振动偏高", "主轴振动持续偏高，建议检查刀具与夹具状态。", vibration > 10 ? "critical" : "warning", vibration, 7.5, now);
  } else if (vibration < 5.5) {
    clearAlarm(database, "SPINDLE_VIB", now);
  }
}

export function commandDevice(database: DatabaseSync, deviceId: string, command: "run" | "stop") {
  const device = database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device) {
    return { ok: false, message: "设备不存在" };
  }
  if (device.online_status === "offline" || device.interlock_state === "blocked" || device.mode === "maintenance") {
    return { ok: false, message: "设备当前不允许操作" };
  }

  const now = new Date().toISOString();
  database
    .prepare("UPDATE devices SET command_state = ?, mode = 'manual', updated_at = ? WHERE id = ?")
    .run(command, now, deviceId);
  insertAction(database, null, deviceId, "manual", "command", device.command_state, command, null, "success", `手动${command === "run" ? "启动" : "停止"} ${device.name}`, now);
  return { ok: true };
}

export function setManualSpeed(database: DatabaseSync, deviceId: string, targetSpeedPercent: number) {
  const device = database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device) {
    return { ok: false, message: "设备不存在" };
  }
  if (device.online_status === "offline" || device.interlock_state === "blocked" || device.mode === "maintenance") {
    return { ok: false, message: "设备当前不允许调速" };
  }

  const value = clamp(targetSpeedPercent, 0, 100);
  const now = new Date().toISOString();
  database.prepare("UPDATE devices SET target_speed_percent = ?, mode = 'manual', updated_at = ? WHERE id = ?").run(value, now, deviceId);
  insertAction(database, null, deviceId, "manual", "set_speed", String(device.target_speed_percent), String(value), value, "success", `手动设定 ${device.name} 速度为 ${value}%`, now);
  return { ok: true };
}

export function acknowledgeAlarm(database: DatabaseSync, alarmId: number) {
  const now = new Date().toISOString();
  database
    .prepare("UPDATE alarms SET status = 'acknowledged', acknowledged_at = ?, updated_at = ? WHERE id = ? AND status = 'active'")
    .run(now, now, alarmId);
}

export function toggleRule(database: DatabaseSync, ruleId: string) {
  database.prepare("UPDATE control_rules SET enabled = CASE enabled WHEN 1 THEN 0 ELSE 1 END WHERE id = ?").run(ruleId);
}

function startDevice(database: DatabaseSync, deviceId: string, ruleId: string | null, message: string, now: string) {
  setCommand(database, deviceId, "run", ruleId, message, now);
}

function stopDevice(database: DatabaseSync, deviceId: string, ruleId: string | null, message: string, now: string) {
  setCommand(database, deviceId, "stop", ruleId, message, now);
}

function setCommand(database: DatabaseSync, deviceId: string, command: "run" | "stop", ruleId: string | null, message: string, now: string) {
  const device = database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device || device.mode !== "auto" || device.command_state === command) {
    return;
  }
  database.prepare("UPDATE devices SET command_state = ?, updated_at = ? WHERE id = ?").run(command, now, deviceId);
  if (ruleId) database.prepare("UPDATE control_rules SET last_triggered_at = ? WHERE id = ?").run(now, ruleId);
  insertAction(database, ruleId, deviceId, "rule", "command", device.command_state, command, null, "success", message, now);
}

function setDeviceSpeed(database: DatabaseSync, deviceId: string, speed: number, ruleId: string, message: string, now: string) {
  const device = database.prepare("SELECT * FROM devices WHERE id = ?").get(deviceId) as Device | undefined;
  if (!device || device.mode !== "auto" || Math.abs(device.target_speed_percent - speed) < 1) {
    return;
  }
  database.prepare("UPDATE devices SET target_speed_percent = ?, updated_at = ? WHERE id = ?").run(speed, now, deviceId);
  database.prepare("UPDATE control_rules SET last_triggered_at = ? WHERE id = ?").run(now, ruleId);
  insertAction(database, ruleId, deviceId, "rule", "set_speed", String(device.target_speed_percent), String(speed), speed, "success", message, now);
}

function raiseAlarm(
  database: DatabaseSync,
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
  const active = database
    .prepare("SELECT id FROM alarms WHERE alarm_code = ? AND status != 'cleared' ORDER BY triggered_at DESC LIMIT 1")
    .get(code) as { id: number } | undefined;
  if (active) {
    database
      .prepare("UPDATE alarms SET severity = ?, value = ?, threshold = ?, updated_at = ? WHERE id = ?")
      .run(severity, value, threshold, now, active.id);
    return;
  }
  database
    .prepare(
      "INSERT INTO alarms(device_id, tag_id, alarm_code, title, message, severity, status, value, threshold, triggered_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?)"
    )
    .run(deviceId, tagId, code, title, message, severity, value, threshold, now, now, now);
}

function clearAlarm(database: DatabaseSync, code: string, now: string) {
  database
    .prepare("UPDATE alarms SET status = 'cleared', cleared_at = ?, updated_at = ? WHERE alarm_code = ? AND status != 'cleared'")
    .run(now, now, code);
}

function insertAction(
  database: DatabaseSync,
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
  database
    .prepare(
      "INSERT INTO control_actions(rule_id, device_id, source, action_type, from_state, to_state, setpoint_value, result, message, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(ruleId, deviceId, source, actionType, fromState, toState, setpointValue, result, message, now);
}

function tagValue(database: DatabaseSync, tagId: string) {
  const tag = database.prepare("SELECT current_value FROM tags WHERE id = ?").get(tagId) as { current_value: number } | undefined;
  return tag?.current_value ?? 0;
}

function cleanup(database: DatabaseSync) {
  database.prepare("DELETE FROM tag_readings WHERE granularity = 'second' AND recorded_at < datetime('now', '-1 hour')").run();
  database.prepare("DELETE FROM tag_readings WHERE granularity = 'minute' AND recorded_at < datetime('now', '-7 days')").run();
  database.prepare("DELETE FROM alarms WHERE status = 'cleared' AND cleared_at < datetime('now', '-90 days')").run();
  database.prepare("DELETE FROM control_actions WHERE created_at < datetime('now', '-90 days')").run();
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
