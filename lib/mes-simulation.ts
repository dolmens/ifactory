import type { Database } from "./database";
import { getSimulationIntervalMs, isSimulationEnabled } from "./simulation-config";
import type {
  MesDefectSummary,
  MesExecutionEvent,
  MesOperationExecution,
  MesProduct,
  MesProductionReport,
  MesQualityInspection,
  MesScheduleTask,
  MesSnapshot,
  MesTask,
  MesTraceRecord,
  MesWorkOrder
} from "./mes-types";

type ProductSeed = {
  partNo: string;
  name: string;
  drawingNo: string;
  revision: string;
  material: string;
  family: string;
  complexity: number;
  yield: number;
  operations: Array<{
    opNo: string;
    name: string;
    workstation: string;
    equipmentLabel: string;
    equipmentType: string;
    cycle: number;
    setup: number;
    inspect: boolean;
    firstPiece: boolean;
    risk: number;
  }>;
};

type ExecutionRow = {
  id: number;
  work_order_id: number;
  operation_id: number;
  sequence_no: number;
  equipment_label: string;
  operator_id: number | null;
  planned_qty: number;
  input_qty: number;
  completed_qty: number;
  good_qty: number;
  bad_qty: number;
  standard_cycle_seconds: number;
  actual_cycle_seconds: number;
  progress_percent: number;
  status: string;
  abnormal_flag: number;
  pause_reason: string | null;
  started_at: string | null;
  ended_at: string | null;
  updated_at: string;
  inspection_required: number;
  first_piece_required: number;
  operation_name: string;
  work_order_no: string;
  lot_no: string;
};

const products: ProductSeed[] = [
  {
    partNo: "ALV-2040",
    name: "铝合金阀体",
    drawingNo: "DRW-ALV-2040",
    revision: "B",
    material: "AL6061-T6",
    family: "车铣复合",
    complexity: 1.05,
    yield: 0.982,
    operations: [
      op("OP10", "自动上料", "上料岛", "上下料机械手", "loading_robot", 18, 8, false, false, 0.002),
      op("OP20", "CNC 车削", "车削工位", "1# CNC 车床", "cnc_lathe", 52, 18, true, true, 0.012),
      op("OP30", "CNC 铣削", "铣削工位", "1# CNC 加工中心", "cnc_machining_center", 86, 24, true, false, 0.018),
      op("OP40", "钻孔攻丝", "钻攻工位", "钻孔攻丝单元", "drilling_tapping_station", 44, 12, true, false, 0.016),
      op("OP50", "去毛刺", "精整工位", "去毛刺单元", "deburring_machine", 36, 8, false, false, 0.008),
      op("OP60", "清洗", "清洗工位", "零件清洗机", "washing_machine", 42, 10, true, false, 0.006),
      op("OP70", "尺寸检测", "检测工位", "三坐标检测机", "cmm", 58, 6, true, false, 0.01)
    ]
  },
  {
    partNo: "SSB-1180",
    name: "不锈钢轴套",
    drawingNo: "DRW-SSB-1180",
    revision: "A",
    material: "SUS304",
    family: "轴类精密加工",
    complexity: 1.12,
    yield: 0.974,
    operations: [
      op("OP10", "自动上料", "上料岛", "上下料机械手", "loading_robot", 16, 8, false, false, 0.002),
      op("OP20", "CNC 车削", "车削工位", "2# CNC 车床", "cnc_lathe", 64, 16, true, true, 0.016),
      op("OP30", "精磨", "精磨工位", "精磨单元", "grinder", 72, 18, true, false, 0.012),
      op("OP40", "清洗", "清洗工位", "零件清洗机", "washing_machine", 36, 8, true, false, 0.004),
      op("OP50", "尺寸检测", "检测工位", "三坐标检测机", "cmm", 48, 6, true, false, 0.008)
    ]
  },
  {
    partNo: "BRK-7300",
    name: "汽车支架",
    drawingNo: "DRW-BRK-7300",
    revision: "C",
    material: "QT450",
    family: "支架类加工",
    complexity: 1,
    yield: 0.979,
    operations: [
      op("OP10", "自动上料", "上料岛", "上下料机械手", "loading_robot", 22, 10, false, false, 0.002),
      op("OP20", "CNC 铣削", "铣削工位", "1# CNC 加工中心", "cnc_machining_center", 92, 22, true, true, 0.018),
      op("OP30", "钻孔攻丝", "钻攻工位", "钻孔攻丝单元", "drilling_tapping_station", 55, 14, true, false, 0.018),
      op("OP40", "去毛刺", "精整工位", "去毛刺单元", "deburring_machine", 34, 8, false, false, 0.009),
      op("OP50", "视觉检测", "检测工位", "视觉检测站", "vision_inspection", 28, 5, true, false, 0.007)
    ]
  },
  {
    partNo: "GEC-5100",
    name: "减速机端盖",
    drawingNo: "DRW-GEC-5100",
    revision: "B",
    material: "HT250",
    family: "箱盖类加工",
    complexity: 1.18,
    yield: 0.968,
    operations: [
      op("OP10", "自动上料", "上料岛", "上下料机械手", "loading_robot", 24, 12, false, false, 0.002),
      op("OP20", "CNC 车削", "车削工位", "1# CNC 车床", "cnc_lathe", 78, 20, true, true, 0.016),
      op("OP30", "CNC 铣削", "铣削工位", "1# CNC 加工中心", "cnc_machining_center", 112, 28, true, false, 0.02),
      op("OP40", "钻孔攻丝", "钻攻工位", "钻孔攻丝单元", "drilling_tapping_station", 68, 16, true, false, 0.018),
      op("OP50", "清洗", "清洗工位", "零件清洗机", "washing_machine", 46, 10, true, false, 0.006),
      op("OP60", "尺寸检测", "检测工位", "三坐标检测机", "cmm", 62, 8, true, false, 0.012)
    ]
  },
  {
    partNo: "HVB-3300",
    name: "液压阀块",
    drawingNo: "DRW-HVB-3300",
    revision: "D",
    material: "42CrMo",
    family: "深孔加工",
    complexity: 1.26,
    yield: 0.962,
    operations: [
      op("OP10", "自动上料", "上料岛", "上下料机械手", "loading_robot", 20, 10, false, false, 0.002),
      op("OP20", "CNC 铣削", "铣削工位", "1# CNC 加工中心", "cnc_machining_center", 126, 30, true, true, 0.022),
      op("OP30", "钻孔攻丝", "钻攻工位", "钻孔攻丝单元", "drilling_tapping_station", 84, 20, true, false, 0.024),
      op("OP40", "去毛刺", "精整工位", "去毛刺单元", "deburring_machine", 52, 12, false, false, 0.012),
      op("OP50", "清洗", "清洗工位", "零件清洗机", "washing_machine", 50, 12, true, false, 0.008),
      op("OP60", "热处理", "热处理工位", "热处理炉", "heat_treatment_furnace", 180, 35, true, false, 0.018),
      op("OP70", "尺寸检测", "检测工位", "三坐标检测机", "cmm", 76, 8, true, false, 0.014)
    ]
  }
];

const operatorNames = ["周工", "陈明", "刘雨", "王磊", "赵悦", "李航", "孙宁", "吴倩", "郑浩", "黄敏", "何峰", "唐越"];
const inspectorNames = ["顾检", "沈检", "罗检", "许检"];
const defectTypes = ["尺寸超差", "表面划伤", "毛刺残留", "孔位偏移", "螺纹不良", "热处理硬度不足", "清洗残留"];

export async function initializeMesSchema(database: Database) {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS mes_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      part_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      drawing_no TEXT NOT NULL,
      revision TEXT NOT NULL,
      material_grade TEXT NOT NULL,
      process_family TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mes_process_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER NOT NULL,
      route_code TEXT NOT NULL UNIQUE,
      route_name TEXT NOT NULL,
      revision TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES mes_products(id)
    );

    CREATE TABLE IF NOT EXISTS mes_route_operations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      route_id INTEGER NOT NULL,
      op_no TEXT NOT NULL,
      sequence_no INTEGER NOT NULL,
      name TEXT NOT NULL,
      workstation TEXT NOT NULL,
      equipment_label TEXT NOT NULL,
      equipment_type TEXT NOT NULL,
      standard_cycle_seconds INTEGER NOT NULL,
      setup_minutes INTEGER NOT NULL,
      inspection_required INTEGER NOT NULL,
      first_piece_required INTEGER NOT NULL,
      defect_risk REAL NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (route_id) REFERENCES mes_process_routes(id)
    );

    CREATE TABLE IF NOT EXISTS mes_production_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      task_no TEXT NOT NULL UNIQUE,
      product_id INTEGER NOT NULL,
      planned_qty INTEGER NOT NULL,
      completed_qty INTEGER NOT NULL,
      good_qty INTEGER NOT NULL,
      bad_qty INTEGER NOT NULL,
      priority INTEGER NOT NULL,
      planned_start_at TEXT NOT NULL,
      planned_end_at TEXT NOT NULL,
      actual_start_at TEXT,
      actual_end_at TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES mes_products(id)
    );

    CREATE TABLE IF NOT EXISTS mes_work_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_order_no TEXT NOT NULL UNIQUE,
      task_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      route_id INTEGER NOT NULL,
      lot_no TEXT NOT NULL,
      planned_qty INTEGER NOT NULL,
      completed_qty INTEGER NOT NULL,
      good_qty INTEGER NOT NULL,
      bad_qty INTEGER NOT NULL,
      current_operation_id INTEGER,
      progress_percent REAL NOT NULL,
      planned_start_at TEXT NOT NULL,
      planned_end_at TEXT NOT NULL,
      actual_start_at TEXT,
      actual_end_at TEXT,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES mes_production_tasks(id),
      FOREIGN KEY (product_id) REFERENCES mes_products(id),
      FOREIGN KEY (route_id) REFERENCES mes_process_routes(id)
    );

    CREATE TABLE IF NOT EXISTS mes_operation_executions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      sequence_no INTEGER NOT NULL,
      equipment_label TEXT NOT NULL,
      operator_id INTEGER,
      planned_qty INTEGER NOT NULL,
      input_qty INTEGER NOT NULL,
      completed_qty INTEGER NOT NULL,
      good_qty INTEGER NOT NULL,
      bad_qty INTEGER NOT NULL,
      standard_cycle_seconds INTEGER NOT NULL,
      actual_cycle_seconds REAL NOT NULL,
      progress_percent REAL NOT NULL,
      status TEXT NOT NULL,
      abnormal_flag INTEGER NOT NULL,
      pause_reason TEXT,
      started_at TEXT,
      ended_at TEXT,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id),
      FOREIGN KEY (operator_id) REFERENCES mes_operators(id)
    );

    CREATE TABLE IF NOT EXISTS mes_schedule_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      equipment_label TEXT NOT NULL,
      planned_start_at TEXT NOT NULL,
      planned_end_at TEXT NOT NULL,
      actual_start_at TEXT,
      actual_end_at TEXT,
      status TEXT NOT NULL,
      progress_percent REAL NOT NULL,
      sort_index INTEGER NOT NULL,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id)
    );

    CREATE TABLE IF NOT EXISTS mes_production_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      report_no TEXT NOT NULL UNIQUE,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      operator_id INTEGER,
      reported_qty INTEGER NOT NULL,
      good_qty INTEGER NOT NULL,
      bad_qty INTEGER NOT NULL,
      report_type TEXT NOT NULL,
      reported_at TEXT NOT NULL,
      note TEXT,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id),
      FOREIGN KEY (operator_id) REFERENCES mes_operators(id)
    );

    CREATE TABLE IF NOT EXISTS mes_quality_inspections (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inspection_no TEXT NOT NULL UNIQUE,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      inspector_id INTEGER,
      inspection_type TEXT NOT NULL,
      sample_qty INTEGER NOT NULL,
      pass_qty INTEGER NOT NULL,
      fail_qty INTEGER NOT NULL,
      result TEXT NOT NULL,
      inspected_at TEXT NOT NULL,
      note TEXT,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id),
      FOREIGN KEY (inspector_id) REFERENCES mes_operators(id)
    );

    CREATE TABLE IF NOT EXISTS mes_quality_defects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inspection_id INTEGER NOT NULL,
      defect_type TEXT NOT NULL,
      defect_qty INTEGER NOT NULL,
      disposition TEXT NOT NULL,
      FOREIGN KEY (inspection_id) REFERENCES mes_quality_inspections(id)
    );

    CREATE TABLE IF NOT EXISTS mes_traceability_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lot_no TEXT NOT NULL,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      sequence_no INTEGER NOT NULL,
      equipment_label TEXT NOT NULL,
      operator_id INTEGER,
      input_qty INTEGER NOT NULL,
      output_qty INTEGER NOT NULL,
      good_qty INTEGER NOT NULL,
      bad_qty INTEGER NOT NULL,
      quality_result TEXT NOT NULL,
      started_at TEXT,
      ended_at TEXT,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id),
      FOREIGN KEY (operator_id) REFERENCES mes_operators(id)
    );

    CREATE TABLE IF NOT EXISTS mes_operators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      team TEXT NOT NULL,
      skill_tags TEXT NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mes_execution_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_no TEXT NOT NULL UNIQUE,
      work_order_id INTEGER NOT NULL,
      operation_id INTEGER NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL,
      occurred_at TEXT NOT NULL,
      resolved_at TEXT,
      FOREIGN KEY (work_order_id) REFERENCES mes_work_orders(id),
      FOREIGN KEY (operation_id) REFERENCES mes_route_operations(id)
    );

    CREATE TABLE IF NOT EXISTS mes_simulation_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_mes_tasks_status_time ON mes_production_tasks(status, planned_start_at);
    CREATE INDEX IF NOT EXISTS idx_mes_orders_status_time ON mes_work_orders(status, planned_start_at);
    CREATE INDEX IF NOT EXISTS idx_mes_operations_status ON mes_operation_executions(status, updated_at);
    CREATE INDEX IF NOT EXISTS idx_mes_reports_time ON mes_production_reports(reported_at);
    CREATE INDEX IF NOT EXISTS idx_mes_inspections_time ON mes_quality_inspections(inspected_at);
    CREATE INDEX IF NOT EXISTS idx_mes_trace_lot ON mes_traceability_records(lot_no, sequence_no);
    CREATE INDEX IF NOT EXISTS idx_mes_events_status_time ON mes_execution_events(status, occurred_at);
  `);
}

export async function seedMesIfNeeded(database: Database) {
  const count = (await database.prepare("SELECT COUNT(*) AS count FROM mes_products").get()) as { count: number };
  if (count.count > 0) {
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  await insertOperators(database, nowIso);

  const productIds = new Map<number, { productId: number; routeId: number; seed: ProductSeed }>();
  for (const [index, seed] of products.entries()) {
    const productId = await insertProduct(database, seed, nowIso);
    const routeId = await insertRoute(database, productId, seed, nowIso);
    await insertOperations(database, routeId, seed);
    productIds.set(index, { productId, routeId, seed });
  }

  for (let taskIndex = 0; taskIndex < 26; taskIndex++) {
    const seedPack = await productIds.get(taskIndex % products.length);
    if (!seedPack) continue;

    const taskStart = addHours(now, -20 * 24 + taskIndex * 18);
    const plannedQty = 120 + (taskIndex % 5) * 45 + (taskIndex % 3) * 20;
    const priority = (taskIndex % 4) + 1;
    const taskStatus = plannedTaskStatus(taskIndex, taskStart, now);
    const taskNo = `PT-${formatCompactDate(taskStart)}-${String(taskIndex + 1).padStart(3, "0")}`;
    const taskEnd = addHours(taskStart, 42 + (taskIndex % 5) * 8);
    const taskId = await insertTask(database, {
      taskNo,
      productId: seedPack.productId,
      plannedQty,
      priority,
      plannedStart: taskStart,
      plannedEnd: taskEnd,
      status: taskStatus,
      nowIso
    });

    const orderCount = taskIndex % 3 === 0 ? 3 : 2;
    for (let orderOffset = 0; orderOffset < orderCount; orderOffset++) {
      const orderNo = `WO-${formatCompactDate(taskStart)}-${String(taskIndex + 1).padStart(3, "0")}-${orderOffset + 1}`;
      const lotNo = `LOT-${formatCompactDate(taskStart)}-${String(taskIndex * 4 + orderOffset + 1).padStart(4, "0")}`;
      const orderStart = addHours(taskStart, orderOffset * 8);
      const orderQty = Math.floor(plannedQty / orderCount) + (orderOffset === 0 ? plannedQty % orderCount : 0);
      await createWorkOrderWithExecutions(database, {
        orderNo,
        lotNo,
        taskId,
        taskIndex,
        orderOffset,
        productId: seedPack.productId,
        routeId: seedPack.routeId,
        seed: seedPack.seed,
        plannedQty: orderQty,
        plannedStart: orderStart,
        now
      });
    }
  }

  await recalcAllWorkOrders(database, nowIso);
  await recalcAllTasks(database);
  await database
    .prepare("INSERT INTO mes_simulation_state(key, value_json, updated_at) VALUES ('last_mes_tick_at', ?, ?)")
    .run(JSON.stringify(Date.now()), nowIso);
  await database
    .prepare("INSERT INTO mes_simulation_state(key, value_json, updated_at) VALUES ('production_speed_factor', '18', ?)")
    .run(nowIso);
}

export async function getMesSnapshot(database: Database): Promise<MesSnapshot> {
  await ensureLiveMesData(database);
  await runMesSimulation(database);
  const timestamp = new Date().toISOString();

  const productsData = (await database.prepare("SELECT * FROM mes_products ORDER BY part_no").all()) as MesProduct[];
  const tasks = (await database
    .prepare(
      `
      SELECT t.*, p.name AS product_name, p.part_no
      FROM mes_production_tasks t
      JOIN mes_products p ON p.id = t.product_id
      ORDER BY
        CASE t.status
          WHEN 'running' THEN 1
          WHEN 'delayed' THEN 2
          WHEN 'abnormal' THEN 3
          WHEN 'scheduled' THEN 4
          WHEN 'paused' THEN 5
          WHEN 'pending' THEN 6
          ELSE 7
        END,
        t.priority,
        t.planned_start_at DESC
      LIMIT 40
    `
    )
    .all()) as MesTask[];

  const workOrders = (await database.prepare(workOrderQuery("LIMIT 60")).all()) as MesWorkOrder[];
  const operations = (await database
    .prepare(
      `
      SELECT e.*, w.work_order_no, p.name AS product_name, o.op_no, o.name AS operation_name, u.name AS operator_name
      FROM mes_operation_executions e
      JOIN mes_work_orders w ON w.id = e.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = e.operation_id
      LEFT JOIN mes_operators u ON u.id = e.operator_id
      WHERE e.status IN ('running', 'paused', 'abnormal', 'waiting')
      ORDER BY
        CASE e.status
          WHEN 'abnormal' THEN 1
          WHEN 'paused' THEN 2
          WHEN 'running' THEN 3
          ELSE 4
        END,
        e.updated_at DESC
      LIMIT 80
    `
    )
    .all()) as MesOperationExecution[];

  const schedule = (await database
    .prepare(
      `
      SELECT s.*, w.work_order_no, p.name AS product_name, o.op_no, o.name AS operation_name
      FROM mes_schedule_tasks s
      JOIN mes_work_orders w ON w.id = s.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = s.operation_id
      WHERE s.planned_end_at >= datetime('now', '-1 day') AND s.planned_start_at <= datetime('now', '+3 days')
      ORDER BY s.equipment_label, s.planned_start_at
      LIMIT 120
    `
    )
    .all()) as MesScheduleTask[];

  const reports = (await database
    .prepare(
      `
      SELECT r.*, w.work_order_no, o.name AS operation_name, u.name AS operator_name
      FROM mes_production_reports r
      JOIN mes_work_orders w ON w.id = r.work_order_id
      JOIN mes_route_operations o ON o.id = r.operation_id
      LEFT JOIN mes_operators u ON u.id = r.operator_id
      ORDER BY r.reported_at DESC
      LIMIT 80
    `
    )
    .all()) as MesProductionReport[];

  const inspections = (await database
    .prepare(
      `
      SELECT q.*, w.work_order_no, p.name AS product_name, o.name AS operation_name, u.name AS inspector_name
      FROM mes_quality_inspections q
      JOIN mes_work_orders w ON w.id = q.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = q.operation_id
      LEFT JOIN mes_operators u ON u.id = q.inspector_id
      ORDER BY q.inspected_at DESC
      LIMIT 80
    `
    )
    .all()) as MesQualityInspection[];

  const defects = (await database
    .prepare(
      `
      SELECT defect_type, SUM(defect_qty) AS defect_qty
      FROM mes_quality_defects
      GROUP BY defect_type
      ORDER BY defect_qty DESC
      LIMIT 8
    `
    )
    .all()) as MesDefectSummary[];

  const trace = (await database
    .prepare(
      `
      SELECT tr.*, w.work_order_no, p.name AS product_name, o.op_no, o.name AS operation_name, u.name AS operator_name
      FROM mes_traceability_records tr
      JOIN mes_work_orders w ON w.id = tr.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = tr.operation_id
      LEFT JOIN mes_operators u ON u.id = tr.operator_id
      ORDER BY tr.started_at DESC, tr.sequence_no
      LIMIT 100
    `
    )
    .all()) as MesTraceRecord[];

  const events = (await database
    .prepare(
      `
      SELECT ev.*, w.work_order_no, o.name AS operation_name
      FROM mes_execution_events ev
      JOIN mes_work_orders w ON w.id = ev.work_order_id
      JOIN mes_route_operations o ON o.id = ev.operation_id
      ORDER BY
        CASE ev.status WHEN 'open' THEN 1 ELSE 2 END,
        ev.occurred_at DESC
      LIMIT 80
    `
    )
    .all()) as MesExecutionEvent[];

  const today = (await database
    .prepare(
      `
      SELECT
        COALESCE(SUM(good_qty + bad_qty), 0) AS completed,
        COALESCE(SUM(good_qty), 0) AS good,
        COALESCE(SUM(bad_qty), 0) AS bad
      FROM mes_production_reports
      WHERE reported_at > datetime('now', 'start of day')
    `
    )
    .get()) as { completed: number; good: number; bad: number };

  const overview = {
    activeTasks: await scalar(database, "SELECT COUNT(*) FROM mes_production_tasks WHERE status IN ('scheduled', 'running', 'paused', 'delayed', 'abnormal')"),
    runningOrders: await scalar(database, "SELECT COUNT(*) FROM mes_work_orders WHERE status = 'running'"),
    runningOperations: await scalar(database, "SELECT COUNT(*) FROM mes_operation_executions WHERE status = 'running'"),
    todayCompletedQty: today.completed,
    todayGoodQty: today.good,
    todayBadQty: today.bad,
    todayYield: today.completed ? round((today.good / today.completed) * 100, 1) : 100,
    delayedOrders: await scalar(database, "SELECT COUNT(*) FROM mes_work_orders WHERE status = 'delayed'"),
    openEvents: await scalar(database, "SELECT COUNT(*) FROM mes_execution_events WHERE status = 'open'"),
    qualityAlerts: await scalar(database, "SELECT COUNT(*) FROM mes_quality_inspections WHERE result != 'pass' AND inspected_at > datetime('now', '-7 days')"),
    scheduleLoad: round(average(schedule.filter((item) => item.status !== "completed").map((item) => item.progress_percent)), 1)
  };

  return {
    timestamp,
    overview,
    products: productsData,
    tasks,
    workOrders,
    operations,
    schedule,
    reports,
    inspections,
    defects,
    trace,
    events,
    charts: {
      dailyOutput: await dailyOutput(database),
      processWip: await processWip(database),
      qualityTrend: await qualityTrend(database)
    }
  };
}

async function runMesSimulation(database: Database) {
  if (!isSimulationEnabled("MES")) return;

  const nowMs = Date.now();
  const state = (await database.prepare("SELECT value_json FROM mes_simulation_state WHERE key = 'last_mes_tick_at'").get()) as
    | { value_json: string }
    | undefined;
  const lastTick = state ? Number(JSON.parse(state.value_json)) : nowMs;
  const elapsedRealSeconds = Math.max(1, Math.min(60, Math.floor((nowMs - lastTick) / 1000)));
  const factorRow = (await database.prepare("SELECT value_json FROM mes_simulation_state WHERE key = 'production_speed_factor'").get()) as
    | { value_json: string }
    | undefined;
  const speedFactor = factorRow ? Number(JSON.parse(factorRow.value_json)) : 18;
  const now = new Date().toISOString();

  const minIntervalMs = getSimulationIntervalMs("MES");
  if (nowMs - lastTick >= minIntervalMs) {
    await protectFutureSchedule(database, now);
    await advanceRunningOperations(database, elapsedRealSeconds * speedFactor, now);
    await releasePausedOperations(database, now);
    await startWaitingOperations(database, now);
    await markDelayed(database, now);
    await recalcAllWorkOrders(database, now);
    await recalcAllTasks(database);
    await cleanupMes(database);
    await database
      .prepare(
        "INSERT INTO mes_simulation_state(key, value_json, updated_at) VALUES ('last_mes_tick_at', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
      )
      .run(JSON.stringify(nowMs), now);
  }
}

async function ensureLiveMesData(database: Database) {
  if (!isSimulationEnabled("MES")) return;

  const activeOrders = await scalar(database, "SELECT COUNT(*) FROM mes_work_orders WHERE status IN ('waiting', 'running', 'paused', 'delayed', 'abnormal')");
  if (activeOrders > 0) {
    return;
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const productRows = (await database
    .prepare(
      `
      SELECT p.id AS product_id, p.part_no, r.id AS route_id
      FROM mes_products p
      JOIN mes_process_routes r ON r.product_id = p.id
      ORDER BY p.id
    `
    )
    .all()) as Array<{ product_id: number; part_no: string; route_id: number }>;

  for (let index = 0; index < 8; index++) {
    const seed = products[index % products.length];
    const row = productRows.find((item) => item.part_no === seed.partNo);
    if (!row) continue;

    const plannedStart = addHours(now, -6 + index * 3);
    const plannedQty = 180 + (index % 4) * 45;
    const taskNo = `PT-LIVE-${formatCompactDate(now)}-${String(index + 1).padStart(3, "0")}`;
    const exists = (await database.prepare("SELECT id FROM mes_production_tasks WHERE task_no = ?").get(taskNo)) as { id: number } | undefined;
    if (exists) continue;

    const taskId = await insertTask(database, {
      taskNo,
      productId: row.product_id,
      plannedQty,
      priority: (index % 3) + 1,
      plannedStart,
      plannedEnd: addHours(plannedStart, 36 + index * 3),
      status: plannedStart.getTime() > now.getTime() ? "scheduled" : "running",
      nowIso
    });

    const orderCount = index % 2 === 0 ? 2 : 1;
    for (let orderOffset = 0; orderOffset < orderCount; orderOffset++) {
      await createWorkOrderWithExecutions(database, {
        orderNo: `WO-LIVE-${formatCompactDate(now)}-${String(index + 1).padStart(3, "0")}-${orderOffset + 1}`,
        lotNo: `LOT-LIVE-${formatCompactDate(now)}-${String(index * 3 + orderOffset + 1).padStart(4, "0")}`,
        taskId,
        taskIndex: 30 + index,
        orderOffset,
        productId: row.product_id,
        routeId: row.route_id,
        seed,
        plannedQty: Math.floor(plannedQty / orderCount),
        plannedStart: addHours(plannedStart, orderOffset * 5),
        now
      });
    }
  }

  await recalcAllWorkOrders(database, nowIso);
  await recalcAllTasks(database);
}

async function advanceRunningOperations(database: Database, elapsedSimSeconds: number, now: string) {
  const rows = (await database
    .prepare(
      `
      SELECT e.*, o.inspection_required, o.first_piece_required, o.name AS operation_name, w.work_order_no, w.lot_no
      FROM mes_operation_executions e
      JOIN mes_route_operations o ON o.id = e.operation_id
      JOIN mes_work_orders w ON w.id = e.work_order_id
      WHERE e.status = 'running'
      ORDER BY e.started_at
    `
    )
    .all()) as ExecutionRow[];

  for (const row of rows) {
    if (Math.random() < 0.006) {
      await pauseExecution(database, row, "过程节拍波动，现场确认中", "process_pause", "warning", now);
      continue;
    }
    if (Math.random() < 0.003) {
      await pauseExecution(database, row, "检验结果待复核，工序冻结", "quality_hold", "critical", now);
      continue;
    }

    const delta = Math.max(1, Math.floor(elapsedSimSeconds / Math.max(1, row.actual_cycle_seconds)));
    const nextCompleted = Math.min(row.planned_qty, row.completed_qty + delta);
    const produced = nextCompleted - row.completed_qty;
    if (produced <= 0) continue;

    const yieldRate = clamp(0.988 - row.sequence_no * 0.0015 - (row.abnormal_flag ? 0.035 : 0) + jitter(0.012), 0.9, 0.998);
    const newBad = Math.min(produced, Math.max(0, Math.round(produced * (1 - yieldRate))));
    const newGood = produced - newBad;
    const completed = nextCompleted >= row.planned_qty;
    const progress = round((nextCompleted / row.planned_qty) * 100, 1);

    await database
      .prepare(
        `
        UPDATE mes_operation_executions
        SET completed_qty = ?, good_qty = good_qty + ?, bad_qty = bad_qty + ?, progress_percent = ?,
            status = ?, ended_at = ?, updated_at = ?
        WHERE id = ?
      `
      )
      .run(nextCompleted, newGood, newBad, progress, completed ? "completed" : "running", completed ? now : null, now, row.id);

    await database.prepare("UPDATE mes_schedule_tasks SET progress_percent = ?, status = ?, actual_end_at = ? WHERE work_order_id = ? AND operation_id = ?").run(
      progress,
      completed ? "completed" : "running",
      completed ? now : null,
      row.work_order_id,
      row.operation_id
    );

    await maybeCreateReport(database, row, produced, newGood, newBad, completed, now);

    if (completed) {
      await finalizeTrace(database, row, nextCompleted, row.good_qty + newGood, row.bad_qty + newBad, now);
      if (row.inspection_required) {
        await createInspection(database, row, row.good_qty + newGood, row.bad_qty + newBad, row.first_piece_required ? "first_piece" : "patrol", now);
      }
      await startNextOperation(database, row, now);
    } else {
      await ensureTrace(database, row, now);
    }
  }
}

async function protectFutureSchedule(database: Database, now: string) {
  await database
    .prepare(
      `
      UPDATE mes_operation_executions
      SET status = 'waiting', started_at = NULL, ended_at = NULL, updated_at = ?
      WHERE work_order_id IN (
        SELECT id FROM mes_work_orders WHERE planned_start_at > ? AND status != 'completed'
      )
    `
    )
    .run(now, now);
  await database
    .prepare(
      `
      UPDATE mes_schedule_tasks
      SET status = 'planned', actual_start_at = NULL, actual_end_at = NULL
      WHERE work_order_id IN (
        SELECT id FROM mes_work_orders WHERE planned_start_at > ? AND status != 'completed'
      )
    `
    )
    .run(now);
  await database
    .prepare(
      `
      UPDATE mes_work_orders
      SET status = 'waiting', actual_start_at = NULL, actual_end_at = NULL,
          current_operation_id = (
            SELECT operation_id FROM mes_operation_executions e
            WHERE e.work_order_id = mes_work_orders.id
            ORDER BY sequence_no
            LIMIT 1
          )
      WHERE planned_start_at > ? AND status != 'completed'
    `
    )
    .run(now);
}

async function releasePausedOperations(database: Database, now: string) {
  const rows = (await database
    .prepare(
      `
      SELECT e.*, o.inspection_required, o.first_piece_required, o.name AS operation_name, w.work_order_no, w.lot_no
      FROM mes_operation_executions e
      JOIN mes_route_operations o ON o.id = e.operation_id
      JOIN mes_work_orders w ON w.id = e.work_order_id
      WHERE e.status IN ('paused', 'abnormal')
      ORDER BY e.updated_at
      LIMIT 12
    `
    )
    .all()) as ExecutionRow[];

  for (const row of rows) {
    if (Math.random() < 0.32) {
      await database
        .prepare("UPDATE mes_operation_executions SET status = 'running', abnormal_flag = 0, pause_reason = NULL, updated_at = ? WHERE id = ?")
        .run(now, row.id);
      await database.prepare("UPDATE mes_schedule_tasks SET status = 'running' WHERE work_order_id = ? AND operation_id = ?").run(row.work_order_id, row.operation_id);
      await database
        .prepare("UPDATE mes_execution_events SET status = 'closed', resolved_at = ? WHERE work_order_id = ? AND operation_id = ? AND status = 'open'")
        .run(now, row.work_order_id, row.operation_id);
    }
  }
}

async function startWaitingOperations(database: Database, now: string) {
  const waitingOrders = (await database
    .prepare(
      `
      SELECT w.id, w.actual_start_at
      FROM mes_work_orders w
      WHERE w.status IN ('waiting', 'running', 'scheduled') AND w.actual_start_at IS NULL AND w.planned_start_at <= ?
      ORDER BY w.planned_start_at
      LIMIT 8
    `
    )
    .all(now)) as Array<{ id: number; actual_start_at: string | null }>;

  for (const order of waitingOrders) {
    const first = (await database
      .prepare("SELECT * FROM mes_operation_executions WHERE work_order_id = ? ORDER BY sequence_no LIMIT 1")
      .get(order.id)) as ExecutionRow | undefined;
    if (first && first.status === "waiting" && Math.random() < 0.55) {
      await database
        .prepare("UPDATE mes_operation_executions SET status = 'running', started_at = COALESCE(started_at, ?), updated_at = ? WHERE id = ?")
        .run(now, now, first.id);
      await database
        .prepare("UPDATE mes_schedule_tasks SET status = 'running', actual_start_at = COALESCE(actual_start_at, ?) WHERE work_order_id = ? AND operation_id = ?")
        .run(now, first.work_order_id, first.operation_id);
      await database.prepare("UPDATE mes_work_orders SET status = 'running', actual_start_at = COALESCE(actual_start_at, ?), current_operation_id = ? WHERE id = ?").run(
        now,
        first.operation_id,
        order.id
      );
    }
  }
}

async function startNextOperation(database: Database, row: ExecutionRow, now: string) {
  const next = (await database
    .prepare("SELECT * FROM mes_operation_executions WHERE work_order_id = ? AND sequence_no > ? ORDER BY sequence_no LIMIT 1")
    .get(row.work_order_id, row.sequence_no)) as ExecutionRow | undefined;

  if (!next) {
    await database
      .prepare("UPDATE mes_work_orders SET status = 'completed', progress_percent = 100, actual_end_at = ?, current_operation_id = NULL WHERE id = ?")
      .run(now, row.work_order_id);
    return;
  }

  await database
    .prepare("UPDATE mes_operation_executions SET status = 'running', started_at = COALESCE(started_at, ?), input_qty = ?, updated_at = ? WHERE id = ?")
    .run(now, Math.max(1, row.good_qty), now, next.id);
  await database
    .prepare("UPDATE mes_schedule_tasks SET status = 'running', actual_start_at = COALESCE(actual_start_at, ?) WHERE work_order_id = ? AND operation_id = ?")
    .run(now, next.work_order_id, next.operation_id);
  await database.prepare("UPDATE mes_work_orders SET current_operation_id = ?, status = 'running' WHERE id = ?").run(next.operation_id, row.work_order_id);
}

async function markDelayed(database: Database, now: string) {
  const rows = (await database
    .prepare(
      `
      SELECT id, work_order_no, current_operation_id
      FROM mes_work_orders
      WHERE status NOT IN ('completed', 'abnormal', 'paused', 'delayed') AND planned_end_at < ?
      LIMIT 20
    `
    )
    .all(now)) as Array<{ id: number; work_order_no: string; current_operation_id: number | null }>;
  for (const row of rows) {
    await database.prepare("UPDATE mes_work_orders SET status = 'delayed' WHERE id = ?").run(row.id);
    await database.prepare("UPDATE mes_schedule_tasks SET status = 'delayed' WHERE work_order_id = ? AND status != 'completed'").run(row.id);
    const operationId =
      row.current_operation_id ??
      (((await database.prepare("SELECT operation_id FROM mes_operation_executions WHERE work_order_id = ? ORDER BY sequence_no LIMIT 1").get(row.id)) as
        | { operation_id: number }
        | undefined)?.operation_id ?? 0);
    if (operationId) {
      await createEvent(database, row.id, operationId, "schedule_delay", "warning", `工单 ${row.work_order_no} 超出计划结束时间`, now, false);
    }
  }
}

async function createWorkOrderWithExecutions(
  database: Database,
  input: {
    orderNo: string;
    lotNo: string;
    taskId: number;
    taskIndex: number;
    orderOffset: number;
    productId: number;
    routeId: number;
    seed: ProductSeed;
    plannedQty: number;
    plannedStart: Date;
    now: Date;
  }
) {
  const totalHours = input.seed.operations.reduce((sum, item) => sum + item.setup / 60 + (item.cycle * input.plannedQty) / 3600, 0);
  const plannedEnd = addHours(input.plannedStart, totalHours + input.seed.operations.length * 0.6);
  const isFuture = input.plannedStart.getTime() > input.now.getTime();
  const ageRatio = clamp((input.now.getTime() - input.plannedStart.getTime()) / Math.max(1, plannedEnd.getTime() - input.plannedStart.getTime()), 0, 1.4);
  const orderId = await insertWorkOrder(database, {
    orderNo: input.orderNo,
    lotNo: input.lotNo,
    taskId: input.taskId,
    productId: input.productId,
    routeId: input.routeId,
    plannedQty: input.plannedQty,
    plannedStart: input.plannedStart,
    plannedEnd,
    status: isFuture ? "waiting" : ageRatio >= 1 ? "completed" : "running"
  });
  const routeOps = (await database
    .prepare("SELECT * FROM mes_route_operations WHERE route_id = ? ORDER BY sequence_no")
    .all(input.routeId)) as Array<{
    id: number;
    op_no: string;
    sequence_no: number;
    name: string;
    equipment_label: string;
    standard_cycle_seconds: number;
    setup_minutes: number;
    inspection_required: number;
    first_piece_required: number;
    defect_risk: number;
  }>;

  const currentStep = isFuture ? 0 : Math.min(routeOps.length, Math.floor(ageRatio * routeOps.length) + 1);
  let cursor = new Date(input.plannedStart);
  for (const routeOp of routeOps) {
    const durationMinutes = routeOp.setup_minutes + Math.ceil((routeOp.standard_cycle_seconds * input.plannedQty) / 60);
    const opEnd = addMinutes(cursor, durationMinutes);
    const status =
      isFuture || routeOp.sequence_no > currentStep
        ? "waiting"
        : routeOp.sequence_no < currentStep || ageRatio >= 1
          ? "completed"
          : (input.taskIndex + input.orderOffset) % 11 === 0
            ? "paused"
            : "running";
    const completionRatio = status === "completed" ? 1 : status === "running" || status === "paused" ? clamp(ageRatio * routeOps.length - routeOp.sequence_no + 1, 0.12, 0.86) : 0;
    const completedQty = Math.floor(input.plannedQty * completionRatio);
    const yieldRate = clamp(input.seed.yield - routeOp.defect_risk + seededJitter(input.taskIndex + routeOp.sequence_no, 0.012), 0.91, 0.996);
    const badQty = Math.round(completedQty * (1 - yieldRate));
    const goodQty = completedQty - badQty;
    const operatorId = pickOperatorId(routeOp.sequence_no + input.taskIndex);
    const actualCycle = round(routeOp.standard_cycle_seconds * input.seed.complexity * (0.9 + ((input.taskIndex + routeOp.sequence_no) % 7) * 0.055), 1);
    const startedAt = status === "waiting" ? null : cursor.toISOString();
    const endedAt = status === "completed" ? opEnd.toISOString() : null;
    const abnormal = status === "paused" ? 1 : 0;

    await insertExecution(database, {
      orderId,
      operationId: routeOp.id,
      sequenceNo: routeOp.sequence_no,
      equipmentLabel: routeOp.equipment_label,
      operatorId,
      plannedQty: input.plannedQty,
      inputQty: input.plannedQty,
      completedQty,
      goodQty,
      badQty,
      standardCycle: routeOp.standard_cycle_seconds,
      actualCycle,
      progress: round(completionRatio * 100, 1),
      status,
      abnormal,
      pauseReason: status === "paused" ? "过程节拍波动，现场确认中" : null,
      startedAt,
      endedAt,
      nowIso: input.now.toISOString()
    });

    await insertSchedule(database, {
      orderId,
      operationId: routeOp.id,
      equipmentLabel: routeOp.equipment_label,
      plannedStart: cursor,
      plannedEnd: opEnd,
      actualStart: startedAt,
      actualEnd: endedAt,
      status: status === "paused" ? "interrupted" : status === "waiting" ? "planned" : status,
      progress: round(completionRatio * 100, 1),
      sortIndex: routeOp.sequence_no + input.taskIndex * 10
    });

    if (completedQty > 0) {
      await createSeedReport(database, orderId, routeOp.id, operatorId, completedQty, goodQty, badQty, endedAt ?? input.now.toISOString(), status === "completed");
      await createSeedTrace(database, {
        lotNo: input.lotNo,
        orderId,
        operationId: routeOp.id,
        sequenceNo: routeOp.sequence_no,
        equipmentLabel: routeOp.equipment_label,
        operatorId,
        inputQty: input.plannedQty,
        outputQty: completedQty,
        goodQty,
        badQty,
        startedAt,
        endedAt,
        result: badQty > Math.max(1, completedQty * 0.04) ? "fail" : endedAt ? "pass" : "pending"
      });
      if (routeOp.inspection_required && (status === "completed" || routeOp.first_piece_required)) {
        const inspectionId = await createSeedInspection(database, {
          orderId,
          operationId: routeOp.id,
          inspectorId: pickInspectorId(routeOp.sequence_no + input.taskIndex),
          type: routeOp.first_piece_required ? "first_piece" : routeOp.name.includes("检测") ? "final" : "patrol",
          completedQty,
          badQty,
          inspectedAt: endedAt ?? addMinutes(new Date(startedAt ?? input.now), 30).toISOString()
        });
        if (inspectionId && badQty > 0) {
          await createDefects(database, inspectionId, badQty, routeOp.name);
        }
      }
    }

    if (status === "paused") {
      await createEvent(database, orderId, routeOp.id, "process_pause", "warning", `${input.orderNo} ${routeOp.name} 节拍异常，等待现场确认`, input.now.toISOString(), false);
    } else if (badQty > Math.max(2, completedQty * 0.05)) {
      await createEvent(database, orderId, routeOp.id, "quality_hold", "critical", `${input.orderNo} ${routeOp.name} 不良比例偏高，质量冻结`, input.now.toISOString(), status === "completed");
    }

    cursor = addMinutes(opEnd, 30 + (routeOp.sequence_no % 3) * 12);
  }
}

async function recalcAllWorkOrders(database: Database, now: string) {
  const orders = (await database.prepare("SELECT id FROM mes_work_orders").all()) as Array<{ id: number }>;
  for (const order of orders) {
    await recalcWorkOrder(database, order.id, now);
  }
}

async function recalcWorkOrder(database: Database, workOrderId: number, now: string) {
  const summary = (await database
    .prepare(
      `
      SELECT
        COUNT(*) AS total_ops,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_ops,
        SUM(CASE WHEN status IN ('running', 'paused', 'abnormal') THEN 1 ELSE 0 END) AS active_ops,
        SUM(completed_qty) AS completed_sum,
        SUM(good_qty) AS good_sum,
        SUM(bad_qty) AS bad_sum,
        SUM(planned_qty) AS planned_sum
      FROM mes_operation_executions
      WHERE work_order_id = ?
    `
    )
    .get(workOrderId)) as {
    total_ops: number;
    completed_ops: number;
    active_ops: number;
    completed_sum: number;
    good_sum: number;
    bad_sum: number;
    planned_sum: number;
  };
  const current = (await database
    .prepare("SELECT operation_id, status FROM mes_operation_executions WHERE work_order_id = ? AND status IN ('running', 'paused', 'abnormal', 'waiting') ORDER BY sequence_no LIMIT 1")
    .get(workOrderId)) as { operation_id: number; status: string } | undefined;
  const order = (await database.prepare("SELECT planned_qty, planned_end_at, status FROM mes_work_orders WHERE id = ?").get(workOrderId)) as
    | { planned_qty: number; planned_end_at: string; status: string }
    | undefined;
  if (!order) return;

  let status = current?.status ?? "completed";
  if (status === "waiting") status = new Date(order.planned_end_at).getTime() < Date.now() ? "delayed" : "waiting";
  if (summary.completed_ops === summary.total_ops) status = "completed";
  const progress = summary.planned_sum ? round((summary.completed_sum / summary.planned_sum) * 100, 1) : 0;
  await database
    .prepare(
      `
      UPDATE mes_work_orders
      SET completed_qty = ?, good_qty = ?, bad_qty = ?, progress_percent = ?, current_operation_id = ?,
          status = ?, actual_start_at = COALESCE(actual_start_at, (SELECT MIN(started_at) FROM mes_operation_executions WHERE work_order_id = ?)),
          actual_end_at = CASE WHEN ? = 'completed' THEN COALESCE(actual_end_at, ?) ELSE actual_end_at END
      WHERE id = ?
    `
    )
    .run(
      Math.min(order.planned_qty, Math.floor((summary.completed_sum || 0) / Math.max(1, summary.total_ops))),
      Math.floor((summary.good_sum || 0) / Math.max(1, summary.total_ops)),
      Math.floor((summary.bad_sum || 0) / Math.max(1, summary.total_ops)),
      progress,
      current?.operation_id ?? null,
      status,
      workOrderId,
      status,
      now,
      workOrderId
    );
}

async function recalcAllTasks(database: Database) {
  const tasks = (await database.prepare("SELECT id, planned_start_at, planned_end_at FROM mes_production_tasks").all()) as Array<{ id: number; planned_start_at: string; planned_end_at: string }>;
  for (const task of tasks) {
    const summary = (await database
      .prepare(
        `
        SELECT
          COUNT(*) AS total_orders,
          SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed_orders,
          SUM(CASE WHEN status IN ('abnormal', 'paused') THEN 1 ELSE 0 END) AS abnormal_orders,
          SUM(CASE WHEN status = 'delayed' THEN 1 ELSE 0 END) AS delayed_orders,
          SUM(CASE WHEN status = 'waiting' THEN 1 ELSE 0 END) AS waiting_orders,
          SUM(completed_qty) AS completed_qty,
          SUM(good_qty) AS good_qty,
          SUM(bad_qty) AS bad_qty
        FROM mes_work_orders
        WHERE task_id = ?
      `
      )
      .get(task.id)) as {
      total_orders: number;
      completed_orders: number;
      abnormal_orders: number;
      delayed_orders: number;
      waiting_orders: number;
      completed_qty: number;
      good_qty: number;
      bad_qty: number;
    };
    let status = "running";
    if (summary.completed_orders === summary.total_orders) status = "completed";
    else if (summary.abnormal_orders > 0) status = "abnormal";
    else if (summary.delayed_orders > 0 || new Date(task.planned_end_at).getTime() < Date.now()) status = "delayed";
    else if (summary.waiting_orders === summary.total_orders && new Date(task.planned_start_at).getTime() > Date.now()) status = "scheduled";
    await database
      .prepare(
        `
        UPDATE mes_production_tasks
        SET completed_qty = ?, good_qty = ?, bad_qty = ?, status = ?,
            actual_start_at = COALESCE(actual_start_at, (SELECT MIN(actual_start_at) FROM mes_work_orders WHERE task_id = ?)),
            actual_end_at = CASE WHEN ? = 'completed' THEN COALESCE(actual_end_at, (SELECT MAX(actual_end_at) FROM mes_work_orders WHERE task_id = ?)) ELSE actual_end_at END
        WHERE id = ?
      `
      )
      .run(summary.completed_qty || 0, summary.good_qty || 0, summary.bad_qty || 0, status, task.id, status, task.id, task.id);
  }
}

async function insertOperators(database: Database, nowIso: string) {
  const insert = database.prepare("INSERT INTO mes_operators(name, role, team, skill_tags, status) VALUES (?, ?, ?, ?, ?)");
  for (const [index, name] of operatorNames.entries()) {
    await insert.run(name, "operator", index % 2 === 0 ? "甲班" : "乙班", JSON.stringify(["机加工", index % 3 === 0 ? "调机" : "巡检配合"]), "active");
  }
  for (const [index, name] of inspectorNames.entries()) {
    await insert.run(name, "inspector", index % 2 === 0 ? "甲班" : "乙班", JSON.stringify(["质量检验", "量具"]), "active");
  }
  await insert.run("林班长", "leader", "甲班", JSON.stringify(["现场协调", "异常处理"]), "active");
  await insert.run("马班长", "leader", "乙班", JSON.stringify(["现场协调", "异常处理"]), "active");
  await database.prepare("INSERT INTO mes_simulation_state(key, value_json, updated_at) VALUES ('mes_operator_seeded_at', ?, ?)").run(JSON.stringify(nowIso), nowIso);
}

async function insertProduct(database: Database, seed: ProductSeed, nowIso: string) {
  const result = await database
    .prepare(
      "INSERT INTO mes_products(part_no, name, drawing_no, revision, material_grade, process_family, status, created_at) VALUES (?, ?, ?, ?, ?, ?, 'active', ?)"
    )
    .run(seed.partNo, seed.name, seed.drawingNo, seed.revision, seed.material, seed.family, nowIso);
  return Number(result.lastInsertRowid);
}

async function insertRoute(database: Database, productId: number, seed: ProductSeed, nowIso: string) {
  const result = await database
    .prepare("INSERT INTO mes_process_routes(product_id, route_code, route_name, revision, status, created_at) VALUES (?, ?, ?, ?, 'active', ?)")
    .run(productId, `RT-${seed.partNo}`, `${seed.name} 标准工艺路线`, seed.revision, nowIso);
  return Number(result.lastInsertRowid);
}

async function insertOperations(database: Database, routeId: number, seed: ProductSeed) {
  const insert = database.prepare(
    `
    INSERT INTO mes_route_operations(
      route_id, op_no, sequence_no, name, workstation, equipment_label, equipment_type,
      standard_cycle_seconds, setup_minutes, inspection_required, first_piece_required, defect_risk, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active')
  `
  );
  for (const [index, item] of seed.operations.entries()) {
    await insert.run(routeId, item.opNo, index + 1, item.name, item.workstation, item.equipmentLabel, item.equipmentType, item.cycle, item.setup, item.inspect ? 1 : 0, item.firstPiece ? 1 : 0, item.risk);
  }
}

async function insertTask(
  database: Database,
  input: {
    taskNo: string;
    productId: number;
    plannedQty: number;
    priority: number;
    plannedStart: Date;
    plannedEnd: Date;
    status: string;
    nowIso: string;
  }
) {
  const result = await database
    .prepare(
      `
      INSERT INTO mes_production_tasks(
        task_no, product_id, planned_qty, completed_qty, good_qty, bad_qty, priority,
        planned_start_at, planned_end_at, actual_start_at, actual_end_at, status, created_at
      ) VALUES (?, ?, ?, 0, 0, 0, ?, ?, ?, NULL, NULL, ?, ?)
    `
    )
    .run(input.taskNo, input.productId, input.plannedQty, input.priority, input.plannedStart.toISOString(), input.plannedEnd.toISOString(), input.status, input.nowIso);
  return Number(result.lastInsertRowid);
}

async function insertWorkOrder(
  database: Database,
  input: {
    orderNo: string;
    lotNo: string;
    taskId: number;
    productId: number;
    routeId: number;
    plannedQty: number;
    plannedStart: Date;
    plannedEnd: Date;
    status: string;
  }
) {
  const result = await database
    .prepare(
      `
      INSERT INTO mes_work_orders(
        work_order_no, task_id, product_id, route_id, lot_no, planned_qty, completed_qty, good_qty, bad_qty,
        current_operation_id, progress_percent, planned_start_at, planned_end_at, actual_start_at, actual_end_at, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0, NULL, 0, ?, ?, NULL, NULL, ?, ?)
    `
    )
    .run(input.orderNo, input.taskId, input.productId, input.routeId, input.lotNo, input.plannedQty, input.plannedStart.toISOString(), input.plannedEnd.toISOString(), input.status, input.plannedStart.toISOString());
  return Number(result.lastInsertRowid);
}

async function insertExecution(
  database: Database,
  input: {
    orderId: number;
    operationId: number;
    sequenceNo: number;
    equipmentLabel: string;
    operatorId: number;
    plannedQty: number;
    inputQty: number;
    completedQty: number;
    goodQty: number;
    badQty: number;
    standardCycle: number;
    actualCycle: number;
    progress: number;
    status: string;
    abnormal: number;
    pauseReason: string | null;
    startedAt: string | null;
    endedAt: string | null;
    nowIso: string;
  }
) {
  await database
    .prepare(
      `
      INSERT INTO mes_operation_executions(
        work_order_id, operation_id, sequence_no, equipment_label, operator_id, planned_qty, input_qty,
        completed_qty, good_qty, bad_qty, standard_cycle_seconds, actual_cycle_seconds, progress_percent,
        status, abnormal_flag, pause_reason, started_at, ended_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(
      input.orderId,
      input.operationId,
      input.sequenceNo,
      input.equipmentLabel,
      input.operatorId,
      input.plannedQty,
      input.inputQty,
      input.completedQty,
      input.goodQty,
      input.badQty,
      input.standardCycle,
      input.actualCycle,
      input.progress,
      input.status,
      input.abnormal,
      input.pauseReason,
      input.startedAt,
      input.endedAt,
      input.nowIso
    );
}

async function insertSchedule(
  database: Database,
  input: {
    orderId: number;
    operationId: number;
    equipmentLabel: string;
    plannedStart: Date;
    plannedEnd: Date;
    actualStart: string | null;
    actualEnd: string | null;
    status: string;
    progress: number;
    sortIndex: number;
  }
) {
  await database
    .prepare(
      `
      INSERT INTO mes_schedule_tasks(
        work_order_id, operation_id, equipment_label, planned_start_at, planned_end_at,
        actual_start_at, actual_end_at, status, progress_percent, sort_index
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(input.orderId, input.operationId, input.equipmentLabel, input.plannedStart.toISOString(), input.plannedEnd.toISOString(), input.actualStart, input.actualEnd, input.status, input.progress, input.sortIndex);
}

async function maybeCreateReport(database: Database, row: ExecutionRow, produced: number, good: number, bad: number, completed: boolean, now: string) {
  const last = (await database
    .prepare("SELECT COALESCE(SUM(reported_qty), 0) AS qty FROM mes_production_reports WHERE work_order_id = ? AND operation_id = ?")
    .get(row.work_order_id, row.operation_id)) as { qty: number };
  if (!completed && row.completed_qty + produced - last.qty < 35) {
    return;
  }
  await createSeedReport(database, row.work_order_id, row.operation_id, row.operator_id ?? pickOperatorId(row.sequence_no), produced, good, bad, now, completed);
}

async function createSeedReport(database: Database, workOrderId: number, operationId: number, operatorId: number | null, qty: number, good: number, bad: number, reportedAt: string, completed: boolean) {
  if (qty <= 0) return;
  const reportNo = `RP-${formatCompactDate(new Date(reportedAt))}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  await database
    .prepare(
      "INSERT OR IGNORE INTO mes_production_reports(report_no, work_order_id, operation_id, operator_id, reported_qty, good_qty, bad_qty, report_type, reported_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(reportNo, workOrderId, operationId, operatorId, qty, good, bad, "auto", reportedAt, completed ? "工序完工报工" : "阶段性报工");
}

async function createSeedInspection(
  database: Database,
  input: {
    orderId: number;
    operationId: number;
    inspectorId: number;
    type: string;
    completedQty: number;
    badQty: number;
    inspectedAt: string;
  }
) {
  const sampleQty = Math.max(3, Math.min(20, Math.ceil(input.completedQty * 0.08)));
  const failQty = Math.min(sampleQty, input.badQty > 0 ? Math.max(1, Math.round((input.badQty / Math.max(1, input.completedQty)) * sampleQty)) : 0);
  const result = failQty === 0 ? "pass" : failQty > 2 ? "fail" : "conditional_accept";
  const inspectionNo = `QI-${formatCompactDate(new Date(input.inspectedAt))}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const insert = await database
    .prepare(
      "INSERT OR IGNORE INTO mes_quality_inspections(inspection_no, work_order_id, operation_id, inspector_id, inspection_type, sample_qty, pass_qty, fail_qty, result, inspected_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(inspectionNo, input.orderId, input.operationId, input.inspectorId, input.type, sampleQty, sampleQty - failQty, failQty, result, input.inspectedAt, failQty ? "存在不合格样本，已记录缺陷" : "检验通过");
  return Number(insert.lastInsertRowid);
}

async function createInspection(database: Database, row: ExecutionRow, goodQty: number, badQty: number, type: string, now: string) {
  const inspectionId = await createSeedInspection(database, {
    orderId: row.work_order_id,
    operationId: row.operation_id,
    inspectorId: pickInspectorId(row.sequence_no),
    type,
    completedQty: goodQty + badQty,
    badQty,
    inspectedAt: now
  });
  if (inspectionId && badQty > 0) {
    await createDefects(database, inspectionId, badQty, row.operation_name);
  }
}

async function createDefects(database: Database, inspectionId: number, badQty: number, operationName: string) {
  const defectType = defectForOperation(operationName);
  const disposition = badQty > 4 ? "rework" : badQty > 1 ? "concession" : "scrap";
  await database
    .prepare("INSERT INTO mes_quality_defects(inspection_id, defect_type, defect_qty, disposition) VALUES (?, ?, ?, ?)")
    .run(inspectionId, defectType, Math.max(1, badQty), disposition);
}

async function createSeedTrace(
  database: Database,
  input: {
    lotNo: string;
    orderId: number;
    operationId: number;
    sequenceNo: number;
    equipmentLabel: string;
    operatorId: number | null;
    inputQty: number;
    outputQty: number;
    goodQty: number;
    badQty: number;
    startedAt: string | null;
    endedAt: string | null;
    result: string;
  }
) {
  await database
    .prepare(
      `
      INSERT INTO mes_traceability_records(
        lot_no, work_order_id, operation_id, sequence_no, equipment_label, operator_id,
        input_qty, output_qty, good_qty, bad_qty, quality_result, started_at, ended_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
    .run(input.lotNo, input.orderId, input.operationId, input.sequenceNo, input.equipmentLabel, input.operatorId, input.inputQty, input.outputQty, input.goodQty, input.badQty, input.result, input.startedAt, input.endedAt);
}

async function ensureTrace(database: Database, row: ExecutionRow, now: string) {
  const existing = (await database
    .prepare("SELECT id FROM mes_traceability_records WHERE work_order_id = ? AND operation_id = ?")
    .get(row.work_order_id, row.operation_id)) as { id: number } | undefined;
  if (existing) return;
  await createSeedTrace(database, {
    lotNo: row.lot_no,
    orderId: row.work_order_id,
    operationId: row.operation_id,
    sequenceNo: row.sequence_no,
    equipmentLabel: row.equipment_label,
    operatorId: row.operator_id,
    inputQty: row.input_qty,
    outputQty: row.completed_qty,
    goodQty: row.good_qty,
    badQty: row.bad_qty,
    startedAt: row.started_at ?? now,
    endedAt: null,
    result: "pending"
  });
}

async function finalizeTrace(database: Database, row: ExecutionRow, outputQty: number, goodQty: number, badQty: number, now: string) {
  const existing = (await database
    .prepare("SELECT id FROM mes_traceability_records WHERE work_order_id = ? AND operation_id = ?")
    .get(row.work_order_id, row.operation_id)) as { id: number } | undefined;
  if (existing) {
    await database
      .prepare(
        "UPDATE mes_traceability_records SET output_qty = ?, good_qty = ?, bad_qty = ?, quality_result = ?, ended_at = ? WHERE id = ?"
      )
      .run(outputQty, goodQty, badQty, badQty > Math.max(1, outputQty * 0.04) ? "fail" : "pass", now, existing.id);
    return;
  }
  await createSeedTrace(database, {
    lotNo: row.lot_no,
    orderId: row.work_order_id,
    operationId: row.operation_id,
    sequenceNo: row.sequence_no,
    equipmentLabel: row.equipment_label,
    operatorId: row.operator_id,
    inputQty: row.input_qty,
    outputQty,
    goodQty,
    badQty,
    startedAt: row.started_at ?? now,
    endedAt: now,
    result: badQty > Math.max(1, outputQty * 0.04) ? "fail" : "pass"
  });
}

async function pauseExecution(database: Database, row: ExecutionRow, reason: string, eventType: string, severity: string, now: string) {
  await database
    .prepare("UPDATE mes_operation_executions SET status = 'paused', abnormal_flag = 1, pause_reason = ?, updated_at = ? WHERE id = ?")
    .run(reason, now, row.id);
  await database.prepare("UPDATE mes_schedule_tasks SET status = 'interrupted' WHERE work_order_id = ? AND operation_id = ?").run(row.work_order_id, row.operation_id);
  await database.prepare("UPDATE mes_work_orders SET status = 'paused' WHERE id = ?").run(row.work_order_id);
  await createEvent(database, row.work_order_id, row.operation_id, eventType, severity, `${row.work_order_no} ${row.operation_name} ${reason}`, now, false);
}

async function createEvent(database: Database, workOrderId: number, operationId: number, eventType: string, severity: string, message: string, occurredAt: string, closed: boolean) {
  const duplicate = (await database
    .prepare("SELECT id FROM mes_execution_events WHERE work_order_id = ? AND operation_id = ? AND event_type = ? AND status = 'open'")
    .get(workOrderId, operationId, eventType)) as { id: number } | undefined;
  if (duplicate) return;
  const eventNo = `EV-${formatCompactDate(new Date(occurredAt))}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  await database
    .prepare(
      "INSERT OR IGNORE INTO mes_execution_events(event_no, work_order_id, operation_id, event_type, severity, status, message, occurred_at, resolved_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    )
    .run(eventNo, workOrderId, operationId, eventType, severity, closed ? "closed" : "open", message, occurredAt, closed ? occurredAt : null);
}

async function dailyOutput(database: Database) {
  return (await database
    .prepare(
      `
      SELECT strftime('%m-%d', reported_at) AS day, SUM(good_qty) AS good, SUM(bad_qty) AS bad
      FROM mes_production_reports
      WHERE reported_at > datetime('now', '-13 days')
      GROUP BY day
      ORDER BY MIN(reported_at)
    `
    )
    .all()) as Array<{ day: string; good: number; bad: number }>;
}

async function processWip(database: Database) {
  return (await database
    .prepare(
      `
      SELECT o.name AS operation, SUM(e.planned_qty - e.completed_qty) AS qty
      FROM mes_operation_executions e
      JOIN mes_route_operations o ON o.id = e.operation_id
      WHERE e.status IN ('waiting', 'running', 'paused', 'abnormal')
      GROUP BY o.name
      ORDER BY qty DESC
      LIMIT 8
    `
    )
    .all()) as Array<{ operation: string; qty: number }>;
}

async function qualityTrend(database: Database) {
  return (await database
    .prepare(
      `
      SELECT strftime('%m-%d', reported_at) AS day,
             ROUND(SUM(good_qty) * 100.0 / NULLIF(SUM(good_qty + bad_qty), 0), 1) AS yield
      FROM mes_production_reports
      WHERE reported_at > datetime('now', '-13 days')
      GROUP BY day
      ORDER BY MIN(reported_at)
    `
    )
    .all()) as Array<{ day: string; yield: number }>;
}

function workOrderQuery(suffix: string) {
  return `
    SELECT w.*, t.task_no, p.name AS product_name, p.part_no, o.name AS current_operation_name
    FROM mes_work_orders w
    JOIN mes_production_tasks t ON t.id = w.task_id
    JOIN mes_products p ON p.id = w.product_id
    LEFT JOIN mes_route_operations o ON o.id = w.current_operation_id
    ORDER BY
      CASE w.status
        WHEN 'running' THEN 1
        WHEN 'delayed' THEN 2
        WHEN 'abnormal' THEN 3
        WHEN 'paused' THEN 4
        WHEN 'waiting' THEN 5
        ELSE 6
      END,
      w.planned_start_at DESC
    ${suffix}
  `;
}

async function cleanupMes(database: Database) {
  await database.prepare("DELETE FROM mes_execution_events WHERE status = 'closed' AND resolved_at < datetime('now', '-90 days')").run();
}

function plannedTaskStatus(index: number, start: Date, now: Date) {
  if (start.getTime() > now.getTime()) return "scheduled";
  if (index % 13 === 0) return "abnormal";
  if (index % 9 === 0) return "delayed";
  return "running";
}

function op(opNo: string, name: string, workstation: string, equipmentLabel: string, equipmentType: string, cycle: number, setup: number, inspect: boolean, firstPiece: boolean, risk: number) {
  return { opNo, name, workstation, equipmentLabel, equipmentType, cycle, setup, inspect, firstPiece, risk };
}

function pickOperatorId(seed: number) {
  return (seed % operatorNames.length) + 1;
}

function pickInspectorId(seed: number) {
  return operatorNames.length + (seed % inspectorNames.length) + 1;
}

function defectForOperation(operationName: string) {
  if (operationName.includes("钻孔") || operationName.includes("攻丝")) return "孔位偏移";
  if (operationName.includes("热处理")) return "热处理硬度不足";
  if (operationName.includes("清洗")) return "清洗残留";
  if (operationName.includes("去毛刺")) return "毛刺残留";
  if (operationName.includes("车削") || operationName.includes("铣削") || operationName.includes("精磨")) return "尺寸超差";
  return defectTypes[Math.floor(Math.random() * defectTypes.length)];
}

async function scalar(database: Database, sql: string) {
  const row = (await database.prepare(sql).get()) as { "COUNT(*)": number } | undefined;
  return Number(row?.["COUNT(*)"] ?? 0);
}

function average(values: number[]) {
  if (!values.length) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function addHours(date: Date, hours: number) {
  return new Date(date.getTime() + hours * 3_600_000);
}

function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60_000);
}

function formatCompactDate(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}${month}${day}`;
}

function seededJitter(seed: number, amount: number) {
  const value = Math.sin(seed * 12.9898) * 43758.5453;
  return (value - Math.floor(value) - 0.5) * amount;
}

function jitter(amount: number) {
  return (Math.random() - 0.5) * amount;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
