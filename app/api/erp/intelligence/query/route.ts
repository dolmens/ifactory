import { NextResponse } from "next/server";
import { DatabaseSync } from "node:sqlite";
import { db } from "@/lib/db";
import { getErpSnapshot } from "@/lib/erp-simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: { name: string; arguments: string };
  }>;
};

type ToolCall = NonNullable<ChatMessage["tool_calls"]>[number];
type ConversationTurn = { role?: "user" | "assistant"; content?: string };
type IntelligenceIntent = "report_query" | "agent_create";

const encoder = new TextEncoder();

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { query?: string; history?: ConversationTurn[] };
  const query = body.query?.trim();
  const history = Array.isArray(body.history) ? body.history : [];

  if (!query) {
    return NextResponse.json({ ok: false, message: "查询内容不能为空" }, { status: 400 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const intent = await detectIntent(query, history);
        if (intent === "agent_create") {
          await streamAgentBuilder(query, history, controller);
        } else if (process.env.DEEPSEEK_API_KEY) {
          await streamDeepSeekReport(query, controller);
        } else {
          await streamLocalReport(query, controller);
        }
      } catch (error) {
        controller.enqueue(encoder.encode(`\n\n报表生成失败：${error instanceof Error ? error.message : "未知错误"}`));
      } finally {
        controller.close();
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform"
    }
  });
}

async function detectIntent(query: string, history: ConversationTurn[]): Promise<IntelligenceIntent> {
  const combined = `${history.map((item) => item.content ?? "").join("\n")}\n${query}`;
  if (looksLikeAgentRequest(combined)) {
    return "agent_create";
  }
  if (!process.env.DEEPSEEK_API_KEY || looksLikeReportRequest(query)) {
    return "report_query";
  }

  try {
    const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";
    const payload = await callDeepSeek({
      model,
      stream: false,
      messages: [
        {
          role: "system",
          content:
            "你是 ERP 智能入口的意图识别器。只能返回 JSON。用户输入只有两类：report_query 表示查询数据或生成报表；agent_create 表示用户想创建一个持续工作的智能体、自动化策略、周期性任务或事件触发任务。"
        },
        {
          role: "user",
          content: JSON.stringify({
            user_input: query,
            recent_history: history.slice(-6),
            output_schema: { intent: "report_query 或 agent_create", confidence: "0 到 1" }
          })
        }
      ]
    });
    const content = payload.choices?.[0]?.message?.content;
    const parsed = parseJsonObject(content ?? "") as { intent?: IntelligenceIntent; confidence?: number };
    return parsed.intent === "agent_create" && Number(parsed.confidence ?? 0) >= 0.55 ? "agent_create" : "report_query";
  } catch {
    return "report_query";
  }
}

async function streamAgentBuilder(query: string, history: ConversationTurn[], controller: ReadableStreamDefaultController<Uint8Array>) {
  if (!process.env.DEEPSEEK_API_KEY) {
    await streamLocalAgentBuilder(query, controller);
    return;
  }

  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";
  const messages: ChatMessage[] = [
    {
      role: "system",
      content: agentBuilderSystemPrompt()
    },
    ...history
      .filter((item): item is Required<ConversationTurn> => Boolean(item.role && item.content))
      .slice(-8)
      .map((item) => ({ role: item.role, content: item.content })),
    { role: "user", content: query }
  ];

  try {
    const response = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST",
      signal: AbortSignal.timeout(30_000),
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({ model, messages, stream: true })
    });

    if (!response.ok || !response.body) {
      throw new Error(`DeepSeek 智能体创建响应失败：${response.status}`);
    }
    await pipeDeepSeekStream(response, controller);
  } catch {
    controller.enqueue(encoder.encode("> 模型服务暂未返回，以下为本地受控智能体创建助手生成的结果。\n\n"));
    await streamLocalAgentBuilder(query, controller);
  }
}

function agentBuilderSystemPrompt() {
  return [
    "你是工业数字化平台 ERP 智能体创建助手。用户可能通过自然语言创建智能体，而不是查询一次性报表。你的任务是把用户目标逐步完善为可执行的智能体定义草案；本阶段只生成草案，不保存、不启动、不调度执行。",
    "",
    "重要原则：能从当前 ERP 数据字典和用户输入直接映射出的内容，不要追问。只有缺少关键边界、且没有合理默认值时才追问。追问最多 2 个问题。",
    "",
    "ERP 业务范围：客户、销售订单、供应商、采购订单、物料、BOM、库存、MRP、应收应付、收付款、成本毛利。",
    "",
    "ERP 数据字典与默认字段映射：",
    "- 物料 erp_items：item_code 编码、name 名称、item_type 类型、specification 规格、unit 单位、standard_cost 标准成本、sale_price 售价、safety_stock 安全库存、reorder_point 再订货点、status 状态。",
    "- item_type 可用值：raw 原材料、semi 半成品、finished 成品、tooling 刀具、consumable 辅料/耗材。用户说“原材料”时默认映射为 erp_items.item_type = 'raw'，不需要追问。",
    "- 供应商 erp_suppliers：supplier_code 编码、name 名称、category 类别、region 区域、rating 评级、lead_time_days 交期天数、payment_terms 账期、status 状态。用户说“A级供应商”时默认映射为 erp_suppliers.rating = 'A' AND status = 'active'，不需要追问。",
    "- 库存 erp_inventory_balances：qty_on_hand 现有库存、qty_reserved 预留数量、qty_available 可用数量、updated_at 更新时间。缺货/低库存可结合 qty_available、safety_stock、reorder_point 判断。",
    "- MRP erp_mrp_suggestions：demand_qty 需求、on_hand_qty 现有、incoming_qty 在途、shortage_qty 缺口、suggested_order_qty 建议数量、suggested_due_date 建议日期、suggestion_type 建议类型。用户说“预计 N 天内缺货”时默认使用最近一次 MRP 的 shortage_qty、suggested_due_date 与当前时间比较。",
    "- BOM erp_boms/erp_bom_lines：parent_item_id 成品、component_item_id 组件、qty_per 单耗、scrap_rate 损耗率，可用于从成品 MRP 缺口展开原材料需求。",
    "- 采购 erp_purchase_orders / erp_purchase_order_lines：supplier_id、expected_date、status、total_amount、qty_ordered、qty_received、unit_price、line_amount。采购金额上限默认约束生成草案的 estimated_amount/total_amount。",
    "- 销售 erp_sales_orders / erp_sales_order_lines：required_date、status、qty_ordered、qty_shipped、line_amount，可作为需求压力和交付风险依据。",
    "- 应收 erp_ar_invoices、应付 erp_ap_invoices：amount、paid_amount、status、due_date，可用于账龄和资金压力判断。",
    "- 毛利 erp_margin_snapshots：revenue、standard_cost、gross_margin、gross_margin_rate。",
    "",
    "可用触发器：",
    "- erp_data_changed：ERP 数据变化通用触发。",
    "- inventory_changed：库存变化触发。",
    "- mrp_updated：MRP 更新触发。",
    "- sales_order_changed：销售订单变化触发。",
    "- purchase_order_changed：采购订单变化触发。",
    "- schedule：计划触发，支持 cron-like 表达，例如每天早上 7 点。",
    "- manual：手动触发。",
    "用户表达“预计缺货/库存不足/MRP 缺口”且没有指定定时时，默认触发器为 inventory_changed + mrp_updated，不要追问触发方式；可以在草案中说明这是默认理解。",
    "",
    "可用能力：查询销售统计、采购统计、库存/MRP 风险、应收账龄、应付账龄、毛利分析；调用模型选择供应商、判断风险、生成建议和解释；生成辅助决策建议；创建采购订单草案。",
    "",
    "安全边界：不能自动付款、自动发货、删除数据、修改已确认单据；采购订单只能创建 draft 草案；涉及业务单据的动作必须人工审批；不能使用未列出的模块、工具、表或字段。用户说“自动生成采购订单”时必须降级为“生成采购订单草案建议，待人工批准”。采购金额上限是硬性校验：超过上限时只能拆分为多张不超限草案、降低建议数量、或不生成草案并说明原因；不能生成超限草案后仅做提醒。",
    "",
    "追问规则：",
    "- 不要追问原材料定义，默认 item_type = 'raw'。",
    "- 不要追问 A 级供应商定义，默认 supplier.rating = 'A'。",
    "- 不要追问“由我审批”，它已经明确 approval_required = true。",
    "- 不要追问事件触发方式，若用户描述库存/MRP/预计缺货，默认 inventory_changed + mrp_updated。",
    "- schedule 请求缺少执行时间时才追问。",
    "- 涉及采购草案但缺少金额上限时才追问金额上限。",
    "- 范围过宽但能安全默认时，先生成草案，并把默认范围写入“默认理解”。",
    "- 用户给出的金额、数量、时间、评级、审批要求都是硬约束，不得解释为软提醒。",
    "",
    "输出要求：",
    "- 如果信息足够，直接输出中文 Markdown，包含“识别意图”“默认理解”“智能体草案”“执行步骤”“AI 调用步骤”“校验边界”“审批动作”。",
    "- 如果信息不足，输出“识别意图”和“还需确认”，最多 2 个问题。",
    "- 不要说已经保存、已经启用或已经执行。",
    "- 不使用 emoji。"
  ].join("\n");
}

async function streamDeepSeekReport(query: string, controller: ReadableStreamDefaultController<Uint8Array>) {
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-pro";
  const messages: ChatMessage[] = [
    {
      role: "system",
      content:
        "你是工业数字化平台 ERP 智能报表助手。你只能基于工具返回的数据生成报表，不要编造数据。ERP 范围包括客户、销售订单、供应商、采购订单、物料、BOM、库存、MRP、应收、应付、收付款、成本与毛利；不要生成 SCADA 设备点位/报警/控制报表，也不要生成 MES 工序执行/报工/质量追溯报表。输出中文 Markdown，包含统计口径、结果表格、结论和经营建议。保持企业系统报表风格，不使用 emoji。"
    },
    { role: "user", content: query }
  ];

  const first = await callDeepSeek({
    model,
    messages,
    tools: toolSchemas(),
    tool_choice: "auto",
    stream: false
  });

  const assistant = first.choices?.[0]?.message as ChatMessage | undefined;
  if (!assistant) throw new Error("模型未返回有效响应");
  messages.push(assistant);

  if (assistant.tool_calls?.length) {
    for (const toolCall of assistant.tool_calls) {
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(executeTool(toolCall))
      });
    }
  } else if (assistant.content) {
    controller.enqueue(encoder.encode(assistant.content));
    return;
  }

  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify({ model, messages, stream: true })
  });

  if (!response.ok || !response.body) {
    throw new Error(`DeepSeek 流式响应失败：${response.status}`);
  }

  await pipeDeepSeekStream(response, controller);
}

async function pipeDeepSeekStream(response: Response, controller: ReadableStreamDefaultController<Uint8Array>) {
  if (!response.body) {
    throw new Error("模型未返回流式内容");
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
        const content = parsed.choices?.[0]?.delta?.content;
        if (content) controller.enqueue(encoder.encode(content));
      } catch {
        // Ignore incomplete stream lines.
      }
    }
  }
}

async function callDeepSeek(payload: Record<string, unknown>) {
  const response = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    signal: AbortSignal.timeout(12_000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`DeepSeek 请求失败：${response.status}`);
  return response.json();
}

async function streamLocalAgentBuilder(query: string, controller: ReadableStreamDefaultController<Uint8Array>) {
  const text = buildLocalAgentBuilderReply(query);
  for (const chunk of text.match(/.{1,18}/gs) ?? [text]) {
    controller.enqueue(encoder.encode(chunk));
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

async function streamLocalReport(query: string, controller: ReadableStreamDefaultController<Uint8Array>) {
  const database = db();
  getErpSnapshot(database);
  const normalized = query.toLowerCase();
  const chunks =
    normalized.includes("库存") || normalized.includes("缺货") || normalized.includes("mrp") || normalized.includes("物料")
      ? formatInventoryReport(getInventoryRisk(database), true)
      : normalized.includes("采购") || normalized.includes("供应商")
        ? formatPurchaseReport(getPurchaseSummary(database, { timeRange: "last_30_days", groupBy: "supplier" }), true)
        : normalized.includes("应收") || normalized.includes("客户")
          ? formatArReport(getArAging(database), true)
          : normalized.includes("应付")
            ? formatApReport(getApAging(database), true)
            : normalized.includes("毛利") || normalized.includes("利润")
              ? formatMarginReport(getMarginSummary(database), true)
              : formatSalesReport(getSalesSummary(database, { timeRange: "last_30_days", groupBy: "customer" }), true);

  for (const chunk of chunks) {
    controller.enqueue(encoder.encode(chunk));
    await new Promise((resolve) => setTimeout(resolve, 35));
  }
}

function toolSchemas() {
  return [
    tool("get_sales_summary", "统计 ERP 销售订单金额、订单数、发货进度，可按客户、产品或状态分组。", {
      timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
      groupBy: { type: "string", enum: ["customer", "product", "status"] }
    }, ["timeRange", "groupBy"]),
    tool("get_purchase_summary", "统计 ERP 采购订单金额、订单数、到货进度，可按供应商、物料或状态分组。", {
      timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
      groupBy: { type: "string", enum: ["supplier", "item", "status"] }
    }, ["timeRange", "groupBy"]),
    tool("get_inventory_risk", "查询 ERP 库存健康、缺货、低库存、积压和 MRP 建议。", {}, []),
    tool("get_ar_aging", "查询 ERP 应收账款余额和逾期客户排行。", {}, []),
    tool("get_ap_aging", "查询 ERP 应付账款余额和逾期供应商排行。", {}, []),
    tool("get_margin_summary", "查询 ERP 产品收入、标准成本、毛利和毛利率。", {}, []),
    tool("get_mrp_suggestions", "查询最近一次 MRP 建议，包括缺口和建议采购/生产数量。", { limit: { type: "number" } }, [])
  ];
}

function tool(name: string, description: string, properties: Record<string, unknown>, required: string[]) {
  return { type: "function", function: { name, description, parameters: { type: "object", properties, required } } };
}

function executeTool(toolCall: ToolCall) {
  const args = parseArgs(toolCall.function.arguments);
  const database = db();
  getErpSnapshot(database);
  switch (toolCall.function.name) {
    case "get_sales_summary":
      return getSalesSummary(database, { timeRange: stringArg(args.timeRange, "last_30_days"), groupBy: stringArg(args.groupBy, "customer") });
    case "get_purchase_summary":
      return getPurchaseSummary(database, { timeRange: stringArg(args.timeRange, "last_30_days"), groupBy: stringArg(args.groupBy, "supplier") });
    case "get_inventory_risk":
      return getInventoryRisk(database);
    case "get_ar_aging":
      return getArAging(database);
    case "get_ap_aging":
      return getApAging(database);
    case "get_margin_summary":
      return getMarginSummary(database);
    case "get_mrp_suggestions":
      return getMrpSuggestions(database, { limit: numberArg(args.limit, 30) });
    default:
      return { error: `未知工具：${toolCall.function.name}` };
  }
}

function getSalesSummary(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "so.order_date");
  const groupExpr = options.groupBy === "product" ? "i.name" : options.groupBy === "status" ? "so.status" : "c.name";
  const rows = database.prepare(`
    SELECT ${groupExpr} AS label, COUNT(DISTINCT so.id) AS order_count,
      ROUND(SUM(sol.line_amount), 0) AS sales_amount,
      SUM(sol.qty_ordered) AS ordered_qty, SUM(sol.qty_shipped) AS shipped_qty,
      ROUND(SUM(sol.qty_shipped) * 100.0 / NULLIF(SUM(sol.qty_ordered), 0), 1) AS fulfillment_rate,
      SUM(CASE WHEN so.status = 'overdue' THEN 1 ELSE 0 END) AS overdue_count
    FROM erp_sales_orders so
    JOIN erp_customers c ON c.id = so.customer_id
    JOIN erp_sales_order_lines sol ON sol.sales_order_id = so.id
    JOIN erp_items i ON i.id = sol.item_id
    ${where.sql}
    GROUP BY ${groupExpr}
    ORDER BY sales_amount DESC
    LIMIT 30
  `).all(...where.params);
  return { reportType: "sales_summary", ...options, rows };
}

function getPurchaseSummary(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "po.order_date");
  const groupExpr = options.groupBy === "item" ? "i.name" : options.groupBy === "status" ? "po.status" : "s.name";
  const rows = database.prepare(`
    SELECT ${groupExpr} AS label, COUNT(DISTINCT po.id) AS order_count,
      ROUND(SUM(pol.line_amount), 0) AS purchase_amount,
      SUM(pol.qty_ordered) AS ordered_qty, SUM(pol.qty_received) AS received_qty,
      ROUND(SUM(pol.qty_received) * 100.0 / NULLIF(SUM(pol.qty_ordered), 0), 1) AS receipt_rate,
      SUM(CASE WHEN po.status = 'overdue' THEN 1 ELSE 0 END) AS overdue_count
    FROM erp_purchase_orders po
    JOIN erp_suppliers s ON s.id = po.supplier_id
    JOIN erp_purchase_order_lines pol ON pol.purchase_order_id = po.id
    JOIN erp_items i ON i.id = pol.item_id
    ${where.sql}
    GROUP BY ${groupExpr}
    ORDER BY purchase_amount DESC
    LIMIT 30
  `).all(...where.params);
  return { reportType: "purchase_summary", ...options, rows };
}

function getInventoryRisk(database: DatabaseSync) {
  const rows = database.prepare(`
    SELECT i.item_code, i.name AS item_name, i.item_type, i.safety_stock, i.reorder_point,
      COALESCE(SUM(b.qty_on_hand), 0) AS qty_on_hand, COALESCE(SUM(b.qty_reserved), 0) AS qty_reserved,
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
    ORDER BY CASE stock_status WHEN 'shortage' THEN 1 WHEN 'low' THEN 2 WHEN 'excess' THEN 3 ELSE 4 END, ABS(qty_available) DESC
    LIMIT 40
  `).all();
  return { reportType: "inventory_risk", rows };
}

function getArAging(database: DatabaseSync) {
  const rows = database.prepare(`
    SELECT c.name AS customer_name, COUNT(ar.id) AS invoice_count,
      ROUND(SUM(ar.amount - ar.paid_amount), 0) AS balance,
      ROUND(SUM(CASE WHEN ar.status = 'overdue' THEN ar.amount - ar.paid_amount ELSE 0 END), 0) AS overdue_amount,
      MAX(ar.due_date) AS latest_due_date
    FROM erp_ar_invoices ar
    JOIN erp_customers c ON c.id = ar.customer_id
    WHERE ar.status IN ('open', 'partial', 'overdue')
    GROUP BY c.id
    ORDER BY overdue_amount DESC, balance DESC
    LIMIT 30
  `).all();
  return { reportType: "ar_aging", rows };
}

function getApAging(database: DatabaseSync) {
  const rows = database.prepare(`
    SELECT s.name AS supplier_name, COUNT(ap.id) AS invoice_count,
      ROUND(SUM(ap.amount - ap.paid_amount), 0) AS balance,
      ROUND(SUM(CASE WHEN ap.status = 'overdue' THEN ap.amount - ap.paid_amount ELSE 0 END), 0) AS overdue_amount,
      MAX(ap.due_date) AS latest_due_date
    FROM erp_ap_invoices ap
    JOIN erp_suppliers s ON s.id = ap.supplier_id
    WHERE ap.status IN ('open', 'partial', 'overdue')
    GROUP BY s.id
    ORDER BY overdue_amount DESC, balance DESC
    LIMIT 30
  `).all();
  return { reportType: "ap_aging", rows };
}

function getMarginSummary(database: DatabaseSync) {
  const rows = database.prepare(`
    SELECT i.name AS product_name, ROUND(SUM(ms.revenue), 0) AS revenue,
      ROUND(SUM(ms.standard_cost), 0) AS standard_cost,
      ROUND(SUM(ms.gross_margin), 0) AS gross_margin,
      ROUND(SUM(ms.gross_margin) * 100.0 / NULLIF(SUM(ms.revenue), 0), 1) AS gross_margin_rate,
      COUNT(DISTINCT ms.sales_order_id) AS order_count
    FROM erp_margin_snapshots ms
    JOIN erp_items i ON i.id = ms.item_id
    GROUP BY i.id
    ORDER BY gross_margin_rate ASC
  `).all();
  return { reportType: "margin_summary", rows };
}

function getMrpSuggestions(database: DatabaseSync, options: { limit: number }) {
  const rows = database.prepare(`
    SELECT r.run_no, i.item_code, i.name AS item_name, i.item_type,
      ms.demand_qty, ms.on_hand_qty, ms.incoming_qty, ms.shortage_qty,
      ms.suggested_order_qty, ms.suggestion_type, ms.suggested_due_date
    FROM erp_mrp_suggestions ms
    JOIN erp_mrp_runs r ON r.id = ms.run_id
    JOIN erp_items i ON i.id = ms.item_id
    WHERE r.id = (SELECT MAX(id) FROM erp_mrp_runs)
    ORDER BY ms.shortage_qty DESC, ms.suggested_order_qty DESC
    LIMIT ?
  `).all(Math.min(80, Math.max(1, options.limit)));
  return { reportType: "mrp_suggestions", rows };
}

function formatSalesReport(data: ReturnType<typeof getSalesSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ label: string; order_count: number; sales_amount: number; ordered_qty: number; shipped_qty: number; fulfillment_rate: number | null; overdue_count: number }>;
  return [
    "# 销售订单统计\n\n",
    localMode ? "> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n" : "",
    "| 分组 | 订单数 | 销售金额 | 订购数量 | 已发数量 | 履约率 | 逾期订单 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n",
    rows.map((row) => `| ${row.label} | ${row.order_count} | ${money(row.sales_amount)} | ${row.ordered_qty} | ${row.shipped_qty} | ${row.fulfillment_rate ?? 0}% | ${row.overdue_count} |\n`).join(""),
    "\n## 建议\n\n优先关注销售金额高且逾期订单多的客户，结合库存缺口和采购到货情况评估交付风险。\n"
  ].filter(Boolean);
}

function formatPurchaseReport(data: ReturnType<typeof getPurchaseSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ label: string; order_count: number; purchase_amount: number; ordered_qty: number; received_qty: number; receipt_rate: number | null; overdue_count: number }>;
  return [
    "# 采购订单统计\n\n",
    localMode ? "> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n" : "",
    "| 分组 | 订单数 | 采购金额 | 采购数量 | 到货数量 | 到货率 | 逾期订单 |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n",
    rows.map((row) => `| ${row.label} | ${row.order_count} | ${money(row.purchase_amount)} | ${row.ordered_qty} | ${row.received_qty} | ${row.receipt_rate ?? 0}% | ${row.overdue_count} |\n`).join(""),
    "\n## 建议\n\n优先跟进逾期采购订单和低到货率供应商，避免关键物料缺口扩大。\n"
  ].filter(Boolean);
}

function formatInventoryReport(data: ReturnType<typeof getInventoryRisk>, localMode: boolean) {
  const rows = data.rows as Array<{ item_code: string; item_name: string; stock_status: string; qty_on_hand: number; qty_reserved: number; qty_available: number; safety_stock: number; reorder_point: number }>;
  return [
    "# 库存风险分析\n\n",
    localMode ? "> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n" : "",
    "| 物料 | 状态 | 现有 | 预留 | 可用 | 安全库存 | 再订货点 |\n| --- | --- | ---: | ---: | ---: | ---: | ---: |\n",
    rows.map((row) => `| ${row.item_code} ${row.item_name} | ${stockLabel(row.stock_status)} | ${row.qty_on_hand} | ${row.qty_reserved} | ${row.qty_available} | ${row.safety_stock} | ${row.reorder_point} |\n`).join(""),
    "\n## 建议\n\n缺货和低库存物料应结合最近 MRP 建议生成采购计划；积压物料应复核需求预测和安全库存参数。\n"
  ].filter(Boolean);
}

function formatArReport(data: ReturnType<typeof getArAging>, localMode: boolean) {
  const rows = data.rows as Array<{ customer_name: string; invoice_count: number; balance: number; overdue_amount: number; latest_due_date: string }>;
  return formatAging("应收账款逾期分析", "客户", rows.map((row) => [row.customer_name, row.invoice_count, row.balance, row.overdue_amount, row.latest_due_date]), localMode);
}

function formatApReport(data: ReturnType<typeof getApAging>, localMode: boolean) {
  const rows = data.rows as Array<{ supplier_name: string; invoice_count: number; balance: number; overdue_amount: number; latest_due_date: string }>;
  return formatAging("应付账款分析", "供应商", rows.map((row) => [row.supplier_name, row.invoice_count, row.balance, row.overdue_amount, row.latest_due_date]), localMode);
}

function formatAging(title: string, label: string, rows: Array<[string, number, number, number, string]>, localMode: boolean) {
  return [
    `# ${title}\n\n`,
    localMode ? "> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n" : "",
    `| ${label} | 发票数 | 余额 | 逾期金额 | 最近到期 |\n| --- | ---: | ---: | ---: | --- |\n`,
    rows.map((row) => `| ${row[0]} | ${row[1]} | ${money(row[2])} | ${money(row[3])} | ${formatDateTime(row[4])} |\n`).join(""),
    "\n## 建议\n\n对逾期金额高的对象建立跟进优先级，必要时调整信用政策、付款节奏或采购节奏。\n"
  ].filter(Boolean);
}

function formatMarginReport(data: ReturnType<typeof getMarginSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ product_name: string; revenue: number; standard_cost: number; gross_margin: number; gross_margin_rate: number; order_count: number }>;
  return [
    "# 产品毛利分析\n\n",
    localMode ? "> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n" : "",
    "| 产品 | 订单数 | 收入 | 标准成本 | 毛利 | 毛利率 |\n| --- | ---: | ---: | ---: | ---: | ---: |\n",
    rows.map((row) => `| ${row.product_name} | ${row.order_count} | ${money(row.revenue)} | ${money(row.standard_cost)} | ${money(row.gross_margin)} | ${row.gross_margin_rate}% |\n`).join(""),
    "\n## 建议\n\n优先复核低毛利产品的报价、标准成本和采购成本，避免高销售额掩盖利润压力。\n"
  ].filter(Boolean);
}

function timeWhere(range: string, column: string) {
  if (range === "all") return { sql: "", params: [] as string[] };
  const days = range === "last_24_hours" ? 1 : range === "last_7_days" ? 7 : 30;
  return { sql: `WHERE ${column} >= ?`, params: [new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()] };
}

function parseArgs(value: string) {
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function parseJsonObject(value: string) {
  const cleaned = value.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
  try {
    return JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
    }
    return {};
  }
}

function looksLikeAgentRequest(value: string) {
  const normalized = value.toLowerCase();
  const agentWords = ["智能体", "agent", "自动", "创建", "新建", "定时", "周期", "每天", "每周", "每月", "早上", "晚上", "触发", "监控", "提醒", "由我审批", "生成草案"];
  const automationPatterns = [/当.+时.+(生成|创建|提醒|检查|建议)/, /如果.+就.+(生成|创建|提醒|检查|建议)/, /(每天|每周|每月).+(生成|检查|统计|提醒|报表)/];
  return agentWords.some((word) => normalized.includes(word)) || automationPatterns.some((pattern) => pattern.test(value));
}

function looksLikeReportRequest(value: string) {
  return ["查询", "统计", "报表", "分析", "查看", "排行", "最近"].some((word) => value.includes(word));
}

function buildLocalAgentBuilderReply(query: string) {
  const isSchedule = /(每天|每周|每月|早上|晚上|定时|周期)/.test(query);
  const isPurchase = /(采购|供应商|缺货|缺料|MRP|库存|物料|原材料)/i.test(query);
  const hasApproval = /(审批|批准|由我|草案)/.test(query);
  const hasRawMaterialScope = /(原材料|raw)/i.test(query);
  const hasSupplierRating = /(A级|A 级|rating|评级)/i.test(query);
  const shortageMatch = /(\d+)\s*天.*(缺货|缺料)|预计.*?(\d+)\s*天/i.exec(query);
  const shortageDays = Number(shortageMatch?.[1] ?? shortageMatch?.[3] ?? 0) || 7;
  const amountMatch = /(不超过|以内|上限|小于|<=?)\s*(\d+(?:\.\d+)?)\s*(万|元)?/.exec(query);
  const amountLimit = amountMatch ? Number(amountMatch[2]) * (amountMatch[3] === "万" ? 10000 : 1) : 0;
  const missing: string[] = [];
  if (!isSchedule && !/(当.+时|如果.+就|库存|MRP|订单|变化|触发)/.test(query)) {
    missing.push("这个智能体由什么触发：数据变化、定时计划，还是手动运行？");
  }
  if (!/(客户|销售|供应商|采购|物料|库存|MRP|应收|应付|毛利|BOM|原材料)/i.test(query)) {
    missing.push("它作用于 ERP 的哪个业务范围：库存/MRP、采购、销售、应收应付，还是毛利？");
  }
  if (isSchedule && !/(\d{1,2}点|\d{1,2}:\d{2}|早上|上午|下午|晚上)/.test(query)) {
    missing.push("计划任务希望在什么时间执行，例如每天早上 7 点？");
  }
  if (isPurchase && !/(金额|上限|不超过|以内|万|元)/.test(query)) {
    missing.push("如果会生成采购草案，采购金额上限是多少？");
  }
  if (isPurchase && !hasApproval) {
    missing.push("采购订单是否必须由人工审批后才生成草案？系统建议默认需要审批。");
  }

  if (missing.length) {
    return [
      "# 智能体创建意图\n\n",
      "我识别到你想创建一个 ERP 智能体，而不是做一次性报表查询。\n\n",
      "## 还需确认\n\n",
      missing.slice(0, 2).map((item) => `- ${item}\n`).join(""),
      "\n你可以直接回答这些问题，我会继续整理成智能体草案。"
    ].join("");
  }

  const trigger = isSchedule ? "schedule" : isPurchase ? "inventory_changed + mrp_updated" : "erp_data_changed";
  return [
    "# 智能体草案\n\n",
    "我识别到你想创建一个 ERP 智能体。当前先生成草案，不保存、不启动调度执行。\n\n",
    "## 默认理解\n\n",
    hasRawMaterialScope ? "- “原材料”映射为 `erp_items.item_type = 'raw'`。\n" : "",
    hasSupplierRating ? "- “A 级供应商”映射为 `erp_suppliers.rating = 'A' AND status = 'active'`。\n" : "",
    isPurchase ? `- “预计 ${shortageDays} 天内缺货”使用最近一次 MRP 的 \`shortage_qty\` 和 \`suggested_due_date\` 判断。\n` : "",
    isPurchase && amountLimit ? `- 采购金额上限为 ${money(amountLimit)}，用于约束采购草案估算金额。\n` : "",
    isPurchase ? "- 用户已要求审批，因此所有业务单据动作必须先进入待审批建议。\n\n" : "\n",
    "| 项目 | 内容 |\n| --- | --- |\n",
    `| 名称 | ${isPurchase ? "原材料短缺采购补货智能体" : "ERP 经营分析智能体"} |\n`,
    `| 触发器 | ${trigger === "schedule" ? "计划触发" : trigger} |\n`,
    `| 业务范围 | ${isPurchase ? "原材料、库存、MRP、采购、供应商" : "ERP 经营数据"} |\n`,
    `| 执行动作 | ${isPurchase ? "生成采购订单草案建议" : "生成报表或风险建议"} |\n`,
    `| 审批要求 | ${isPurchase ? "必须人工审批" : "不涉及业务单据时无需审批"} |\n\n`,
    "## 执行步骤\n\n",
    isPurchase
      ? [
          "1. 读取 `erp_items`，筛选 `item_type = 'raw'` 的原材料。\n",
          "2. 读取最近一次 `erp_mrp_suggestions`，筛选 `shortage_qty > 0` 且 `suggested_due_date` 在阈值内的候选物料。\n",
          "3. 结合 `erp_inventory_balances.qty_available`、`safety_stock`、`reorder_point`、在途采购和 BOM 展开结果计算采购缺口。\n",
          "4. 读取 `erp_suppliers`，筛选 `rating = 'A'` 且 `status = 'active'` 的候选供应商。\n",
          "5. 调用模型服务，在候选物料和候选供应商范围内选择采购优先级、供应商、数量、预计到货日期，并生成理由和风险说明。\n",
          "6. 系统校验物料、供应商、金额上限、数量上限和动作权限。\n",
          "7. 生成 AI 辅助决策建议，等待用户批准后再创建采购订单草案。\n\n"
        ].join("")
      : [
          "1. 读取 ERP 相关数据。\n",
          "2. 按用户条件筛选候选对象。\n",
          "3. 调用模型服务生成判断、理由和风险说明。\n",
          "4. 用系统规则校验范围、动作权限和审批边界。\n",
          "5. 生成可审核的结果草案。\n\n"
        ].join(""),
    "## 校验边界\n\n",
    "- AI 只能选择候选物料和候选供应商，不能编造 ID。\n",
    "- 采购订单只能生成 `draft` 草案，不能自动下达、付款或收货。\n",
    isPurchase && amountLimit ? `- 草案估算金额必须小于等于 ${money(amountLimit)}。\n` : "",
    "- 所有业务单据动作必须经用户批准。\n\n",
    "## 可继续调整\n\n",
    "- 改为每天固定时间检查\n- 限定某些原材料类别或供应商类别\n- 调整金额上限或缺货天数"
  ].join("");
}

function stringArg(value: unknown, fallback: string) {
  return typeof value === "string" ? value : fallback;
}

function numberArg(value: unknown, fallback: number) {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function formatDateTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

function money(value: number) {
  return `¥${Math.round(value).toLocaleString("zh-CN")}`;
}

function stockLabel(value: string) {
  return { normal: "正常", low: "低库存", shortage: "缺货", excess: "积压" }[value] ?? value;
}
