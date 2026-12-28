import type { Database } from "./database";
import { chatCompletionJson, hasModelService } from "./model-client";
import type { ErpAiAgent, ErpAiDecision, ErpAiDecisionLine } from "./erp-types";

type SupplierContext = {
  id: number;
  supplier_code: string;
  name: string;
  category: string;
  region: string;
  rating: "A" | "B" | "C";
  lead_time_days: number;
  payment_terms: string;
  purchase_amount: number;
  ap_balance: number;
  overdue_orders: number;
};

type CandidateContext = {
  item_id: number;
  item_code: string;
  item_name: string;
  item_type: string;
  unit: string;
  standard_cost: number;
  safety_stock: number;
  reorder_point: number;
  demand_qty: number;
  on_hand_qty: number;
  incoming_qty: number;
  shortage_qty: number;
  suggested_order_qty: number;
  suggested_due_date: string;
  compatible_category: string;
  supplier_candidates: SupplierContext[];
  open_purchase_orders: Array<{ purchase_order_no: string; supplier_name: string; expected_date: string; status: string; open_qty: number }>;
  sales_drivers: Array<{ sales_order_no: string; customer_name: string; required_date: string; product_name: string; open_qty: number }>;
};

type PurchaseDecisionProposal = {
  action: "create_purchase_draft" | "skip";
  confidence: number;
  title: string;
  summary: string;
  reason: string;
  risk: string;
  supplier_id: number;
  expected_date: string;
  lines: Array<{ item_id: number; qty: number; unit_price?: number; reason?: string }>;
};

type PurchaseAgentPolicy = {
  agentId?: number;
  agentName?: string;
  itemType?: string;
  supplierRating?: "A" | "B" | "C";
  shortageWithinDays?: number;
  maxOrderAmount?: number;
  force?: boolean;
};

type WorkflowAgentDefinition =
  | { ok: false; message: string }
  | {
      ok: true;
      name: string;
      trigger_type: string;
      action_type: "create_purchase_order_draft_proposal" | "generate_report";
      scope: Record<string, unknown>;
      strategy: Record<string, unknown>;
      steps: Array<Record<string, string>>;
    };

const POLICY_STATE_KEY = "ai_purchase_decision_fingerprint";

export async function initializeErpAiSchema(database: Database) {
  await database.exec(`
    CREATE TABLE IF NOT EXISTS erp_ai_decisions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      decision_no TEXT NOT NULL UNIQUE,
      decision_type TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      reason TEXT NOT NULL,
      risk TEXT NOT NULL,
      confidence REAL NOT NULL,
      supplier_id INTEGER,
      supplier_name TEXT,
      estimated_amount REAL NOT NULL,
      evidence_json TEXT NOT NULL,
      proposal_json TEXT NOT NULL,
      result_json TEXT,
      fingerprint TEXT NOT NULL,
      created_at TEXT NOT NULL,
      decided_at TEXT,
      FOREIGN KEY (supplier_id) REFERENCES erp_suppliers(id)
    );

    CREATE INDEX IF NOT EXISTS idx_erp_ai_decisions_status ON erp_ai_decisions(status, created_at);
    CREATE INDEX IF NOT EXISTS idx_erp_ai_decisions_fingerprint ON erp_ai_decisions(fingerprint);

    CREATE TABLE IF NOT EXISTS erp_ai_agents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_no TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      module TEXT NOT NULL,
      agent_type TEXT NOT NULL,
      action_type TEXT NOT NULL DEFAULT 'create_purchase_order_draft_proposal',
      status TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      scope_json TEXT NOT NULL,
      strategy_json TEXT NOT NULL,
      steps_json TEXT NOT NULL,
      created_from TEXT NOT NULL,
      last_run_at TEXT,
      last_result TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_erp_ai_agents_status ON erp_ai_agents(status, action_type);

    CREATE TABLE IF NOT EXISTS erp_ai_agent_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      agent_id INTEGER NOT NULL,
      action_type TEXT NOT NULL,
      status TEXT NOT NULL,
      title TEXT NOT NULL,
      output_json TEXT NOT NULL,
      output_markdown TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (agent_id) REFERENCES erp_ai_agents(id)
    );

    CREATE INDEX IF NOT EXISTS idx_erp_ai_agent_runs_agent_time ON erp_ai_agent_runs(agent_id, created_at);
  `);
  await addColumnIfMissing(database, "erp_ai_agents", "action_type", "TEXT NOT NULL DEFAULT 'create_purchase_order_draft_proposal'");
}

export async function evaluatePurchaseAiDecision(database: Database, options: PurchaseAgentPolicy = {}) {
  const context = await buildPurchaseDecisionContext(database, options);
  if (!context.candidates.length) {
    return;
  }

  const fingerprint = context.fingerprint;
  if (await shouldSkipFingerprint(database, fingerprint, options.force ?? false)) {
    return;
  }

  await markFingerprintAttempt(database, fingerprint);
  let proposal: PurchaseDecisionProposal;
  try {
    proposal = hasModelService("decision")
      ? await askModelForPurchaseDecision(context)
      : buildLocalFallbackProposal(context);
  } catch (error) {
    await saveFailedDecision(database, context, error);
    return;
  }

  const validated = await validateProposal(context, proposal);
  if (!validated) {
    await saveSkippedDecision(database, context, proposal);
    return;
  }

  await savePendingDecision(database, context, validated);
}

export async function getErpAiAgents(database: Database): Promise<ErpAiAgent[]> {
  return (await database.prepare(`
    SELECT *
    FROM erp_ai_agents
    ORDER BY CASE status WHEN 'running' THEN 1 WHEN 'error' THEN 2 ELSE 3 END, id
  `).all()) as ErpAiAgent[];
}

export async function createErpAiAgentFromText(database: Database, sourceText: string) {
  const definition = await parseWorkflowAgentDefinition(sourceText);
  if (!definition.ok) {
    return definition;
  }

  const now = new Date().toISOString();
  const existing = (await database.prepare("SELECT id FROM erp_ai_agents WHERE action_type = ? AND created_from = ?").get(definition.action_type, sourceText)) as { id: number } | undefined;
  if (existing) {
    return { ok: true, id: existing.id, message: "智能体已在列表中" };
  }

  const id = Number(
    (await database.prepare(`
      INSERT INTO erp_ai_agents(agent_no, name, module, agent_type, action_type, status, trigger_type, scope_json, strategy_json, steps_json, created_from, last_run_at, last_result, created_at, updated_at)
      VALUES (?, ?, 'ERP', 'workflow', ?, 'running', ?, ?, ?, ?, ?, NULL, '已创建，等待触发或手动运行', ?, ?)
    `).run(
      await nextAgentNo(database),
      definition.name,
      definition.action_type,
      definition.trigger_type,
      JSON.stringify(definition.scope),
      JSON.stringify(definition.strategy),
      JSON.stringify(definition.steps),
      sourceText,
      now,
      now
    )).lastInsertRowid
  );

  return { ok: true, id, message: "智能体已加入列表" };
}

export async function runEnabledErpAiAgents(database: Database) {
  const agents = (await getErpAiAgents(database)).filter((agent) => agent.status === "running");
  for (const agent of agents) {
    if (await shouldRunAgent(agent, false)) {
      await runErpAiAgent(database, agent.id, { force: false });
    }
  }
}

export async function runErpAiAgent(database: Database, id: number, options: { force?: boolean } = {}) {
  const agent = (await database.prepare("SELECT * FROM erp_ai_agents WHERE id = ?").get(id)) as ErpAiAgent | undefined;
  if (!agent) return { ok: false, message: "智能体不存在" };
  if (agent.status !== "running" && !options.force) return { ok: false, message: "智能体未启动" };
  const actionType = agent.action_type ?? inferActionType(agent);

  if (actionType === "generate_report") {
    const result = await runReportAgent(database, agent);
    await database.prepare("UPDATE erp_ai_agents SET last_run_at = ?, last_result = ?, updated_at = ? WHERE id = ?").run(new Date().toISOString(), result.message, new Date().toISOString(), id);
    return result;
  }

  const strategy = safeJson(agent.strategy_json) as { shortage_within_days?: number; max_order_amount?: number; supplier_rating?: "A" | "B" | "C" };
  const scope = safeJson(agent.scope_json) as { item_type?: string };
  const before = await count(database, "erp_ai_decisions");
  await evaluatePurchaseAiDecision(database, {
    agentId: agent.id,
    agentName: agent.name,
    itemType: scope.item_type ?? "raw",
    supplierRating: strategy.supplier_rating ?? "A",
    shortageWithinDays: strategy.shortage_within_days ?? 7,
    maxOrderAmount: strategy.max_order_amount ?? 200_000,
    force: options.force
  });
  const after = await count(database, "erp_ai_decisions");
  const result = after > before ? "已生成新的辅助决策建议" : "本次运行未生成新建议";
  await database.prepare("UPDATE erp_ai_agents SET last_run_at = ?, last_result = ?, updated_at = ? WHERE id = ?").run(new Date().toISOString(), result, new Date().toISOString(), id);
  return { ok: true, message: result };
}

export async function setErpAiAgentStatus(database: Database, id: number, status: "running" | "paused") {
  const existing = await database.prepare("SELECT id FROM erp_ai_agents WHERE id = ?").get(id);
  if (!existing) return { ok: false, message: "智能体不存在" };
  await database.prepare("UPDATE erp_ai_agents SET status = ?, updated_at = ? WHERE id = ?").run(status, new Date().toISOString(), id);
  return { ok: true };
}

export async function getErpAiDecisions(database: Database): Promise<ErpAiDecision[]> {
  const rows = (await database.prepare(`
    SELECT *
    FROM erp_ai_decisions
    ORDER BY CASE status WHEN 'pending' THEN 1 WHEN 'failed' THEN 2 WHEN 'skipped' THEN 3 WHEN 'executed' THEN 4 ELSE 5 END,
      created_at DESC
    LIMIT 20
  `).all()) as Array<Omit<ErpAiDecision, "lines">>;
  return rows.map((row) => ({ ...row, lines: proposalLines(row.proposal_json) }));
}

export async function approveErpAiDecision(database: Database, id: number) {
  const decision = (await database.prepare("SELECT * FROM erp_ai_decisions WHERE id = ?").get(id)) as Omit<ErpAiDecision, "lines"> | undefined;
  if (!decision) {
    return { ok: false, message: "决策不存在" };
  }
  if (decision.status !== "pending") {
    return { ok: false, message: "该决策已处理" };
  }

  const proposal = parseProposalJson(decision.proposal_json);
  const supplier = await supplierById(database, proposal.supplier_id);
  if (!supplier || !proposal.lines.length) {
    return { ok: false, message: "决策草案数据无效" };
  }

  const now = new Date().toISOString();
  const poNo = await nextPurchaseOrderNo(database);
  let orderId = 0;
  let total = 0;
  await database.transaction(async (tx) => {
    orderId = Number(
      (await tx
        .prepare("INSERT INTO erp_purchase_orders(purchase_order_no, supplier_id, order_date, expected_date, status, currency, total_amount, paid_amount, created_at) VALUES (?, ?, ?, ?, 'draft', 'CNY', 0, 0, ?)")
        .run(poNo, supplier.id, now, proposal.expected_date, now)).lastInsertRowid
    );

    const insertLine = tx.prepare("INSERT INTO erp_purchase_order_lines(purchase_order_id, item_id, qty_ordered, qty_received, unit_price, line_amount, status) VALUES (?, ?, ?, 0, ?, ?, 'open')");
    for (const line of proposal.lines) {
      const amount = round(line.qty * line.unit_price, 2);
      total += amount;
      await insertLine.run(orderId, line.item_id, line.qty, line.unit_price, amount);
    }
    await tx.prepare("UPDATE erp_purchase_orders SET total_amount = ? WHERE id = ?").run(round(total, 2), orderId);
    await tx
      .prepare("UPDATE erp_ai_decisions SET status = 'executed', result_json = ?, decided_at = ? WHERE id = ?")
      .run(JSON.stringify({ purchase_order_id: orderId, purchase_order_no: poNo, total_amount: round(total, 2) }), now, id);
  });

  return { ok: true, purchaseOrderNo: poNo };
}

export async function rejectErpAiDecision(database: Database, id: number) {
  const decision = (await database.prepare("SELECT status FROM erp_ai_decisions WHERE id = ?").get(id)) as { status: string } | undefined;
  if (!decision) {
    return { ok: false, message: "决策不存在" };
  }
  if (decision.status !== "pending") {
    return { ok: false, message: "该决策已处理" };
  }
  await database.prepare("UPDATE erp_ai_decisions SET status = 'rejected', decided_at = ? WHERE id = ?").run(new Date().toISOString(), id);
  return { ok: true };
}

export async function resetErpAiDecisionThrottle(database: Database) {
  await database.prepare("DELETE FROM erp_simulation_state WHERE key = ?").run(POLICY_STATE_KEY);
}

async function buildPurchaseDecisionContext(database: Database, options: PurchaseAgentPolicy) {
  const maxOrderAmount = options.maxOrderAmount ?? 500_000;
  const candidates = await purchaseCandidates(database, options);
  const fingerprint = candidates
    .map((item) => `${item.item_id}:${Math.round(item.shortage_qty)}:${Math.round(item.suggested_order_qty)}:${Math.round(item.incoming_qty)}`)
    .join("|") + `|${options.agentId ?? "default"}:${maxOrderAmount}:${options.supplierRating ?? "any"}:${options.shortageWithinDays ?? "all"}`;
  const overview = await database.prepare(`
    SELECT
      (SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ap_invoices WHERE status IN ('open', 'partial', 'overdue')) AS ap_balance,
      (SELECT COALESCE(SUM(amount - paid_amount), 0) FROM erp_ap_invoices WHERE status = 'overdue') AS overdue_ap,
      (SELECT COUNT(*) FROM erp_purchase_orders WHERE status = 'overdue') AS overdue_purchase_orders,
      (SELECT COUNT(*) FROM erp_sales_orders WHERE status IN ('confirmed', 'partially_shipped', 'overdue')) AS active_sales_orders
  `).get();

  return {
    policy: {
      name: options.agentName ?? "库存/MRP AI 补货决策",
      agent_id: options.agentId ?? null,
      item_type: options.itemType ?? "all",
      supplier_rating: options.supplierRating ?? "any",
      shortage_within_days: options.shortageWithinDays ?? null,
      max_order_amount: maxOrderAmount,
      max_qty_multiplier: 1.5,
      action: "生成采购订单草案，必须人工批准"
    },
    fingerprint,
    overview,
    candidates
  };
}

async function purchaseCandidates(database: Database, options: PurchaseAgentPolicy): Promise<CandidateContext[]> {
  const latestDueDate = options.shortageWithinDays ? addDays(new Date(), options.shortageWithinDays).toISOString() : null;
  const itemTypeFilter = options.itemType ? "AND i.item_type = ?" : "";
  const itemTypeParams = options.itemType ? [options.itemType] : [];
  const directRows = (await database.prepare(`
    SELECT ms.item_id, i.item_code, i.name AS item_name, i.item_type, i.unit, i.standard_cost,
      i.safety_stock, i.reorder_point, ms.demand_qty, ms.on_hand_qty, ms.incoming_qty,
      ms.shortage_qty, ms.suggested_order_qty, ms.suggested_due_date
    FROM erp_mrp_suggestions ms
    JOIN erp_items i ON i.id = ms.item_id
    WHERE ms.run_id = (SELECT MAX(id) FROM erp_mrp_runs)
      AND ms.suggestion_type = 'purchase'
      AND ms.suggested_order_qty > 0
      ${itemTypeFilter}
      ${latestDueDate ? "AND ms.suggested_due_date <= ?" : ""}
    ORDER BY ms.shortage_qty DESC, ms.suggested_order_qty DESC
    LIMIT 6
  `).all(...itemTypeParams, ...(latestDueDate ? [latestDueDate] : []))) as Array<Omit<CandidateContext, "compatible_category" | "supplier_candidates" | "open_purchase_orders" | "sales_drivers">>;

  const componentRows = (await database.prepare(`
    SELECT component.id AS item_id, component.item_code, component.name AS item_name, component.item_type,
      component.unit, component.standard_cost, component.safety_stock, component.reorder_point,
      ROUND(SUM(ms.suggested_order_qty * bl.qty_per * (1 + bl.scrap_rate)), 1) AS demand_qty,
      COALESCE((SELECT SUM(b.qty_available) FROM erp_inventory_balances b WHERE b.item_id = component.id), 0) AS on_hand_qty,
      COALESCE((SELECT SUM(pol.qty_ordered - pol.qty_received)
        FROM erp_purchase_order_lines pol
        JOIN erp_purchase_orders po ON po.id = pol.purchase_order_id
        WHERE pol.item_id = component.id AND po.status IN ('draft', 'released', 'partially_received', 'overdue')), 0) AS incoming_qty,
      MIN(ms.suggested_due_date) AS suggested_due_date
    FROM erp_mrp_suggestions ms
    JOIN erp_boms b ON b.parent_item_id = ms.item_id
    JOIN erp_bom_lines bl ON bl.bom_id = b.id
    JOIN erp_items component ON component.id = bl.component_item_id
    WHERE ms.run_id = (SELECT MAX(id) FROM erp_mrp_runs)
      AND ms.suggestion_type = 'produce'
      AND ms.suggested_order_qty > 0
      AND component.item_type != 'finished'
      ${options.itemType ? "AND component.item_type = ?" : ""}
      ${latestDueDate ? "AND ms.suggested_due_date <= ?" : ""}
    GROUP BY component.id
  `).all(...(options.itemType ? [options.itemType] : []), ...(latestDueDate ? [latestDueDate] : []))) as Array<Omit<CandidateContext, "shortage_qty" | "suggested_order_qty" | "compatible_category" | "supplier_candidates" | "open_purchase_orders" | "sales_drivers">>;

  const rows = [...directRows];
  for (const row of componentRows) {
    const shortage = Math.max(0, row.demand_qty + row.safety_stock - row.on_hand_qty - row.incoming_qty);
    if (shortage <= 0) continue;
    rows.push({
      ...row,
      shortage_qty: round(shortage, 1),
      suggested_order_qty: Math.ceil(shortage / 10) * 10
    });
  }

  const merged = new Map<number, Omit<CandidateContext, "compatible_category" | "supplier_candidates" | "open_purchase_orders" | "sales_drivers">>();
  for (const row of rows) {
    const current = await merged.get(row.item_id);
    if (!current || row.shortage_qty > current.shortage_qty) {
      merged.set(row.item_id, row);
    }
  }

  const suppliers = await suppliersSnapshot(database);
  const candidates = await Promise.all(
    Array.from(merged.values())
      .sort((a, b) => b.shortage_qty - a.shortage_qty)
      .slice(0, 6)
      .map(async (row) => {
        const category = compatibleCategory(row.item_code, row.item_name);
        const rated = options.supplierRating ? suppliers.filter((supplier) => supplier.rating === options.supplierRating) : suppliers;
        const matched = rated.filter((supplier) => supplier.category === category);
        return {
          ...row,
          compatible_category: category,
          supplier_candidates: (matched.length ? matched : rated).slice(0, 5),
          open_purchase_orders: await openPurchaseOrders(database, row.item_id),
          sales_drivers: await salesDrivers(database, row.item_id)
        };
      })
  );
  return candidates.filter((candidate) => candidate.supplier_candidates.length);
}

async function suppliersSnapshot(database: Database): Promise<SupplierContext[]> {
  return (await database.prepare(`
    SELECT s.*,
      COALESCE(SUM(po.total_amount), 0) AS purchase_amount,
      COALESCE((SELECT SUM(amount - paid_amount) FROM erp_ap_invoices ap WHERE ap.supplier_id = s.id AND ap.status IN ('open', 'partial', 'overdue')), 0) AS ap_balance,
      COALESCE((SELECT COUNT(*) FROM erp_purchase_orders po2 WHERE po2.supplier_id = s.id AND po2.status = 'overdue'), 0) AS overdue_orders
    FROM erp_suppliers s
    LEFT JOIN erp_purchase_orders po ON po.supplier_id = s.id
    WHERE s.status = 'active'
    GROUP BY s.id
    ORDER BY CASE s.rating WHEN 'A' THEN 1 WHEN 'B' THEN 2 ELSE 3 END, s.lead_time_days, overdue_orders
  `).all()) as SupplierContext[];
}

async function openPurchaseOrders(database: Database, itemId: number) {
  return (await database.prepare(`
    SELECT po.purchase_order_no, s.name AS supplier_name, po.expected_date, po.status,
      ROUND(SUM(pol.qty_ordered - pol.qty_received), 1) AS open_qty
    FROM erp_purchase_order_lines pol
    JOIN erp_purchase_orders po ON po.id = pol.purchase_order_id
    JOIN erp_suppliers s ON s.id = po.supplier_id
    WHERE pol.item_id = ? AND po.status IN ('draft', 'released', 'partially_received', 'overdue')
    GROUP BY po.id
    HAVING open_qty > 0
    ORDER BY po.expected_date
    LIMIT 8
  `).all(itemId)) as Array<{ purchase_order_no: string; supplier_name: string; expected_date: string; status: string; open_qty: number }>;
}

async function salesDrivers(database: Database, componentItemId: number) {
  return (await database.prepare(`
    SELECT so.sales_order_no, c.name AS customer_name, so.required_date, parent.name AS product_name,
      ROUND(SUM((sol.qty_ordered - sol.qty_shipped) * bl.qty_per * (1 + bl.scrap_rate)), 1) AS open_qty
    FROM erp_bom_lines bl
    JOIN erp_boms b ON b.id = bl.bom_id
    JOIN erp_items parent ON parent.id = b.parent_item_id
    JOIN erp_sales_order_lines sol ON sol.item_id = parent.id
    JOIN erp_sales_orders so ON so.id = sol.sales_order_id
    JOIN erp_customers c ON c.id = so.customer_id
    WHERE bl.component_item_id = ?
      AND so.status IN ('confirmed', 'partially_shipped', 'overdue')
      AND sol.status IN ('open', 'partially_shipped')
    GROUP BY so.id, parent.id
    ORDER BY so.required_date
    LIMIT 6
  `).all(componentItemId)) as Array<{ sales_order_no: string; customer_name: string; required_date: string; product_name: string; open_qty: number }>;
}

async function askModelForPurchaseDecision(context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>): Promise<PurchaseDecisionProposal> {
  const payload = await chatCompletionJson({
    stream: false,
    messages: [
      {
        role: "system",
        content:
          "你是制造企业 ERP 采购决策 AI。你要基于输入的结构化 ERP 数据选择是否生成采购订单草案，并挑选供应商。只能使用输入中的 item_id 和 supplier_id，不要编造 ID。考虑 MRP 缺口、库存、安全库存、在途采购、销售需求、供应商评级、交期、逾期采购和应付压力。输出严格 JSON，不要 Markdown，不要解释 JSON 以外的文字。"
      },
      {
        role: "user",
        content: JSON.stringify({
          instruction:
            "从候选物料中选择需要立即采购的项目，挑选一个最合适供应商，生成可人工审批的采购订单草案。采购订单草案只能对应一个供应商，因此 lines 只能包含该 supplier_id 在 supplier_candidates 中可供应的物料；若多个供应商都值得采购，本轮只选择最高优先级供应商及其可供应物料。若不应采购，action 返回 skip。",
          output_schema: {
            action: "create_purchase_draft 或 skip",
            confidence: "0 到 1",
            title: "短标题",
            summary: "一句话摘要",
            reason: "决策依据",
            risk: "不执行或执行该建议的风险",
            supplier_id: "必须来自 supplier_candidates",
            expected_date: "ISO 日期",
            lines: [{ item_id: "必须来自 candidates", qty: "建议采购数量", unit_price: "建议单价，可省略", reason: "该行依据" }]
          },
          context
        })
      }
    ]
  }, "decision", 30_000) as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("模型未返回决策内容");
  }
  return parseModelJson(content);
}

async function validateProposal(context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>, proposal: PurchaseDecisionProposal) {
  if (proposal.action !== "create_purchase_draft" || proposal.confidence < 0.5) {
    return null;
  }
  const supplier = context.candidates.flatMap((candidate) => candidate.supplier_candidates).find((item) => item.id === proposal.supplier_id);
  if (!supplier) {
    return null;
  }
  const candidateMap = new Map(context.candidates.map((candidate) => [candidate.item_id, candidate]));
  const lines: ErpAiDecisionLine[] = [];
  for (const rawLine of proposal.lines ?? []) {
    const candidate = await candidateMap.get(rawLine.item_id);
    if (!candidate) continue;
    if (!candidate.supplier_candidates.some((item) => item.id === supplier.id)) {
      return null;
    }
    const maxQty = Math.max(candidate.suggested_order_qty, candidate.shortage_qty) * context.policy.max_qty_multiplier;
    const qty = round(clamp(Number(rawLine.qty), 1, maxQty), 1);
    const suggestedPrice = Number(rawLine.unit_price);
    const unitPrice = round(Number.isFinite(suggestedPrice) && suggestedPrice > 0 ? clamp(suggestedPrice, candidate.standard_cost * 0.7, candidate.standard_cost * 1.35) : candidate.standard_cost, 2);
    const amount = round(qty * unitPrice, 2);
    lines.push({
      item_id: candidate.item_id,
      item_code: candidate.item_code,
      item_name: candidate.item_name,
      qty,
      unit: candidate.unit,
      unit_price: unitPrice,
      amount,
      shortage_qty: candidate.shortage_qty,
      reason: rawLine.reason || `MRP 建议采购 ${candidate.suggested_order_qty}${candidate.unit}`
    });
  }
  const estimatedAmount = round(lines.reduce((sum, line) => sum + line.amount, 0), 2);
  if (!lines.length || estimatedAmount > context.policy.max_order_amount) {
    return null;
  }
  return {
    ...proposal,
    supplier,
    expected_date: normalizeExpectedDate(proposal.expected_date, supplier.lead_time_days),
    lines,
    estimated_amount: estimatedAmount
  };
}

async function savePendingDecision(database: Database, context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>, proposal: NonNullable<Awaited<ReturnType<typeof validateProposal>>>) {
  const now = new Date().toISOString();
  await database.prepare(`
    INSERT INTO erp_ai_decisions(decision_no, decision_type, status, title, summary, reason, risk, confidence,
      supplier_id, supplier_name, estimated_amount, evidence_json, proposal_json, result_json, fingerprint, created_at, decided_at)
    VALUES (?, 'purchase_replenishment', 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL)
  `).run(
    await nextDecisionNo(database),
    proposal.title || "AI 采购补货建议",
    proposal.summary || "AI 根据库存、MRP 和供应商信息生成采购草案建议。",
    proposal.reason || "MRP 缺口和库存风险需要采购复核。",
    proposal.risk || "若不处理，可能影响后续销售交付或库存保障。",
    round(proposal.confidence, 2),
    proposal.supplier.id,
    proposal.supplier.name,
    proposal.estimated_amount,
    JSON.stringify(context),
    JSON.stringify({ supplier_id: proposal.supplier.id, expected_date: proposal.expected_date, lines: proposal.lines }),
    context.fingerprint,
    now
  );
}

async function saveSkippedDecision(database: Database, context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>, proposal: PurchaseDecisionProposal) {
  const now = new Date().toISOString();
  await database.prepare(`
    INSERT INTO erp_ai_decisions(decision_no, decision_type, status, title, summary, reason, risk, confidence,
      supplier_id, supplier_name, estimated_amount, evidence_json, proposal_json, result_json, fingerprint, created_at, decided_at)
    VALUES (?, 'purchase_replenishment', 'skipped', ?, ?, ?, ?, ?, NULL, NULL, 0, ?, ?, NULL, ?, ?, ?)
  `).run(
    await nextDecisionNo(database),
    proposal.title || "AI 暂不采购判断",
    proposal.summary || "AI 判断当前候选不适合立即生成采购草案。",
    proposal.reason || "候选数据未通过采购决策校验。",
    proposal.risk || "继续观察库存、在途采购和销售需求变化。",
    round(Number(proposal.confidence) || 0, 2),
    JSON.stringify(context),
    JSON.stringify(proposal),
    context.fingerprint,
    now,
    now
  );
}

async function saveFailedDecision(database: Database, context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>, error: unknown) {
  const now = new Date().toISOString();
  const message = error instanceof Error ? error.message : "未知错误";
  await database.prepare(`
    INSERT INTO erp_ai_decisions(decision_no, decision_type, status, title, summary, reason, risk, confidence,
      supplier_id, supplier_name, estimated_amount, evidence_json, proposal_json, result_json, fingerprint, created_at, decided_at)
    VALUES (?, 'purchase_replenishment', 'failed', 'AI 采购决策未完成', ?, ?, '请检查模型服务配置或稍后重试。', 0,
      NULL, NULL, 0, ?, ?, ?, ?, ?, ?)
  `).run(
    await nextDecisionNo(database),
    "模型服务返回异常，系统已保留本次库存/MRP 上下文。",
    message,
    JSON.stringify(context),
    JSON.stringify({ action: "skip", lines: [] }),
    JSON.stringify({ error: message }),
    context.fingerprint,
    now,
    now
  );
}

async function shouldSkipFingerprint(database: Database, fingerprint: string, force: boolean) {
  if (!fingerprint) return true;
  const pending = await database.prepare(`
    SELECT id FROM erp_ai_decisions
    WHERE decision_type = 'purchase_replenishment' AND status = 'pending'
    LIMIT 1
  `).get();
  if (pending) return true;
  if (force) return false;
  const recentFailed = await database.prepare(`
    SELECT id FROM erp_ai_decisions
    WHERE decision_type = 'purchase_replenishment'
      AND status = 'failed'
      AND created_at > ?
    LIMIT 1
  `).get(new Date(Date.now() - 5 * 60_000).toISOString());
  if (recentFailed) return true;
  const existing = await database.prepare(`
    SELECT id FROM erp_ai_decisions
    WHERE fingerprint = ? AND decision_type = 'purchase_replenishment'
      AND status IN ('pending', 'executed', 'rejected', 'skipped')
      AND created_at > datetime('now', '-1 day')
    LIMIT 1
  `).get(fingerprint);
  if (existing) return true;
  const state = (await database.prepare("SELECT value_json FROM erp_simulation_state WHERE key = ?").get(POLICY_STATE_KEY)) as { value_json: string } | undefined;
  if (!state) return false;
  try {
    const parsed = JSON.parse(state.value_json) as { fingerprint?: string; attempted_at?: string };
    return parsed.fingerprint === fingerprint && Date.now() - new Date(parsed.attempted_at ?? 0).getTime() < 5 * 60_000;
  } catch {
    return false;
  }
}

async function markFingerprintAttempt(database: Database, fingerprint: string) {
  await database.prepare(`
    INSERT INTO erp_simulation_state(key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `).run(POLICY_STATE_KEY, JSON.stringify({ fingerprint, attempted_at: new Date().toISOString() }), new Date().toISOString());
}

function buildLocalFallbackProposal(context: Awaited<ReturnType<typeof buildPurchaseDecisionContext>>): PurchaseDecisionProposal {
  const candidate = context.candidates[0];
  const supplier = candidate.supplier_candidates[0];
  return {
    action: "create_purchase_draft",
    confidence: 0.58,
    title: `建议补采${candidate.item_name}`,
    summary: `${candidate.item_name}存在 MRP 缺口，建议生成采购草案并人工复核。`,
    reason: `可用库存 ${candidate.on_hand_qty}${candidate.unit}，在途 ${candidate.incoming_qty}${candidate.unit}，MRP 缺口 ${candidate.shortage_qty}${candidate.unit}。`,
    risk: "若不采购，可能影响后续销售订单的物料保障。",
    supplier_id: supplier.id,
    expected_date: addDays(new Date(), supplier.lead_time_days).toISOString(),
    lines: [{ item_id: candidate.item_id, qty: candidate.suggested_order_qty, unit_price: candidate.standard_cost, reason: "本地受控策略生成，等待人工审批。" }]
  };
}

export async function ensureDefaultPurchaseAgent(database: Database) {
  const existing = await database.prepare("SELECT id FROM erp_ai_agents LIMIT 1").get();
  if (existing) return;
  const now = new Date().toISOString();
  await database.prepare(`
    INSERT INTO erp_ai_agents(agent_no, name, module, agent_type, action_type, status, trigger_type, scope_json, strategy_json, steps_json, created_from, last_run_at, last_result, created_at, updated_at)
    VALUES (?, '采购补货智能体', 'ERP', 'workflow', 'create_purchase_order_draft_proposal', 'running', 'inventory_changed + mrp_updated', ?, ?, ?, 'system_builtin', NULL, '内置智能体已启用', ?, ?)
  `).run(
    await nextAgentNo(database),
    JSON.stringify({ item_type: "raw", item_type_label: "原材料" }),
    JSON.stringify({ shortage_within_days: 7, supplier_rating: "A", max_order_amount: 200_000, approval_required: true }),
    JSON.stringify(purchaseAgentSteps()),
    now,
    now
  );
}

async function parseWorkflowAgentDefinition(sourceText: string): Promise<WorkflowAgentDefinition> {
  if (/(报表|报告|统计|分析)/.test(sourceText) && /(每天|每周|每月|早上|上午|下午|晚上|定时|周期)/.test(sourceText)) {
    return await parseReportAgentDefinition(sourceText);
  }
  return await parsePurchaseAgentDefinition(sourceText);
}

async function parsePurchaseAgentDefinition(sourceText: string): Promise<WorkflowAgentDefinition> {
  const isPurchase = /(采购|供应商|缺货|缺料|MRP|库存|物料|原材料)/i.test(sourceText);
  if (!isPurchase) {
    return { ok: false, message: "当前无法识别可执行动作，请描述要生成报表还是生成采购草案建议" };
  }
  const amountMatch = await /(不超过|以内|上限|小于|<=?)\s*(\d+(?:\.\d+)?)\s*(万|元)?/.exec(sourceText);
  if (!amountMatch) {
    return { ok: false, message: "请补充采购金额上限" };
  }
  const dayMatch = await /(\d+)\s*天.*(缺货|缺料)|预计.*?(\d+)\s*天/i.exec(sourceText);
  const shortageWithinDays = Number(dayMatch?.[1] ?? dayMatch?.[3] ?? 0) || 7;
  const maxOrderAmount = Number(amountMatch[2]) * (amountMatch[3] === "万" ? 10000 : 1);
  const supplierRating = /(B级|B 级)/.test(sourceText) ? "B" : /(C级|C 级)/.test(sourceText) ? "C" : "A";
  return {
    ok: true,
    name: "原材料短缺采购补货智能体",
    action_type: "create_purchase_order_draft_proposal",
    trigger_type: /(每天|每周|每月|早上|晚上|定时|周期)/.test(sourceText) ? "schedule" : "inventory_changed + mrp_updated",
    scope: { item_type: "raw", item_type_label: "原材料" },
    strategy: {
      shortage_within_days: shortageWithinDays,
      supplier_rating: supplierRating,
      max_order_amount: maxOrderAmount,
      approval_required: true,
      action: "create_purchase_order_draft_proposal"
    },
    steps: purchaseAgentSteps()
  };
}

async function parseReportAgentDefinition(sourceText: string): Promise<WorkflowAgentDefinition> {
  const cron = await parseScheduleCron(sourceText);
  if (!cron) {
    return { ok: false, message: "请补充计划执行时间，例如每天早上 7 点" };
  }
  const timeRange = (await /(\d+)\s*天/.exec(sourceText))?.[1] ? "last_30_days" : "last_30_days";
  const groupBy = /客户/.test(sourceText) ? "customer" : /产品|物料/.test(sourceText) ? "product" : /状态/.test(sourceText) ? "status" : "customer";
  const reportType = /销售/.test(sourceText) ? "sales_summary" : /采购/.test(sourceText) ? "purchase_summary" : "sales_summary";
  const title = reportType === "sales_summary" ? "销售订单金额客户分布统计" : "采购订单统计报告";
  return {
    ok: true,
    name: `每日${title}`,
    action_type: "generate_report",
    trigger_type: "schedule",
    scope: { module: "ERP", report_type: reportType },
    strategy: {
      schedule_cron: cron,
      timezone: "Asia/Shanghai",
      report_type: reportType,
      time_range: timeRange,
      group_by: groupBy,
      output: "markdown_report"
    },
    steps: [
      { name: "读取统计范围", type: "query", detail: `${timeRange} / ${groupBy}` },
      { name: "生成报表", type: "action", action_type: "generate_report", detail: title }
    ]
  };
}

async function parseScheduleCron(sourceText: string) {
  const hourMatch = await /(\d{1,2})\s*点/.exec(sourceText);
  if (/每天/.test(sourceText) && hourMatch) {
    return `0 ${Math.min(23, Number(hourMatch[1]))} * * *`;
  }
  return null;
}

function purchaseAgentSteps() {
  return [
    { name: "筛选原材料", type: "query", detail: "erp_items.item_type = 'raw'" },
    { name: "识别缺口", type: "query", detail: "读取最近 MRP，筛选 shortage_qty > 0 且 suggested_due_date 在阈值内" },
    { name: "匹配供应商", type: "rule", detail: "erp_suppliers.rating 符合策略且 status = 'active'" },
    { name: "AI 采购决策", type: "ai_model", detail: "在候选物料和供应商范围内选择供应商、数量、日期，并生成理由和风险" },
    { name: "系统校验", type: "validation", detail: "校验物料、供应商、金额上限、数量上限和审批边界" },
    { name: "生成建议", type: "action", detail: "生成待审批的 AI 辅助决策建议" }
  ];
}

function safeJson(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
}

async function addColumnIfMissing(database: Database, table: string, column: string, definition: string) {
  const columns = (await database.prepare(`PRAGMA table_info(${table})`).all()) as Array<{ name: string }>;
  if (!columns.some((item) => item.name === column)) {
    await database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

async function shouldRunAgent(agent: ErpAiAgent, force: boolean) {
  if (force) return true;
  if (agent.trigger_type !== "schedule") return true;
  const strategy = safeJson(agent.strategy_json) as { schedule_cron?: string };
  return await isScheduleDue(strategy.schedule_cron, agent.last_run_at);
}

async function isScheduleDue(cron: string | undefined, lastRunAt: string | null) {
  const match = await /^(\d+)\s+(\d+)\s+\*\s+\*\s+\*$/.exec(cron ?? "");
  if (!match) return false;
  const now = new Date();
  const minute = Number(match[1]);
  const hour = Number(match[2]);
  if (now.getHours() !== hour || now.getMinutes() < minute || now.getMinutes() > minute + 10) {
    return false;
  }
  if (!lastRunAt) return true;
  const last = new Date(lastRunAt);
  return last.toDateString() !== now.toDateString();
}

function inferActionType(agent: ErpAiAgent) {
  const steps = safeJson(agent.steps_json);
  if (Array.isArray(steps) && steps.some((step) => typeof step === "object" && step && "action_type" in step && (step as { action_type?: string }).action_type === "generate_report")) {
    return "generate_report";
  }
  return "create_purchase_order_draft_proposal";
}

async function runReportAgent(database: Database, agent: ErpAiAgent) {
  const strategy = safeJson(agent.strategy_json) as { report_type?: string; time_range?: string; group_by?: string };
  const reportType = strategy.report_type ?? "sales_summary";
  const groupBy = strategy.group_by ?? "customer";
  const timeRange = strategy.time_range ?? "last_30_days";
  const report = reportType === "purchase_summary"
    ? await buildPurchaseSummaryReport(database, timeRange, groupBy)
    : await buildSalesSummaryReport(database, timeRange, groupBy);
  const now = new Date().toISOString();
  await database.prepare(`
    INSERT INTO erp_ai_agent_runs(agent_id, action_type, status, title, output_json, output_markdown, created_at)
    VALUES (?, 'generate_report', 'completed', ?, ?, ?, ?)
  `).run(agent.id, report.title, JSON.stringify(report.rows), report.markdown, now);
  return { ok: true, message: `已生成报告：${report.title}` };
}

async function buildSalesSummaryReport(database: Database, timeRange: string, groupBy: string) {
  const where = reportTimeWhere(timeRange, "so.order_date");
  const groupExpr = groupBy === "product" ? "i.name" : groupBy === "status" ? "so.status" : "c.name";
  const rows = (await database.prepare(`
    SELECT ${groupExpr} AS label, COUNT(DISTINCT so.id) AS order_count,
      ROUND(SUM(sol.line_amount), 0) AS amount,
      SUM(sol.qty_ordered) AS ordered_qty,
      SUM(sol.qty_shipped) AS shipped_qty
    FROM erp_sales_orders so
    JOIN erp_customers c ON c.id = so.customer_id
    JOIN erp_sales_order_lines sol ON sol.sales_order_id = so.id
    JOIN erp_items i ON i.id = sol.item_id
    ${where.sql}
    GROUP BY ${groupExpr}
    ORDER BY amount DESC
    LIMIT 30
  `).all(...where.params)) as Array<{ label: string; order_count: number; amount: number; ordered_qty: number; shipped_qty: number }>;
  const title = "最近30天销售订单金额按客户分布";
  return {
    title,
    rows,
    markdown: [
      `# ${title}\n\n`,
      "| 客户 | 订单数 | 销售金额 | 订购数量 | 已发数量 |\n| --- | ---: | ---: | ---: | ---: |\n",
      rows.map((row) => `| ${row.label} | ${row.order_count} | ${money(row.amount)} | ${row.ordered_qty} | ${row.shipped_qty} |\n`).join("")
    ].join("")
  };
}

async function buildPurchaseSummaryReport(database: Database, timeRange: string, groupBy: string) {
  const where = reportTimeWhere(timeRange, "po.order_date");
  const groupExpr = groupBy === "item" ? "i.name" : groupBy === "status" ? "po.status" : "s.name";
  const rows = (await database.prepare(`
    SELECT ${groupExpr} AS label, COUNT(DISTINCT po.id) AS order_count,
      ROUND(SUM(pol.line_amount), 0) AS amount,
      SUM(pol.qty_ordered) AS ordered_qty,
      SUM(pol.qty_received) AS received_qty
    FROM erp_purchase_orders po
    JOIN erp_suppliers s ON s.id = po.supplier_id
    JOIN erp_purchase_order_lines pol ON pol.purchase_order_id = po.id
    JOIN erp_items i ON i.id = pol.item_id
    ${where.sql}
    GROUP BY ${groupExpr}
    ORDER BY amount DESC
    LIMIT 30
  `).all(...where.params)) as Array<{ label: string; order_count: number; amount: number; ordered_qty: number; received_qty: number }>;
  const title = "最近30天采购订单统计";
  return {
    title,
    rows,
    markdown: [
      `# ${title}\n\n`,
      "| 分组 | 订单数 | 采购金额 | 采购数量 | 到货数量 |\n| --- | ---: | ---: | ---: | ---: |\n",
      rows.map((row) => `| ${row.label} | ${row.order_count} | ${money(row.amount)} | ${row.ordered_qty} | ${row.received_qty} |\n`).join("")
    ].join("")
  };
}

function reportTimeWhere(range: string, column: string) {
  const days = range === "last_7_days" ? 7 : range === "last_24_hours" ? 1 : 30;
  return { sql: `WHERE ${column} >= ?`, params: [new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()] };
}

function parseModelJson(content: string): PurchaseDecisionProposal {
  const cleaned = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned) as PurchaseDecisionProposal;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as PurchaseDecisionProposal;
    }
    throw new Error("模型返回不是有效 JSON");
  }
}

function parseProposalJson(value: string) {
  return JSON.parse(value) as { supplier_id: number; expected_date: string; lines: ErpAiDecisionLine[] };
}

function proposalLines(value: string): ErpAiDecisionLine[] {
  try {
    return parseProposalJson(value).lines ?? [];
  } catch {
    return [];
  }
}

async function supplierById(database: Database, supplierId: number) {
  return (await database.prepare("SELECT * FROM erp_suppliers WHERE id = ?").get(supplierId)) as SupplierContext | undefined;
}

async function nextDecisionNo(database: Database) {
  return `AI-${compactDate(new Date())}-${String(await count(database, "erp_ai_decisions") + 1).padStart(4, "0")}`;
}

async function nextAgentNo(database: Database) {
  return `AGT-${compactDate(new Date())}-${String(await count(database, "erp_ai_agents") + 1).padStart(4, "0")}`;
}

async function nextPurchaseOrderNo(database: Database) {
  return `PO-AI-${compactDate(new Date())}-${String(await count(database, "erp_purchase_orders") + 1).padStart(4, "0")}`;
}

async function count(database: Database, table: string) {
  return ((await database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).get()) as { count: number }).count;
}

function compatibleCategory(code: string, name: string) {
  if (code.includes("AL")) return "铝材";
  if (code.includes("SUS")) return "不锈钢";
  if (code.includes("QT") || code.includes("HT")) return "铸件毛坯";
  if (code.includes("42CRMO") || name.includes("锻")) return "锻件";
  if (code.includes("INSERT") || code.includes("DRILL")) return "刀具耗材";
  if (code.includes("WHEEL")) return "磨具";
  if (code.includes("CLEANER")) return "清洗剂";
  if (code.includes("COOLANT")) return "冷却液";
  if (code.includes("PKG")) return "包装材料";
  return "刀具耗材";
}

function normalizeExpectedDate(value: string, leadTimeDays: number) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.getTime() < Date.now()) {
    return addDays(new Date(), leadTimeDays).toISOString();
  }
  return parsed.toISOString();
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function compactDate(date: Date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, "0")}${String(date.getDate()).padStart(2, "0")}`;
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 1) {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

function money(value: number) {
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}
