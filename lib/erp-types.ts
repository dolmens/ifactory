export type ErpOrderStatus =
  | "draft"
  | "confirmed"
  | "partially_shipped"
  | "shipped"
  | "released"
  | "partially_received"
  | "received"
  | "closed"
  | "overdue"
  | "cancelled";

export type ErpInvoiceStatus = "open" | "partial" | "paid" | "overdue";

export type ErpCustomer = {
  id: number;
  customer_code: string;
  name: string;
  industry: string;
  region: string;
  credit_level: "A" | "B" | "C";
  payment_terms: string;
  contact_name: string;
  status: string;
  sales_amount: number;
  ar_balance: number;
  overdue_amount: number;
};

export type ErpSupplier = {
  id: number;
  supplier_code: string;
  name: string;
  category: string;
  region: string;
  rating: "A" | "B" | "C";
  lead_time_days: number;
  payment_terms: string;
  status: string;
  purchase_amount: number;
  ap_balance: number;
  overdue_orders: number;
};

export type ErpItem = {
  id: number;
  item_code: string;
  name: string;
  item_type: "raw" | "semi" | "finished" | "tooling" | "consumable";
  specification: string;
  unit: string;
  standard_cost: number;
  sale_price: number;
  safety_stock: number;
  reorder_point: number;
  status: string;
  qty_on_hand: number;
  qty_available: number;
  stock_status: "normal" | "low" | "shortage" | "excess";
};

export type ErpBomLine = {
  id: number;
  bom_code: string;
  parent_item: string;
  component_item: string;
  component_code: string;
  qty_per: number;
  scrap_rate: number;
};

export type ErpSalesOrder = {
  id: number;
  sales_order_no: string;
  customer_name: string;
  order_date: string;
  required_date: string;
  status: ErpOrderStatus;
  currency: string;
  total_amount: number;
  paid_amount: number;
  line_count: number;
  ordered_qty: number;
  shipped_qty: number;
  fulfillment_rate: number;
};

export type ErpPurchaseOrder = {
  id: number;
  purchase_order_no: string;
  supplier_name: string;
  order_date: string;
  expected_date: string;
  status: ErpOrderStatus;
  currency: string;
  total_amount: number;
  paid_amount: number;
  line_count: number;
  ordered_qty: number;
  received_qty: number;
  receipt_rate: number;
};

export type ErpInventoryBalance = {
  id: number;
  item_code: string;
  item_name: string;
  item_type: string;
  warehouse_name: string;
  qty_on_hand: number;
  qty_reserved: number;
  qty_available: number;
  safety_stock: number;
  reorder_point: number;
  stock_status: "normal" | "low" | "shortage" | "excess";
  updated_at: string;
};

export type ErpInventoryMovement = {
  id: number;
  movement_no: string;
  item_name: string;
  warehouse_name: string;
  movement_type: string;
  qty: number;
  reference_type: string;
  reference_no: string;
  moved_at: string;
  note: string | null;
};

export type ErpMrpSuggestion = {
  id: number;
  run_no: string;
  item_code: string;
  item_name: string;
  item_type: string;
  demand_qty: number;
  on_hand_qty: number;
  incoming_qty: number;
  shortage_qty: number;
  suggested_order_qty: number;
  suggested_due_date: string;
  suggestion_type: "purchase" | "produce" | "none";
};

export type ErpArInvoice = {
  id: number;
  invoice_no: string;
  sales_order_no: string;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  amount: number;
  paid_amount: number;
  balance: number;
  status: ErpInvoiceStatus;
};

export type ErpApInvoice = {
  id: number;
  invoice_no: string;
  purchase_order_no: string;
  supplier_name: string;
  invoice_date: string;
  due_date: string;
  amount: number;
  paid_amount: number;
  balance: number;
  status: ErpInvoiceStatus;
};

export type ErpMarginSnapshot = {
  id: number;
  sales_order_no: string;
  item_name: string;
  revenue: number;
  standard_cost: number;
  gross_margin: number;
  gross_margin_rate: number;
  snapshot_at: string;
};

export type ErpAiDecisionStatus = "pending" | "executed" | "rejected" | "skipped" | "failed";

export type ErpAiDecisionLine = {
  item_id: number;
  item_code: string;
  item_name: string;
  qty: number;
  unit: string;
  unit_price: number;
  amount: number;
  shortage_qty: number;
  reason: string;
};

export type ErpAiDecision = {
  id: number;
  decision_no: string;
  decision_type: "purchase_replenishment";
  status: ErpAiDecisionStatus;
  title: string;
  summary: string;
  reason: string;
  risk: string;
  confidence: number;
  supplier_id: number | null;
  supplier_name: string | null;
  estimated_amount: number;
  evidence_json: string;
  proposal_json: string;
  result_json: string | null;
  fingerprint: string;
  created_at: string;
  decided_at: string | null;
  lines: ErpAiDecisionLine[];
};

export type ErpAiAgentStatus = "running" | "paused" | "error";

export type ErpAiAgent = {
  id: number;
  agent_no: string;
  name: string;
  module: "ERP";
  agent_type: "workflow";
  action_type: "create_purchase_order_draft_proposal" | "generate_report";
  status: ErpAiAgentStatus;
  trigger_type: string;
  scope_json: string;
  strategy_json: string;
  steps_json: string;
  created_from: string;
  last_run_at: string | null;
  last_result: string | null;
  created_at: string;
  updated_at: string;
};

export type ErpSnapshot = {
  timestamp: string;
  overview: {
    monthSalesAmount: number;
    monthPurchaseAmount: number;
    activeSalesOrders: number;
    activePurchaseOrders: number;
    inventoryHealth: number;
    lowStockItems: number;
    shortageItems: number;
    arBalance: number;
    overdueArAmount: number;
    apBalance: number;
    overdueApAmount: number;
    grossMarginRate: number;
  };
  customers: ErpCustomer[];
  suppliers: ErpSupplier[];
  items: ErpItem[];
  bomLines: ErpBomLine[];
  salesOrders: ErpSalesOrder[];
  purchaseOrders: ErpPurchaseOrder[];
  inventory: ErpInventoryBalance[];
  movements: ErpInventoryMovement[];
  mrp: ErpMrpSuggestion[];
  arInvoices: ErpArInvoice[];
  apInvoices: ErpApInvoice[];
  margins: ErpMarginSnapshot[];
  aiAgents: ErpAiAgent[];
  aiDecisions: ErpAiDecision[];
  charts: {
    salesTrend: Array<{ day: string; amount: number }>;
    purchaseTrend: Array<{ day: string; amount: number }>;
    cashTrend: Array<{ day: string; receipts: number; payments: number }>;
    marginByProduct: Array<{ product: string; margin_rate: number; revenue: number }>;
    inventoryRisk: Array<{ status: string; count: number }>;
  };
};
