import type { Database } from "./database";
import { getSimulationIntervalMs, isSimulationEnabled } from "./simulation-config";
import type {
  ErpApInvoice,
  ErpArInvoice,
  ErpBomLine,
  ErpCustomer,
  ErpInventoryBalance,
  ErpInventoryMovement,
  ErpItem,
  ErpMarginSnapshot,
  ErpMrpSuggestion,
  ErpPurchaseOrder,
  ErpSalesOrder,
  ErpSnapshot,
  ErpSupplier
} from "./erp-types";
import { getErpAiAgents, getErpAiDecisions } from "./erp-ai";

type ItemSeed = {
  code: string;
  name: string;
  type: "raw" | "semi" | "finished" | "tooling" | "consumable";
  spec: string;
  unit: string;
  cost: number;
  price: number;
  safety: number;
  reorder: number;
};

const customers = [
  ["CUST-001", "华东汽车零部件", "汽车零部件", "华东", "A", "NET30", "周经理"],
  ["CUST-002", "北方液压装备", "工程机械", "华北", "B", "NET45", "王经理"],
  ["CUST-003", "南方机器人科技", "自动化设备", "华南", "A", "NET30", "陈经理"],
  ["CUST-004", "西部重工集团", "重工装备", "西南", "B", "NET60", "李经理"],
  ["CUST-005", "长三角精密机械", "精密机械", "华东", "A", "NET30", "赵经理"],
  ["CUST-006", "海港船舶配套", "船舶配套", "华南", "C", "NET60", "孙经理"],
  ["CUST-007", "中原传动系统", "传动设备", "华中", "B", "NET45", "刘经理"],
  ["CUST-008", "山城装备制造", "装备制造", "西南", "B", "NET45", "何经理"],
  ["CUST-009", "京津智能制造", "智能制造", "华北", "A", "NET30", "郭经理"],
  ["CUST-010", "江南泵阀集团", "泵阀", "华东", "A", "NET30", "许经理"],
  ["CUST-011", "东海能源设备", "能源设备", "华东", "C", "NET60", "罗经理"],
  ["CUST-012", "湾区轨交装备", "轨道交通", "华南", "B", "NET45", "唐经理"]
] as const;

const suppliers = [
  ["SUP-001", "宏盛铝材", "铝材", "华东", "A", 7, "NET30"],
  ["SUP-002", "天工特钢", "不锈钢", "华北", "A", 12, "NET45"],
  ["SUP-003", "鲁南铸造", "铸件毛坯", "华东", "B", 18, "NET45"],
  ["SUP-004", "西南锻造", "锻件", "西南", "B", 20, "NET60"],
  ["SUP-005", "锐锋刀具", "刀具耗材", "华南", "A", 5, "NET30"],
  ["SUP-006", "洁能化工", "清洗剂", "华东", "B", 9, "NET30"],
  ["SUP-007", "蓝盾冷却液", "冷却液", "华中", "A", 6, "NET30"],
  ["SUP-008", "精砂磨具", "磨具", "华北", "B", 10, "NET45"],
  ["SUP-009", "恒压液压件", "液压辅件", "华东", "C", 14, "NET60"],
  ["SUP-010", "安联包装", "包装材料", "华南", "B", 8, "NET30"]
] as const;

const items: ItemSeed[] = [
  item("FG-ALV-2040", "铝合金阀体", "finished", "ALV-2040", "件", 126, 238, 120, 180),
  item("FG-SSB-1180", "不锈钢轴套", "finished", "SSB-1180", "件", 92, 168, 150, 220),
  item("FG-BRK-7300", "汽车支架", "finished", "BRK-7300", "件", 78, 142, 180, 260),
  item("FG-GEC-5100", "减速机端盖", "finished", "GEC-5100", "件", 156, 276, 100, 160),
  item("FG-HVB-3300", "液压阀块", "finished", "HVB-3300", "件", 212, 386, 90, 140),
  item("RM-AL-6061", "铝棒 AL6061", "raw", "直径 80mm", "kg", 28, 0, 800, 1200),
  item("RM-SUS-304", "不锈钢棒料 SUS304", "raw", "直径 60mm", "kg", 42, 0, 700, 1000),
  item("RM-QT-450", "球铁毛坯 QT450", "raw", "支架毛坯", "件", 36, 0, 550, 820),
  item("RM-HT-250", "灰铁毛坯 HT250", "raw", "端盖毛坯", "件", 62, 0, 420, 650),
  item("RM-42CRMO", "42CrMo 锻件", "raw", "阀块锻件", "件", 96, 0, 360, 560),
  item("CON-COOLANT", "冷却液", "consumable", "半合成 18L", "桶", 185, 0, 45, 70),
  item("CON-CLEANER", "清洗剂", "consumable", "水基 25L", "桶", 156, 0, 38, 60),
  item("TOOL-INSERT", "数控刀片", "tooling", "CNMG1204", "片", 36, 0, 320, 460),
  item("TOOL-DRILL", "合金钻头", "tooling", "D8-D16", "支", 88, 0, 80, 120),
  item("TOOL-WHEEL", "砂轮", "tooling", "精磨专用", "片", 260, 0, 24, 40),
  item("PKG-BOX", "周转包装箱", "consumable", "塑料箱", "个", 48, 0, 160, 240)
];

const boms: Record<string, Array<[string, number, number]>> = {
  "FG-ALV-2040": [["RM-AL-6061", 2.8, 0.04], ["CON-COOLANT", 0.012, 0], ["TOOL-INSERT", 0.08, 0], ["TOOL-DRILL", 0.015, 0], ["PKG-BOX", 0.05, 0]],
  "FG-SSB-1180": [["RM-SUS-304", 1.9, 0.035], ["CON-COOLANT", 0.01, 0], ["TOOL-INSERT", 0.06, 0], ["TOOL-WHEEL", 0.012, 0], ["PKG-BOX", 0.04, 0]],
  "FG-BRK-7300": [["RM-QT-450", 1, 0.03], ["CON-COOLANT", 0.008, 0], ["TOOL-DRILL", 0.025, 0], ["PKG-BOX", 0.06, 0]],
  "FG-GEC-5100": [["RM-HT-250", 1, 0.035], ["CON-CLEANER", 0.018, 0], ["TOOL-INSERT", 0.09, 0], ["TOOL-DRILL", 0.02, 0], ["PKG-BOX", 0.05, 0]],
  "FG-HVB-3300": [["RM-42CRMO", 1, 0.04], ["CON-CLEANER", 0.02, 0], ["CON-COOLANT", 0.018, 0], ["TOOL-INSERT", 0.12, 0], ["TOOL-DRILL", 0.05, 0], ["PKG-BOX", 0.05, 0]]
};

export async function initializeErpSchema(database: Database) {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS erp_customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      industry TEXT NOT NULL,
      region TEXT NOT NULL,
      credit_level TEXT NOT NULL,
      payment_terms TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      region TEXT NOT NULL,
      rating TEXT NOT NULL,
      lead_time_days INTEGER NOT NULL,
      payment_terms TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      item_type TEXT NOT NULL,
      specification TEXT NOT NULL,
      unit TEXT NOT NULL,
      standard_cost REAL NOT NULL,
      sale_price REAL NOT NULL,
      safety_stock INTEGER NOT NULL,
      reorder_point INTEGER NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_boms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      parent_item_id INTEGER NOT NULL,
      bom_code TEXT NOT NULL UNIQUE,
      revision TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (parent_item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_bom_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      bom_id INTEGER NOT NULL,
      component_item_id INTEGER NOT NULL,
      qty_per REAL NOT NULL,
      scrap_rate REAL NOT NULL,
      FOREIGN KEY (bom_id) REFERENCES erp_boms(id),
      FOREIGN KEY (component_item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_warehouses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      warehouse_code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      warehouse_type TEXT NOT NULL,
      location TEXT NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_inventory_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      warehouse_id INTEGER NOT NULL,
      qty_on_hand REAL NOT NULL,
      qty_reserved REAL NOT NULL,
      qty_available REAL NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(item_id, warehouse_id),
      FOREIGN KEY (item_id) REFERENCES erp_items(id),
      FOREIGN KEY (warehouse_id) REFERENCES erp_warehouses(id)
    );

    CREATE TABLE IF NOT EXISTS erp_inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      movement_no TEXT NOT NULL UNIQUE,
      item_id INTEGER NOT NULL,
      warehouse_id INTEGER NOT NULL,
      movement_type TEXT NOT NULL,
      qty REAL NOT NULL,
      reference_type TEXT NOT NULL,
      reference_no TEXT NOT NULL,
      moved_at TEXT NOT NULL,
      note TEXT,
      FOREIGN KEY (item_id) REFERENCES erp_items(id),
      FOREIGN KEY (warehouse_id) REFERENCES erp_warehouses(id)
    );

    CREATE TABLE IF NOT EXISTS erp_sales_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sales_order_no TEXT NOT NULL UNIQUE,
      customer_id INTEGER NOT NULL,
      order_date TEXT NOT NULL,
      required_date TEXT NOT NULL,
      status TEXT NOT NULL,
      currency TEXT NOT NULL,
      total_amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (customer_id) REFERENCES erp_customers(id)
    );

    CREATE TABLE IF NOT EXISTS erp_sales_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sales_order_id INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      qty_ordered REAL NOT NULL,
      qty_shipped REAL NOT NULL,
      unit_price REAL NOT NULL,
      line_amount REAL NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (sales_order_id) REFERENCES erp_sales_orders(id),
      FOREIGN KEY (item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_order_no TEXT NOT NULL UNIQUE,
      supplier_id INTEGER NOT NULL,
      order_date TEXT NOT NULL,
      expected_date TEXT NOT NULL,
      status TEXT NOT NULL,
      currency TEXT NOT NULL,
      total_amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (supplier_id) REFERENCES erp_suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS erp_purchase_order_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_order_id INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      qty_ordered REAL NOT NULL,
      qty_received REAL NOT NULL,
      unit_price REAL NOT NULL,
      line_amount REAL NOT NULL,
      status TEXT NOT NULL,
      FOREIGN KEY (purchase_order_id) REFERENCES erp_purchase_orders(id),
      FOREIGN KEY (item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_mrp_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_no TEXT NOT NULL UNIQUE,
      run_at TEXT NOT NULL,
      demand_horizon_days INTEGER NOT NULL,
      status TEXT NOT NULL,
      message TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS erp_mrp_suggestions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      demand_qty REAL NOT NULL,
      on_hand_qty REAL NOT NULL,
      incoming_qty REAL NOT NULL,
      shortage_qty REAL NOT NULL,
      suggested_order_qty REAL NOT NULL,
      suggested_due_date TEXT NOT NULL,
      suggestion_type TEXT NOT NULL,
      FOREIGN KEY (run_id) REFERENCES erp_mrp_runs(id),
      FOREIGN KEY (item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_ar_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      sales_order_id INTEGER NOT NULL,
      customer_id INTEGER NOT NULL,
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (sales_order_id) REFERENCES erp_sales_orders(id),
      FOREIGN KEY (customer_id) REFERENCES erp_customers(id)
    );

    CREATE TABLE IF NOT EXISTS erp_ap_invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_no TEXT NOT NULL UNIQUE,
      purchase_order_id INTEGER NOT NULL,
      supplier_id INTEGER NOT NULL,
      invoice_date TEXT NOT NULL,
      due_date TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_amount REAL NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (purchase_order_id) REFERENCES erp_purchase_orders(id),
      FOREIGN KEY (supplier_id) REFERENCES erp_suppliers(id)
    );

    CREATE TABLE IF NOT EXISTS erp_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      payment_no TEXT NOT NULL UNIQUE,
      payment_type TEXT NOT NULL,
      partner_type TEXT NOT NULL,
      partner_id INTEGER NOT NULL,
      invoice_no TEXT NOT NULL,
      amount REAL NOT NULL,
      paid_at TEXT NOT NULL,
      method TEXT NOT NULL,
      note TEXT
    );

    CREATE TABLE IF NOT EXISTS erp_margin_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sales_order_id INTEGER NOT NULL,
      item_id INTEGER NOT NULL,
      revenue REAL NOT NULL,
      standard_cost REAL NOT NULL,
      gross_margin REAL NOT NULL,
      gross_margin_rate REAL NOT NULL,
      snapshot_at TEXT NOT NULL,
      FOREIGN KEY (sales_order_id) REFERENCES erp_sales_orders(id),
      FOREIGN KEY (item_id) REFERENCES erp_items(id)
    );

    CREATE TABLE IF NOT EXISTS erp_simulation_state (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_erp_sales_status_date ON erp_sales_orders(status, order_date);
    CREATE INDEX IF NOT EXISTS idx_erp_purchase_status_date ON erp_purchase_orders(status, order_date);
    CREATE INDEX IF NOT EXISTS idx_erp_inventory_item ON erp_inventory_balances(item_id, warehouse_id);
    CREATE INDEX IF NOT EXISTS idx_erp_movements_time ON erp_inventory_movements(moved_at);
    CREATE INDEX IF NOT EXISTS idx_erp_ar_status_due ON erp_ar_invoices(status, due_date);
    CREATE INDEX IF NOT EXISTS idx_erp_ap_status_due ON erp_ap_invoices(status, due_date);
  `);
}

export async function seedErpIfNeeded(database: Database) {
  const count = (await database.prepare("SELECT COUNT(*) AS count FROM erp_items").get()) as { count: number };
  if (count.count > 0) return;

  const now = new Date();
  const nowIso = now.toISOString();
  await seedCustomers(database, nowIso);
  await seedSuppliers(database, nowIso);
  await seedItems(database, nowIso);
  await seedWarehouses(database);
  await seedBoms(database, nowIso);
  await seedInventory(database, nowIso);
  await seedSalesOrders(database, now);
  await seedPurchaseOrders(database, now);
  await refreshInventoryReservations(database, nowIso);
  await seedMrp(database, now);
  await database
    .prepare("INSERT INTO erp_simulation_state(key, value_json, updated_at) VALUES ('last_erp_tick_at', ?, ?)")
    .run(JSON.stringify(Date.now()), nowIso);
}

export async function getErpSnapshot(database: Database): Promise<ErpSnapshot> {
  await runErpSimulation(database);
  const timestamp = new Date().toISOString();
  return {
    timestamp,
    overview: await overview(database),
    customers: await customersSnapshot(database),
    suppliers: await suppliersSnapshot(database),
    items: await itemsSnapshot(database),
    bomLines: await bomSnapshot(database),
    salesOrders: await salesOrdersSnapshot(database),
    purchaseOrders: await purchaseOrdersSnapshot(database),
    inventory: await inventorySnapshot(database),
    movements: await movementSnapshot(database),
    mrp: await mrpSnapshot(database),
    arInvoices: await arSnapshot(database),
    apInvoices: await apSnapshot(database),
    margins: await marginSnapshot(database),
    aiAgents: await getErpAiAgents(database),
    aiDecisions: await getErpAiDecisions(database),
    charts: {
      salesTrend: await salesTrend(database),
      purchaseTrend: await purchaseTrend(database),
      cashTrend: await cashTrend(database),
      marginByProduct: await marginByProduct(database),
      inventoryRisk: await inventoryRisk(database)
    }
  };
}

async function runErpSimulation(database: Database) {
  if (!isSimulationEnabled("ERP")) return;

  const nowMs = Date.now();
  const state = (await database.prepare("SELECT value_json FROM erp_simulation_state WHERE key = 'last_erp_tick_at'").get()) as
    | { value_json: string }
    | undefined;
  const lastTick = state ? Number(JSON.parse(state.value_json)) : nowMs;
  const minIntervalMs = getSimulationIntervalMs("ERP");
  if (nowMs - lastTick < minIntervalMs) return;

  const now = new Date();
  const nowIso = now.toISOString();
  if (Math.random() < 0.65) await createLiveSalesOrder(database, now);
  if (Math.random() < 0.45) await createLivePurchaseOrder(database, now);
  await advanceInvoices(database, now);
  await refreshInventoryReservations(database, nowIso);
  await seedMrp(database, now, true);
  await database
    .prepare(
      "INSERT INTO erp_simulation_state(key, value_json, updated_at) VALUES ('last_erp_tick_at', ?, ?) ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at"
    )
    .run(JSON.stringify(nowMs), nowIso);
}

async function seedCustomers(database: Database, nowIso: string) {
  const insert = database.prepare(
    "INSERT INTO erp_customers(customer_code, name, industry, region, credit_level, payment_terms, contact_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)"
  );
  for (const row of customers) await insert.run(...row, nowIso);
}

async function seedSuppliers(database: Database, nowIso: string) {
  const insert = database.prepare(
    "INSERT INTO erp_suppliers(supplier_code, name, category, region, rating, lead_time_days, payment_terms, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)"
  );
  for (const row of suppliers) await insert.run(...row, nowIso);
}

async function seedItems(database: Database, nowIso: string) {
  const insert = database.prepare(
    "INSERT INTO erp_items(item_code, name, item_type, specification, unit, standard_cost, sale_price, safety_stock, reorder_point, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)"
  );
  for (const row of items) await insert.run(row.code, row.name, row.type, row.spec, row.unit, row.cost, row.price, row.safety, row.reorder, nowIso);
}

async function seedWarehouses(database: Database) {
  const rows = [
    ["WH-RAW", "原材料仓", "raw", "北区一号库"],
    ["WH-FG", "成品仓", "finished", "南区成品库"],
    ["WH-CONS", "辅料仓", "consumable", "公辅仓"],
    ["WH-WIP", "生产待转仓", "wip", "车间边线库"]
  ] as const;
  const insert = database.prepare("INSERT INTO erp_warehouses(warehouse_code, name, warehouse_type, location, status) VALUES (?, ?, ?, ?, 'active')");
  for (const row of rows) await insert.run(...row);
}

async function seedBoms(database: Database, nowIso: string) {
  const itemIds = await itemIdMap(database);
  const insertBom = database.prepare("INSERT INTO erp_boms(parent_item_id, bom_code, revision, status, created_at) VALUES (?, ?, 'A', 'active', ?)");
  const insertLine = database.prepare("INSERT INTO erp_bom_lines(bom_id, component_item_id, qty_per, scrap_rate) VALUES (?, ?, ?, ?)");
  for (const [parentCode, lines] of Object.entries(boms)) {
    const parentId = await itemIds.get(parentCode);
    if (!parentId) continue;
    const bomId = Number((await insertBom.run(parentId, `BOM-${parentCode}`, nowIso)).lastInsertRowid);
    for (const [componentCode, qtyPer, scrapRate] of lines) {
      const componentId = await itemIds.get(componentCode);
      if (componentId) await insertLine.run(bomId, componentId, qtyPer, scrapRate);
    }
  }
}

async function seedInventory(database: Database, nowIso: string) {
  const warehouses = await warehouseIdMap(database);
  const insert = database.prepare("INSERT INTO erp_inventory_balances(item_id, warehouse_id, qty_on_hand, qty_reserved, qty_available, updated_at) VALUES (?, ?, ?, 0, ?, ?)");
  const movement = database.prepare("INSERT INTO erp_inventory_movements(movement_no, item_id, warehouse_id, movement_type, qty, reference_type, reference_no, moved_at, note) VALUES (?, ?, ?, 'adjustment_in', ?, 'initial', 'INIT', ?, '期初库存')");
  const dbItems = (await database.prepare("SELECT id, item_code, item_type, safety_stock FROM erp_items ORDER BY id").all()) as Array<{ id: number; item_code: string; item_type: string; safety_stock: number }>;
  for (const [index, row] of dbItems.entries()) {
    const wh = row.item_type === "finished" ? await warehouses.get("WH-FG") : row.item_type === "raw" ? await warehouses.get("WH-RAW") : await warehouses.get("WH-CONS");
    if (!wh) continue;
    const factor = index % 7 === 0 ? 0.55 : index % 6 === 0 ? 7.2 : 1.5 + (index % 5) * 0.55;
    const qty = Math.round(row.safety_stock * factor);
    await insert.run(row.id, wh, qty, qty, nowIso);
    await movement.run(`MV-INIT-${String(index + 1).padStart(3, "0")}`, row.id, wh, qty, addDays(new Date(), -180).toISOString());
  }
}

async function seedSalesOrders(database: Database, now: Date) {
  for (let i = 0; i < 120; i++) {
    const orderDate = addDays(now, -170 + i * 1.45);
    const requiredDate = addDays(orderDate, 12 + (i % 6) * 5);
    await createSalesOrder(database, {
      no: `SO-${formatCompactDate(orderDate)}-${String(i + 1).padStart(4, "0")}`,
      customerId: (i % customers.length) + 1,
      orderDate,
      requiredDate,
      seed: i,
      live: false
    });
  }
}

async function createLiveSalesOrder(database: Database, now: Date) {
  const seq = await scalar(database, "SELECT COUNT(*) FROM erp_sales_orders") + 1;
  await createSalesOrder(database, {
    no: `SO-LIVE-${formatCompactDate(now)}-${String(seq).padStart(4, "0")}`,
    customerId: (seq % customers.length) + 1,
    orderDate: now,
    requiredDate: addDays(now, 10 + (seq % 5) * 6),
    seed: seq,
    live: true
  });
}

async function createSalesOrder(database: Database, input: { no: string; customerId: number; orderDate: Date; requiredDate: Date; seed: number; live: boolean }) {
  const finished = (await database.prepare("SELECT id, sale_price, standard_cost FROM erp_items WHERE item_type = 'finished' ORDER BY id").all()) as Array<{ id: number; sale_price: number; standard_cost: number }>;
  const status = input.live ? "confirmed" : salesStatus(input.seed, input.requiredDate);
  const lineCount = (input.seed % 3) + 1;
  let total = 0;
  const orderId = Number(
    (await database
      .prepare("INSERT OR IGNORE INTO erp_sales_orders(sales_order_no, customer_id, order_date, required_date, status, currency, total_amount, paid_amount, created_at) VALUES (?, ?, ?, ?, ?, 'CNY', 0, 0, ?)")
      .run(input.no, input.customerId, input.orderDate.toISOString(), input.requiredDate.toISOString(), status, input.orderDate.toISOString())).lastInsertRowid
  );
  if (!orderId) return;

  const insertLine = database.prepare("INSERT INTO erp_sales_order_lines(sales_order_id, item_id, qty_ordered, qty_shipped, unit_price, line_amount, status) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (let offset = 0; offset < lineCount; offset++) {
    const product = finished[(input.seed + offset) % finished.length];
    const qty = 60 + ((input.seed + offset * 7) % 8) * 24;
    const shippedRate = status === "shipped" || status === "closed" ? 1 : status === "partially_shipped" ? 0.35 + (input.seed % 4) * 0.13 : 0;
    const shipped = Math.floor(qty * shippedRate);
    const unitPrice = round(product.sale_price * (0.94 + ((input.seed + offset) % 7) * 0.025), 2);
    const amount = round(qty * unitPrice, 2);
    total += amount;
    await insertLine.run(orderId, product.id, qty, shipped, unitPrice, amount, shipped >= qty ? "shipped" : shipped > 0 ? "partially_shipped" : "open");
    if (shipped > 0) {
      await createMovement(database, product.id, "WH-FG", "sales_shipment", -shipped, "sales_order", input.no, addDays(input.orderDate, 4 + offset).toISOString(), "销售发货");
      await createMargin(database, orderId, product.id, shipped, unitPrice, product.standard_cost, input.orderDate.toISOString());
    }
  }
  const paid = status === "closed" ? total : status === "shipped" ? total * 0.72 : status === "partially_shipped" ? total * 0.35 : 0;
  await database.prepare("UPDATE erp_sales_orders SET total_amount = ?, paid_amount = ? WHERE id = ?").run(round(total, 2), round(paid, 2), orderId);
  if (status !== "cancelled") await createArInvoice(database, orderId, input.customerId, input.no, total, paid, input.orderDate, status);
}

async function seedPurchaseOrders(database: Database, now: Date) {
  for (let i = 0; i < 105; i++) {
    const orderDate = addDays(now, -168 + i * 1.6);
    await createPurchaseOrder(database, {
      no: `PO-${formatCompactDate(orderDate)}-${String(i + 1).padStart(4, "0")}`,
      supplierId: (i % suppliers.length) + 1,
      orderDate,
      expectedDate: addDays(orderDate, 5 + (i % 7) * 3),
      seed: i,
      live: false
    });
  }
}

async function createLivePurchaseOrder(database: Database, now: Date) {
  const seq = await scalar(database, "SELECT COUNT(*) FROM erp_purchase_orders") + 1;
  await createPurchaseOrder(database, {
    no: `PO-LIVE-${formatCompactDate(now)}-${String(seq).padStart(4, "0")}`,
    supplierId: (seq % suppliers.length) + 1,
    orderDate: now,
    expectedDate: addDays(now, 6 + (seq % 6) * 3),
    seed: seq,
    live: true
  });
}

async function createPurchaseOrder(database: Database, input: { no: string; supplierId: number; orderDate: Date; expectedDate: Date; seed: number; live: boolean }) {
  const purchasable = (await database.prepare("SELECT id, standard_cost, item_type FROM erp_items WHERE item_type != 'finished' ORDER BY id").all()) as Array<{ id: number; standard_cost: number; item_type: string }>;
  const status = input.live ? "released" : purchaseStatus(input.seed, input.expectedDate);
  const lineCount = 1 + (input.seed % 3);
  let total = 0;
  const orderId = Number(
    (await database
      .prepare("INSERT OR IGNORE INTO erp_purchase_orders(purchase_order_no, supplier_id, order_date, expected_date, status, currency, total_amount, paid_amount, created_at) VALUES (?, ?, ?, ?, ?, 'CNY', 0, 0, ?)")
      .run(input.no, input.supplierId, input.orderDate.toISOString(), input.expectedDate.toISOString(), status, input.orderDate.toISOString())).lastInsertRowid
  );
  if (!orderId) return;

  const insertLine = database.prepare("INSERT INTO erp_purchase_order_lines(purchase_order_id, item_id, qty_ordered, qty_received, unit_price, line_amount, status) VALUES (?, ?, ?, ?, ?, ?, ?)");
  for (let offset = 0; offset < lineCount; offset++) {
    const material = purchasable[(input.seed + offset * 3) % purchasable.length];
    const qty = material.item_type === "raw" ? 300 + ((input.seed + offset) % 8) * 80 : 20 + ((input.seed + offset) % 8) * 12;
    const receivedRate = status === "received" || status === "closed" ? 1 : status === "partially_received" ? 0.45 + (input.seed % 4) * 0.12 : 0;
    const received = Math.floor(qty * receivedRate);
    const unitPrice = round(material.standard_cost * (0.95 + ((input.seed + offset) % 8) * 0.018), 2);
    const amount = round(qty * unitPrice, 2);
    total += amount;
    await insertLine.run(orderId, material.id, qty, received, unitPrice, amount, received >= qty ? "received" : received > 0 ? "partially_received" : "open");
    if (received > 0) await createMovement(database, material.id, material.item_type === "raw" ? "WH-RAW" : "WH-CONS", "purchase_receipt", received, "purchase_order", input.no, input.expectedDate.toISOString(), "采购到货");
  }
  const paid = status === "closed" ? total : status === "received" ? total * 0.65 : status === "partially_received" ? total * 0.25 : 0;
  await database.prepare("UPDATE erp_purchase_orders SET total_amount = ?, paid_amount = ? WHERE id = ?").run(round(total, 2), round(paid, 2), orderId);
  if (status !== "cancelled") await createApInvoice(database, orderId, input.supplierId, input.no, total, paid, input.orderDate, status);
}

async function createArInvoice(database: Database, orderId: number, customerId: number, orderNo: string, amount: number, paid: number, orderDate: Date, orderStatus: string) {
  const due = addDays(orderDate, 30 + (customerId % 3) * 15);
  const status = paid >= amount ? "paid" : Date.now() > due.getTime() && orderStatus !== "confirmed" ? "overdue" : paid > 0 ? "partial" : "open";
  await database
    .prepare("INSERT OR IGNORE INTO erp_ar_invoices(invoice_no, sales_order_id, customer_id, invoice_date, due_date, amount, paid_amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(`AR-${orderNo.replace("SO-", "")}`, orderId, customerId, orderDate.toISOString(), due.toISOString(), round(amount, 2), round(paid, 2), status, orderDate.toISOString());
  if (paid > 0) {
    await database
      .prepare("INSERT OR IGNORE INTO erp_payments(payment_no, payment_type, partner_type, partner_id, invoice_no, amount, paid_at, method, note) VALUES (?, 'receipt', 'customer', ?, ?, ?, ?, 'bank', '客户回款')")
      .run(`RC-${orderNo.replace("SO-", "")}`, customerId, `AR-${orderNo.replace("SO-", "")}`, round(paid, 2), addDays(orderDate, 18).toISOString());
  }
}

async function createApInvoice(database: Database, orderId: number, supplierId: number, orderNo: string, amount: number, paid: number, orderDate: Date, orderStatus: string) {
  const due = addDays(orderDate, 30 + (supplierId % 3) * 15);
  const status = paid >= amount ? "paid" : Date.now() > due.getTime() && orderStatus !== "released" ? "overdue" : paid > 0 ? "partial" : "open";
  await database
    .prepare("INSERT OR IGNORE INTO erp_ap_invoices(invoice_no, purchase_order_id, supplier_id, invoice_date, due_date, amount, paid_amount, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(`AP-${orderNo.replace("PO-", "")}`, orderId, supplierId, orderDate.toISOString(), due.toISOString(), round(amount, 2), round(paid, 2), status, orderDate.toISOString());
  if (paid > 0) {
    await database
      .prepare("INSERT OR IGNORE INTO erp_payments(payment_no, payment_type, partner_type, partner_id, invoice_no, amount, paid_at, method, note) VALUES (?, 'payment', 'supplier', ?, ?, ?, ?, 'bank', '供应商付款')")
      .run(`PY-${orderNo.replace("PO-", "")}`, supplierId, `AP-${orderNo.replace("PO-", "")}`, round(paid, 2), addDays(orderDate, 22).toISOString());
  }
}

async function seedMrp(database: Database, now: Date, live = false) {
  const runNo = `${live ? "MRP-LIVE" : "MRP"}-${formatCompactDate(now)}-${String(await scalar(database, "SELECT COUNT(*) FROM erp_mrp_runs") + 1).padStart(3, "0")}`;
  const runId = Number(
    (await database
      .prepare("INSERT OR IGNORE INTO erp_mrp_runs(run_no, run_at, demand_horizon_days, status, message) VALUES (?, ?, 45, 'completed', '根据未来销售需求、BOM、库存和在途采购生成建议')")
      .run(runNo, now.toISOString())).lastInsertRowid
  );
  if (!runId) return;

  const rows = (await database
    .prepare(
      `
      SELECT i.id, i.item_code, i.item_type, i.safety_stock, i.reorder_point,
        COALESCE(SUM(b.qty_available), 0) AS on_hand,
        COALESCE((SELECT SUM(pol.qty_ordered - pol.qty_received)
          FROM erp_purchase_order_lines pol
          JOIN erp_purchase_orders po ON po.id = pol.purchase_order_id
          WHERE pol.item_id = i.id AND po.status IN ('released', 'partially_received', 'overdue')), 0) AS incoming
      FROM erp_items i
      LEFT JOIN erp_inventory_balances b ON b.item_id = i.id
      GROUP BY i.id
      ORDER BY i.id
    `
    )
    .all()) as Array<{ id: number; item_code: string; item_type: string; safety_stock: number; reorder_point: number; on_hand: number; incoming: number }>;
  const insert = database.prepare("INSERT INTO erp_mrp_suggestions(run_id, item_id, demand_qty, on_hand_qty, incoming_qty, shortage_qty, suggested_order_qty, suggested_due_date, suggestion_type) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)");
  for (const [index, row] of rows.entries()) {
    const demand = row.item_type === "finished" ? 80 + (index % 4) * 35 : row.reorder_point * (0.75 + (index % 5) * 0.18);
    const shortage = Math.max(0, demand + row.safety_stock - row.on_hand - row.incoming);
    const suggested = shortage > 0 ? Math.ceil(shortage / 10) * 10 : 0;
    const type = suggested <= 0 ? "none" : row.item_type === "finished" || row.item_type === "semi" ? "produce" : "purchase";
    await insert.run(runId, row.id, round(demand, 1), round(row.on_hand, 1), round(row.incoming, 1), round(shortage, 1), suggested, addDays(now, 7 + (index % 6) * 3).toISOString(), type);
  }
}

async function advanceInvoices(database: Database, now: Date) {
  const nowIso = now.toISOString();
  await database.prepare("UPDATE erp_ar_invoices SET status = 'overdue' WHERE status IN ('open', 'partial') AND due_date < ? AND paid_amount < amount").run(nowIso);
  await database.prepare("UPDATE erp_ap_invoices SET status = 'overdue' WHERE status IN ('open', 'partial') AND due_date < ? AND paid_amount < amount").run(nowIso);
}

async function refreshInventoryReservations(database: Database, nowIso: string) {
  const balances = (await database.prepare("SELECT id, item_id, qty_on_hand FROM erp_inventory_balances").all()) as Array<{ id: number; item_id: number; qty_on_hand: number }>;
  const update = database.prepare("UPDATE erp_inventory_balances SET qty_reserved = ?, qty_available = ?, updated_at = ? WHERE id = ?");
  for (const balance of balances) {
    const reserved = ((await database
      .prepare(
        "SELECT COALESCE(SUM(qty_ordered - qty_shipped), 0) AS qty FROM erp_sales_order_lines WHERE item_id = ? AND status IN ('open', 'partially_shipped')"
      )
      .get(balance.item_id)) as { qty: number }).qty;
    await update.run(round(reserved, 1), round(balance.qty_on_hand - reserved, 1), nowIso, balance.id);
  }
}

async function overview(database: Database) {
  const sales = await scalarSum(database, "SELECT COALESCE(SUM(total_amount), 0) FROM erp_sales_orders WHERE order_date > datetime('now', 'start of month')");
  const purchase = await scalarSum(database, "SELECT COALESCE(SUM(total_amount), 0) FROM erp_purchase_orders WHERE order_date > datetime('now', 'start of month')");
  const activeSales = await scalar(database, "SELECT COUNT(*) FROM erp_sales_orders WHERE status IN ('confirmed', 'partially_shipped', 'overdue')");
  const activePurchase = await scalar(database, "SELECT COUNT(*) FROM erp_purchase_orders WHERE status IN ('released', 'partially_received', 'overdue')");
  const low = await stockCount(database, "low");
  const shortage = await stockCount(database, "shortage");
  const excess = await stockCount(database, "excess");
  const itemCount = await scalar(database, "SELECT COUNT(*) FROM erp_items");
  const ar = await scalarSum(database, "SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ar_invoices WHERE status IN ('open', 'partial', 'overdue')");
  const overdueAr = await scalarSum(database, "SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ar_invoices WHERE status = 'overdue'");
  const ap = await scalarSum(database, "SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ap_invoices WHERE status IN ('open', 'partial', 'overdue')");
  const overdueAp = await scalarSum(database, "SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ap_invoices WHERE status = 'overdue'");
  const margin = (await database.prepare("SELECT SUM(gross_margin) AS margin, SUM(revenue) AS revenue FROM erp_margin_snapshots").get()) as { margin: number; revenue: number };
  return {
    monthSalesAmount: round(sales, 0),
    monthPurchaseAmount: round(purchase, 0),
    activeSalesOrders: activeSales,
    activePurchaseOrders: activePurchase,
    inventoryHealth: Math.max(0, Math.round(100 - (low / itemCount) * 35 - (shortage / itemCount) * 60 - (excess / itemCount) * 14)),
    lowStockItems: low,
    shortageItems: shortage,
    arBalance: round(ar, 0),
    overdueArAmount: round(overdueAr, 0),
    apBalance: round(ap, 0),
    overdueApAmount: round(overdueAp, 0),
    grossMarginRate: margin.revenue ? round((margin.margin / margin.revenue) * 100, 1) : 0
  };
}

async function customersSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT c.*,
      COALESCE(SUM(so.total_amount), 0) AS sales_amount,
      COALESCE((SELECT SUM(amount - paid_amount) FROM erp_ar_invoices ar WHERE ar.customer_id = c.id AND ar.status IN ('open', 'partial', 'overdue')), 0) AS ar_balance,
      COALESCE((SELECT SUM(amount - paid_amount) FROM erp_ar_invoices ar WHERE ar.customer_id = c.id AND ar.status = 'overdue'), 0) AS overdue_amount
    FROM erp_customers c
    LEFT JOIN erp_sales_orders so ON so.customer_id = c.id
    GROUP BY c.id
    ORDER BY overdue_amount DESC, sales_amount DESC
    LIMIT 40
  `).all()) as ErpCustomer[];
}

async function suppliersSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT s.*,
      COALESCE(SUM(po.total_amount), 0) AS purchase_amount,
      COALESCE((SELECT SUM(amount - paid_amount) FROM erp_ap_invoices ap WHERE ap.supplier_id = s.id AND ap.status IN ('open', 'partial', 'overdue')), 0) AS ap_balance,
      COALESCE((SELECT COUNT(*) FROM erp_purchase_orders po2 WHERE po2.supplier_id = s.id AND po2.status = 'overdue'), 0) AS overdue_orders
    FROM erp_suppliers s
    LEFT JOIN erp_purchase_orders po ON po.supplier_id = s.id
    GROUP BY s.id
    ORDER BY overdue_orders DESC, purchase_amount DESC
    LIMIT 40
  `).all()) as ErpSupplier[];
}

async function itemsSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT i.*,
      COALESCE(SUM(b.qty_on_hand), 0) AS qty_on_hand,
      COALESCE(SUM(b.qty_available), 0) AS qty_available,
      CASE
        WHEN COALESCE(SUM(b.qty_available), 0) < 0 THEN 'shortage'
        WHEN COALESCE(SUM(b.qty_available), 0) < i.safety_stock THEN 'low'
        WHEN COALESCE(SUM(b.qty_on_hand), 0) > i.safety_stock * 6 THEN 'excess'
        ELSE 'normal'
      END AS stock_status
    FROM erp_items i
    LEFT JOIN erp_inventory_balances b ON b.item_id = i.id
    GROUP BY i.id
    ORDER BY CASE stock_status WHEN 'shortage' THEN 1 WHEN 'low' THEN 2 WHEN 'excess' THEN 3 ELSE 4 END, i.item_code
  `).all()) as ErpItem[];
}

async function bomSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT bl.id, b.bom_code, parent.name AS parent_item, component.name AS component_item,
      component.item_code AS component_code, bl.qty_per, bl.scrap_rate
    FROM erp_bom_lines bl
    JOIN erp_boms b ON b.id = bl.bom_id
    JOIN erp_items parent ON parent.id = b.parent_item_id
    JOIN erp_items component ON component.id = bl.component_item_id
    ORDER BY b.bom_code, bl.id
  `).all()) as ErpBomLine[];
}

async function salesOrdersSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT so.*, c.name AS customer_name, COUNT(sol.id) AS line_count,
      SUM(sol.qty_ordered) AS ordered_qty, SUM(sol.qty_shipped) AS shipped_qty,
      ROUND(SUM(sol.qty_shipped) * 100.0 / NULLIF(SUM(sol.qty_ordered), 0), 1) AS fulfillment_rate
    FROM erp_sales_orders so
    JOIN erp_customers c ON c.id = so.customer_id
    JOIN erp_sales_order_lines sol ON sol.sales_order_id = so.id
    GROUP BY so.id
    ORDER BY CASE so.status WHEN 'overdue' THEN 1 WHEN 'confirmed' THEN 2 WHEN 'partially_shipped' THEN 3 ELSE 4 END, so.order_date DESC
    LIMIT 80
  `).all()) as ErpSalesOrder[];
}

async function purchaseOrdersSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT po.*, s.name AS supplier_name, COUNT(pol.id) AS line_count,
      SUM(pol.qty_ordered) AS ordered_qty, SUM(pol.qty_received) AS received_qty,
      ROUND(SUM(pol.qty_received) * 100.0 / NULLIF(SUM(pol.qty_ordered), 0), 1) AS receipt_rate
    FROM erp_purchase_orders po
    JOIN erp_suppliers s ON s.id = po.supplier_id
    JOIN erp_purchase_order_lines pol ON pol.purchase_order_id = po.id
    GROUP BY po.id
    ORDER BY CASE po.status WHEN 'overdue' THEN 1 WHEN 'released' THEN 2 WHEN 'partially_received' THEN 3 ELSE 4 END, po.order_date DESC
    LIMIT 80
  `).all()) as ErpPurchaseOrder[];
}

async function inventorySnapshot(database: Database) {
  return (await database.prepare(`
    SELECT b.*, i.item_code, i.name AS item_name, i.item_type, i.safety_stock, i.reorder_point, w.name AS warehouse_name,
      CASE
        WHEN b.qty_available < 0 THEN 'shortage'
        WHEN b.qty_available < i.safety_stock THEN 'low'
        WHEN b.qty_on_hand > i.safety_stock * 6 THEN 'excess'
        ELSE 'normal'
      END AS stock_status
    FROM erp_inventory_balances b
    JOIN erp_items i ON i.id = b.item_id
    JOIN erp_warehouses w ON w.id = b.warehouse_id
    ORDER BY CASE stock_status WHEN 'shortage' THEN 1 WHEN 'low' THEN 2 WHEN 'excess' THEN 3 ELSE 4 END, i.item_code
    LIMIT 100
  `).all()) as ErpInventoryBalance[];
}

async function movementSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT m.*, i.name AS item_name, w.name AS warehouse_name
    FROM erp_inventory_movements m
    JOIN erp_items i ON i.id = m.item_id
    JOIN erp_warehouses w ON w.id = m.warehouse_id
    ORDER BY m.moved_at DESC
    LIMIT 80
  `).all()) as ErpInventoryMovement[];
}

async function mrpSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT ms.*, r.run_no, i.item_code, i.name AS item_name, i.item_type
    FROM erp_mrp_suggestions ms
    JOIN erp_mrp_runs r ON r.id = ms.run_id
    JOIN erp_items i ON i.id = ms.item_id
    WHERE r.id = (SELECT MAX(id) FROM erp_mrp_runs)
    ORDER BY ms.shortage_qty DESC, ms.suggested_order_qty DESC
  `).all()) as ErpMrpSuggestion[];
}

async function arSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT ar.*, so.sales_order_no, c.name AS customer_name, ar.amount - ar.paid_amount AS balance
    FROM erp_ar_invoices ar
    JOIN erp_sales_orders so ON so.id = ar.sales_order_id
    JOIN erp_customers c ON c.id = ar.customer_id
    ORDER BY CASE ar.status WHEN 'overdue' THEN 1 WHEN 'open' THEN 2 WHEN 'partial' THEN 3 ELSE 4 END, ar.due_date
    LIMIT 80
  `).all()) as ErpArInvoice[];
}

async function apSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT ap.*, po.purchase_order_no, s.name AS supplier_name, ap.amount - ap.paid_amount AS balance
    FROM erp_ap_invoices ap
    JOIN erp_purchase_orders po ON po.id = ap.purchase_order_id
    JOIN erp_suppliers s ON s.id = ap.supplier_id
    ORDER BY CASE ap.status WHEN 'overdue' THEN 1 WHEN 'open' THEN 2 WHEN 'partial' THEN 3 ELSE 4 END, ap.due_date
    LIMIT 80
  `).all()) as ErpApInvoice[];
}

async function marginSnapshot(database: Database) {
  return (await database.prepare(`
    SELECT ms.*, so.sales_order_no, i.name AS item_name
    FROM erp_margin_snapshots ms
    JOIN erp_sales_orders so ON so.id = ms.sales_order_id
    JOIN erp_items i ON i.id = ms.item_id
    ORDER BY ms.gross_margin_rate ASC, ms.snapshot_at DESC
    LIMIT 80
  `).all()) as ErpMarginSnapshot[];
}

async function salesTrend(database: Database) {
  return (await database.prepare(`
    SELECT strftime('%m-%d', order_date) AS day, ROUND(SUM(total_amount), 0) AS amount
    FROM erp_sales_orders
    WHERE order_date > datetime('now', '-29 days')
    GROUP BY day
    ORDER BY MIN(order_date)
  `).all()) as Array<{ day: string; amount: number }>;
}

async function purchaseTrend(database: Database) {
  return (await database.prepare(`
    SELECT strftime('%m-%d', order_date) AS day, ROUND(SUM(total_amount), 0) AS amount
    FROM erp_purchase_orders
    WHERE order_date > datetime('now', '-29 days')
    GROUP BY day
    ORDER BY MIN(order_date)
  `).all()) as Array<{ day: string; amount: number }>;
}

async function cashTrend(database: Database) {
  return (await database.prepare(`
    SELECT day, SUM(receipts) AS receipts, SUM(payments) AS payments
    FROM (
      SELECT strftime('%m-%d', paid_at) AS day,
        CASE WHEN payment_type = 'receipt' THEN amount ELSE 0 END AS receipts,
        CASE WHEN payment_type = 'payment' THEN amount ELSE 0 END AS payments,
        paid_at
      FROM erp_payments
      WHERE paid_at > datetime('now', '-29 days')
    )
    GROUP BY day
    ORDER BY MIN(paid_at)
  `).all()) as Array<{ day: string; receipts: number; payments: number }>;
}

async function marginByProduct(database: Database) {
  return (await database.prepare(`
    SELECT i.name AS product, ROUND(SUM(ms.gross_margin) * 100.0 / NULLIF(SUM(ms.revenue), 0), 1) AS margin_rate,
      ROUND(SUM(ms.revenue), 0) AS revenue
    FROM erp_margin_snapshots ms
    JOIN erp_items i ON i.id = ms.item_id
    GROUP BY i.id
    ORDER BY margin_rate ASC
  `).all()) as Array<{ product: string; margin_rate: number; revenue: number }>;
}

async function inventoryRisk(database: Database) {
  return (await database.prepare(`
    SELECT stock_status AS status, COUNT(*) AS count
    FROM (
      SELECT CASE
        WHEN b.qty_available < 0 THEN 'shortage'
        WHEN b.qty_available < i.safety_stock THEN 'low'
        WHEN b.qty_on_hand > i.safety_stock * 6 THEN 'excess'
        ELSE 'normal'
      END AS stock_status
      FROM erp_inventory_balances b
      JOIN erp_items i ON i.id = b.item_id
    )
    GROUP BY stock_status
  `).all()) as Array<{ status: string; count: number }>;
}

async function createMovement(database: Database, itemId: number, warehouseCode: string, type: string, qty: number, refType: string, refNo: string, movedAt: string, note: string) {
  const warehouseId = ((await database.prepare("SELECT id FROM erp_warehouses WHERE warehouse_code = ?").get(warehouseCode)) as { id: number } | undefined)?.id;
  if (!warehouseId) return;
  const movementNo = `MV-${formatCompactDate(new Date(movedAt))}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  await database
    .prepare("INSERT OR IGNORE INTO erp_inventory_movements(movement_no, item_id, warehouse_id, movement_type, qty, reference_type, reference_no, moved_at, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(movementNo, itemId, warehouseId, type, qty, refType, refNo, movedAt, note);
  const existing = (await database.prepare("SELECT id, qty_on_hand, qty_reserved FROM erp_inventory_balances WHERE item_id = ? AND warehouse_id = ?").get(itemId, warehouseId)) as
    | { id: number; qty_on_hand: number; qty_reserved: number }
    | undefined;
  if (existing) {
    const onHand = round(existing.qty_on_hand + qty, 1);
    await database.prepare("UPDATE erp_inventory_balances SET qty_on_hand = ?, qty_available = ?, updated_at = ? WHERE id = ?").run(onHand, round(onHand - existing.qty_reserved, 1), movedAt, existing.id);
  } else {
    await database.prepare("INSERT INTO erp_inventory_balances(item_id, warehouse_id, qty_on_hand, qty_reserved, qty_available, updated_at) VALUES (?, ?, ?, 0, ?, ?)").run(itemId, warehouseId, qty, qty, movedAt);
  }
}

async function createMargin(database: Database, orderId: number, itemId: number, shippedQty: number, unitPrice: number, standardCost: number, date: string) {
  const revenue = round(shippedQty * unitPrice, 2);
  const cost = round(shippedQty * standardCost, 2);
  const margin = round(revenue - cost, 2);
  await database
    .prepare("INSERT INTO erp_margin_snapshots(sales_order_id, item_id, revenue, standard_cost, gross_margin, gross_margin_rate, snapshot_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(orderId, itemId, revenue, cost, margin, revenue ? round((margin / revenue) * 100, 1) : 0, date);
}

async function itemIdMap(database: Database) {
  return new Map(((await database.prepare("SELECT id, item_code FROM erp_items").all()) as Array<{ id: number; item_code: string }>).map((row) => [row.item_code, row.id]));
}

async function warehouseIdMap(database: Database) {
  return new Map(((await database.prepare("SELECT id, warehouse_code FROM erp_warehouses").all()) as Array<{ id: number; warehouse_code: string }>).map((row) => [row.warehouse_code, row.id]));
}

function item(code: string, name: string, type: ItemSeed["type"], spec: string, unit: string, cost: number, price: number, safety: number, reorder: number): ItemSeed {
  return { code, name, type, spec, unit, cost, price, safety, reorder };
}

function salesStatus(seed: number, requiredDate: Date) {
  if (seed % 19 === 0) return "cancelled";
  if (Date.now() > requiredDate.getTime() && seed % 7 === 0) return "overdue";
  if (seed % 5 === 0) return "confirmed";
  if (seed % 4 === 0) return "partially_shipped";
  if (seed % 3 === 0) return "closed";
  return "shipped";
}

function purchaseStatus(seed: number, expectedDate: Date) {
  if (seed % 23 === 0) return "cancelled";
  if (Date.now() > expectedDate.getTime() && seed % 8 === 0) return "overdue";
  if (seed % 5 === 0) return "released";
  if (seed % 4 === 0) return "partially_received";
  if (seed % 3 === 0) return "closed";
  return "received";
}

async function stockCount(database: Database, status: string) {
  return (
    (await database
      .prepare(
        `
        SELECT COUNT(*) AS count FROM (
          SELECT CASE
            WHEN COALESCE(SUM(b.qty_available), 0) < 0 THEN 'shortage'
            WHEN COALESCE(SUM(b.qty_available), 0) < i.safety_stock THEN 'low'
            WHEN COALESCE(SUM(b.qty_on_hand), 0) > i.safety_stock * 6 THEN 'excess'
            ELSE 'normal'
          END AS stock_status
          FROM erp_items i
          LEFT JOIN erp_inventory_balances b ON b.item_id = i.id
          GROUP BY i.id
        ) WHERE stock_status = ?
      `
      )
      .get(status)) as { count: number }
  ).count;
}

async function scalar(database: Database, sql: string) {
  const row = (await database.prepare(sql).get()) as { "COUNT(*)": number } | undefined;
  return Number(row?.["COUNT(*)"] ?? 0);
}

async function scalarSum(database: Database, sql: string) {
  const row = (await database.prepare(sql).get()) as Record<string, number> | undefined;
  return Number(Object.values(row ?? { value: 0 })[0] ?? 0);
}

function addDays(date: Date, days: number) {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

function formatCompactDate(date: Date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}
