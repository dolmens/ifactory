export type DeviceState =
  | "running"
  | "stopped"
  | "starting"
  | "stopping"
  | "faulted";

export type Device = {
  id: string;
  name: string;
  code: string;
  device_type: string;
  area: string;
  process_stage: string;
  mode: "auto" | "manual" | "maintenance";
  command_state: "run" | "stop";
  actual_state: DeviceState;
  online_status: "online" | "offline";
  interlock_state: "clear" | "blocked";
  health_score: number;
  runtime_seconds: number;
  current_speed_percent: number;
  target_speed_percent: number;
  updated_at: string;
};

export type Tag = {
  id: string;
  device_id: string;
  name: string;
  code: string;
  tag_type: string;
  unit: string;
  current_value: number;
  warning_low: number | null;
  warning_high: number | null;
  critical_low: number | null;
  critical_high: number | null;
  enabled: number;
};

export type Alarm = {
  id: number;
  device_id: string;
  tag_id: string | null;
  alarm_code: string;
  title: string;
  message: string;
  severity: "info" | "warning" | "critical" | "emergency";
  status: "active" | "acknowledged" | "cleared";
  value: number | null;
  threshold: number | null;
  triggered_at: string;
  acknowledged_at: string | null;
  cleared_at: string | null;
};

export type ControlRule = {
  id: string;
  name: string;
  code: string;
  description: string;
  enabled: number;
  priority: number;
  last_triggered_at: string | null;
};

export type ControlAction = {
  id: number;
  rule_id: string | null;
  device_id: string;
  source: "manual" | "rule" | "system";
  action_type: string;
  from_state: string | null;
  to_state: string | null;
  setpoint_value: number | null;
  result: string;
  message: string;
  created_at: string;
};

export type InjectedFault = {
  code: string;
  title: string;
  device_id: string;
  tag_id: string;
  value: number;
  started_at: string;
};

export type Snapshot = {
  timestamp: string;
  overview: {
    totalDevices: number;
    runningDevices: number;
    onlineDevices: number;
    activeAlarms: number;
    criticalAlarms: number;
    controlActionsToday: number;
    workshopLoad: number;
    energyKw: number;
    healthScore: number;
  };
  devices: Device[];
  tags: Tag[];
  alarms: Alarm[];
  faults: InjectedFault[];
  rules: ControlRule[];
  actions: ControlAction[];
  charts: {
    spindleLoad: Array<{ time: string; value: number }>;
    coolantLevel: Array<{ time: string; value: number }>;
    hydraulicPressure: Array<{ time: string; value: number }>;
    furnaceTemperature: Array<{ time: string; value: number }>;
  };
};
