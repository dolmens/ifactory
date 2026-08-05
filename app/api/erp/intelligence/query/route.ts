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

const encoder = new TextEncoder();

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { query?: string };
  const query = body.query?.trim();

  if (!query) {
    return NextResponse.json({ ok: false, message: "查询内容不能为空" }, { status: 400 });
  }

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        if (process.env.DEEPSEEK_API_KEY) {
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

async function streamDeepSeekReport(query: string, controller: ReadableStreamDefaultController<Uint8Array>) {
  const model = process.env.DEEPSEEK_MODEL || "deepseek-v4-flash";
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
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`DeepSeek 请求失败：${response.status}`);
  return response.json();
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
