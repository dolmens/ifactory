export type MesStatus =
  | "pending"
  | "scheduled"
  | "waiting"
  | "running"
  | "paused"
  | "completed"
  | "delayed"
  | "abnormal"
  | "planned"
  | "interrupted"
  | "skipped";

export type MesProduct = {
  id: number;
  part_no: string;
  name: string;
  drawing_no: string;
  revision: string;
  material_grade: string;
  process_family: string;
  status: string;
};

export type MesTask = {
  id: number;
  task_no: string;
  product_id: number;
  product_name: string;
  part_no: string;
  planned_qty: number;
  completed_qty: number;
  good_qty: number;
  bad_qty: number;
  priority: number;
  planned_start_at: string;
  planned_end_at: string;
  actual_start_at: string | null;
  actual_end_at: string | null;
  status: MesStatus;
};

export type MesWorkOrder = {
  id: number;
  work_order_no: string;
  task_no: string;
  product_name: string;
  part_no: string;
  planned_qty: number;
  completed_qty: number;
  good_qty: number;
  bad_qty: number;
  current_operation_name: string | null;
  progress_percent: number;
  planned_start_at: string;
  planned_end_at: string;
  actual_start_at: string | null;
  actual_end_at: string | null;
  status: MesStatus;
};

export type MesOperationExecution = {
  id: number;
  work_order_id: number;
  work_order_no: string;
  product_name: string;
  operation_id: number;
  op_no: string;
  operation_name: string;
  sequence_no: number;
  equipment_label: string;
  operator_name: string | null;
  planned_qty: number;
  input_qty: number;
  completed_qty: number;
  good_qty: number;
  bad_qty: number;
  standard_cycle_seconds: number;
  actual_cycle_seconds: number;
  progress_percent: number;
  status: MesStatus;
  abnormal_flag: number;
  pause_reason: string | null;
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
};

export type MesScheduleTask = {
  id: number;
  work_order_no: string;
  product_name: string;
  op_no: string;
  operation_name: string;
  equipment_label: string;
  planned_start_at: string;
  planned_end_at: string;
  actual_start_at: string | null;
  actual_end_at: string | null;
  status: MesStatus;
  progress_percent: number;
  sort_index: number;
};

export type MesProductionReport = {
  id: number;
  report_no: string;
  work_order_no: string;
  operation_name: string;
  operator_name: string | null;
  reported_qty: number;
  good_qty: number;
  bad_qty: number;
  report_type: "auto" | "manual" | "correction";
  reported_at: string;
  note: string | null;
};

export type MesQualityInspection = {
  id: number;
  inspection_no: string;
  work_order_no: string;
  product_name: string;
  operation_name: string;
  inspector_name: string | null;
  inspection_type: "first_piece" | "patrol" | "final";
  sample_qty: number;
  pass_qty: number;
  fail_qty: number;
  result: "pass" | "fail" | "conditional_accept";
  inspected_at: string;
  note: string | null;
};

export type MesDefectSummary = {
  defect_type: string;
  defect_qty: number;
};

export type MesTraceRecord = {
  id: number;
  lot_no: string;
  work_order_no: string;
  product_name: string;
  op_no: string;
  operation_name: string;
  sequence_no: number;
  equipment_label: string;
  operator_name: string | null;
  input_qty: number;
  output_qty: number;
  good_qty: number;
  bad_qty: number;
  quality_result: "pass" | "fail" | "pending";
  started_at: string | null;
  ended_at: string | null;
};

export type MesExecutionEvent = {
  id: number;
  event_no: string;
  work_order_no: string;
  operation_name: string;
  event_type: string;
  severity: "info" | "warning" | "critical";
  status: "open" | "closed";
  message: string;
  occurred_at: string;
  resolved_at: string | null;
};

export type MesSnapshot = {
  timestamp: string;
  overview: {
    activeTasks: number;
    runningOrders: number;
    runningOperations: number;
    todayCompletedQty: number;
    todayGoodQty: number;
    todayBadQty: number;
    todayYield: number;
    delayedOrders: number;
    openEvents: number;
    qualityAlerts: number;
    scheduleLoad: number;
  };
  products: MesProduct[];
  tasks: MesTask[];
  workOrders: MesWorkOrder[];
  operations: MesOperationExecution[];
  schedule: MesScheduleTask[];
  reports: MesProductionReport[];
  inspections: MesQualityInspection[];
  defects: MesDefectSummary[];
  trace: MesTraceRecord[];
  events: MesExecutionEvent[];
  charts: {
    dailyOutput: Array<{ day: string; good: number; bad: number }>;
    processWip: Array<{ operation: string; qty: number }>;
    qualityTrend: Array<{ day: string; yield: number }>;
  };
};
