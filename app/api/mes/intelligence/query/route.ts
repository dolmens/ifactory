import { NextResponse } from "next/server";
import { DatabaseSync } from "node:sqlite";
import { db } from "@/lib/db";
import { getMesSnapshot } from "@/lib/mes-simulation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_call_id?: string;
  tool_calls?: Array<{
    id: string;
    type: "function";
    function: {
      name: string;
      arguments: string;
    };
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
        "你是工业数字化平台 MES 智能报表助手。你只能基于工具返回的数据生成报表，不要编造数据。MES 范围包括生产任务、工单、工序执行、排产看板、生产报工、质量检验、缺陷分布、批次追溯和现场异常；不要生成 ERP、MRP、库存、采购、销售、财务、仓储报表。输出中文 Markdown，包含统计口径、结果表格、结论和生产执行建议。"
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
  if (!assistant) {
    throw new Error("模型未返回有效响应");
  }
  messages.push(assistant);

  if (assistant.tool_calls?.length) {
    for (const toolCall of assistant.tool_calls) {
      const result = executeTool(toolCall);
      messages.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result)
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
    body: JSON.stringify({
      model,
      messages,
      stream: true
    })
  });

  if (!response.ok || !response.body) {
    throw new Error(`DeepSeek 流式响应失败：${response.status}`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) {
        continue;
      }
      const data = trimmed.slice(5).trim();
      if (data === "[DONE]") {
        return;
      }
      try {
        const parsed = JSON.parse(data) as { choices?: Array<{ delta?: { content?: string } }> };
        const content = parsed.choices?.[0]?.delta?.content;
        if (content) {
          controller.enqueue(encoder.encode(content));
        }
      } catch {
        // Ignore partial or non-JSON stream lines.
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

  if (!response.ok) {
    throw new Error(`DeepSeek 请求失败：${response.status}`);
  }

  return response.json();
}

async function streamLocalReport(query: string, controller: ReadableStreamDefaultController<Uint8Array>) {
  const database = db();
  getMesSnapshot(database);
  const normalized = query.toLowerCase();
  const chunks = normalized.includes("质量") || normalized.includes("不良") || normalized.includes("缺陷") || normalized.includes("合格率")
    ? formatQualitySummary(getQualitySummary(database, { timeRange: "last_30_days", groupBy: "operation" }), true)
    : normalized.includes("报工") || normalized.includes("产量") || normalized.includes("完成")
      ? formatProductionSummary(getProductionReportSummary(database, { timeRange: "last_30_days", groupBy: "day" }), true)
      : normalized.includes("排产") || normalized.includes("工位")
        ? formatScheduleSummary(getScheduleSummary(database, { timeRange: "last_7_days", groupBy: "equipment" }), true)
        : normalized.includes("批次") || normalized.includes("追溯")
          ? formatTraceability(getTraceabilityDetails(database, { limit: 30 }), true)
          : normalized.includes("异常")
            ? formatExecutionEvents(getExecutionEvents(database, { timeRange: "last_30_days", status: "all", limit: 30 }), true)
            : formatTaskProgress(getTaskProgress(database, { timeRange: "last_30_days" }), true);

  for (const chunk of chunks) {
    controller.enqueue(encoder.encode(chunk));
    await new Promise((resolve) => setTimeout(resolve, 35));
  }
}

function toolSchemas() {
  return [
    {
      type: "function",
      function: {
        name: "get_task_progress",
        description: "查询 MES 生产任务进度、状态、计划数量、完成数量和良率。",
        parameters: {
          type: "object",
          properties: {
            timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
            status: { type: "string", enum: ["all", "scheduled", "running", "paused", "completed", "delayed", "abnormal"] }
          },
          required: ["timeRange"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_work_order_status",
        description: "查询 MES 工单状态、当前工序、计划数量、完成数量和进度。",
        parameters: {
          type: "object",
          properties: {
            status: { type: "string", enum: ["all", "waiting", "running", "paused", "completed", "delayed", "abnormal"] },
            limit: { type: "number" }
          }
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_operation_execution_summary",
        description: "统计 MES 工序执行情况，可按工序、设备或状态分组。",
        parameters: {
          type: "object",
          properties: {
            groupBy: { type: "string", enum: ["operation", "equipment", "status"] }
          },
          required: ["groupBy"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_production_report_summary",
        description: "统计 MES 生产报工数量、良品、不良和良率。",
        parameters: {
          type: "object",
          properties: {
            timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
            groupBy: { type: "string", enum: ["day", "product", "operation"] }
          },
          required: ["timeRange", "groupBy"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_quality_summary",
        description: "统计 MES 质量检验、缺陷数量和不合格分布。",
        parameters: {
          type: "object",
          properties: {
            timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
            groupBy: { type: "string", enum: ["product", "operation", "defect", "result"] }
          },
          required: ["timeRange", "groupBy"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_traceability_details",
        description: "查询 MES 批次追溯链路，可指定批次号或工单号。",
        parameters: {
          type: "object",
          properties: {
            lotNo: { type: "string" },
            workOrderNo: { type: "string" },
            limit: { type: "number" }
          }
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_schedule_summary",
        description: "统计 MES 排产看板状态，可按设备或状态分组。",
        parameters: {
          type: "object",
          properties: {
            timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
            groupBy: { type: "string", enum: ["equipment", "status"] }
          },
          required: ["timeRange", "groupBy"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_execution_events",
        description: "查询 MES 现场异常事件。",
        parameters: {
          type: "object",
          properties: {
            timeRange: { type: "string", enum: ["last_24_hours", "last_7_days", "last_30_days", "all"] },
            status: { type: "string", enum: ["all", "open", "closed"] },
            limit: { type: "number" }
          },
          required: ["timeRange"]
        }
      }
    }
  ];
}

function executeTool(toolCall: ToolCall) {
  const args = parseArgs(toolCall.function.arguments);
  const database = db();
  getMesSnapshot(database);

  switch (toolCall.function.name) {
    case "get_task_progress":
      return getTaskProgress(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        status: stringArg(args.status, "all")
      });
    case "get_work_order_status":
      return getWorkOrderStatus(database, {
        status: stringArg(args.status, "all"),
        limit: numberArg(args.limit, 40)
      });
    case "get_operation_execution_summary":
      return getOperationExecutionSummary(database, { groupBy: stringArg(args.groupBy, "operation") });
    case "get_production_report_summary":
      return getProductionReportSummary(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        groupBy: stringArg(args.groupBy, "day")
      });
    case "get_quality_summary":
      return getQualitySummary(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        groupBy: stringArg(args.groupBy, "operation")
      });
    case "get_traceability_details":
      return getTraceabilityDetails(database, {
        lotNo: typeof args.lotNo === "string" ? args.lotNo : undefined,
        workOrderNo: typeof args.workOrderNo === "string" ? args.workOrderNo : undefined,
        limit: numberArg(args.limit, 40)
      });
    case "get_schedule_summary":
      return getScheduleSummary(database, {
        timeRange: stringArg(args.timeRange, "last_7_days"),
        groupBy: stringArg(args.groupBy, "equipment")
      });
    case "get_execution_events":
      return getExecutionEvents(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        status: stringArg(args.status, "all"),
        limit: numberArg(args.limit, 40)
      });
    default:
      return { error: `未知工具：${toolCall.function.name}` };
  }
}

function getTaskProgress(database: DatabaseSync, options: { timeRange: string; status?: string }) {
  const where = timeWhere(options.timeRange, "t.planned_start_at");
  const params = [...where.params];
  const statusSql = options.status && options.status !== "all" ? `${where.sql ? " AND" : "WHERE"} t.status = ?` : "";
  if (options.status && options.status !== "all") params.push(options.status);

  const rows = database
    .prepare(
      `
      SELECT t.task_no, p.name AS product_name, t.priority, t.status,
        t.planned_qty, t.completed_qty, t.good_qty, t.bad_qty,
        ROUND(t.completed_qty * 100.0 / NULLIF(t.planned_qty, 0), 1) AS progress_percent,
        ROUND(t.good_qty * 100.0 / NULLIF(t.completed_qty, 0), 1) AS yield_rate,
        t.planned_start_at, t.planned_end_at
      FROM mes_production_tasks t
      JOIN mes_products p ON p.id = t.product_id
      ${where.sql}
      ${statusSql}
      ORDER BY
        CASE t.status WHEN 'running' THEN 1 WHEN 'delayed' THEN 2 WHEN 'abnormal' THEN 3 WHEN 'scheduled' THEN 4 ELSE 5 END,
        t.priority,
        t.planned_start_at DESC
      LIMIT 40
    `
    )
    .all(...params);
  return { reportType: "task_progress", timeRange: options.timeRange, status: options.status ?? "all", rows };
}

function getWorkOrderStatus(database: DatabaseSync, options: { status?: string; limit: number }) {
  const statusSql = options.status && options.status !== "all" ? "WHERE w.status = ?" : "";
  const params = options.status && options.status !== "all" ? [options.status] : [];
  const rows = database
    .prepare(
      `
      SELECT w.work_order_no, t.task_no, p.name AS product_name, w.status,
        ro.name AS current_operation_name, w.planned_qty, w.completed_qty, w.good_qty, w.bad_qty,
        ROUND(w.progress_percent, 1) AS progress_percent, w.planned_end_at
      FROM mes_work_orders w
      JOIN mes_production_tasks t ON t.id = w.task_id
      JOIN mes_products p ON p.id = w.product_id
      LEFT JOIN mes_route_operations ro ON ro.id = w.current_operation_id
      ${statusSql}
      ORDER BY
        CASE w.status WHEN 'running' THEN 1 WHEN 'delayed' THEN 2 WHEN 'abnormal' THEN 3 WHEN 'paused' THEN 4 WHEN 'waiting' THEN 5 ELSE 6 END,
        w.planned_start_at DESC
      LIMIT ?
    `
    )
    .all(...params, Math.min(100, Math.max(1, options.limit)));
  return { reportType: "work_order_status", status: options.status ?? "all", rows };
}

function getOperationExecutionSummary(database: DatabaseSync, options: { groupBy: string }) {
  const groupExpr =
    options.groupBy === "equipment"
      ? "e.equipment_label"
      : options.groupBy === "status"
        ? "e.status"
        : "o.name";
  const rows = database
    .prepare(
      `
      SELECT ${groupExpr} AS label,
        COUNT(*) AS operation_count,
        SUM(CASE WHEN e.status = 'running' THEN 1 ELSE 0 END) AS running_count,
        SUM(CASE WHEN e.status IN ('paused', 'abnormal') THEN 1 ELSE 0 END) AS abnormal_count,
        SUM(e.planned_qty - e.completed_qty) AS remaining_qty,
        ROUND(AVG(e.progress_percent), 1) AS avg_progress,
        ROUND(AVG(e.actual_cycle_seconds), 1) AS avg_cycle_seconds
      FROM mes_operation_executions e
      JOIN mes_route_operations o ON o.id = e.operation_id
      GROUP BY ${groupExpr}
      ORDER BY remaining_qty DESC, abnormal_count DESC
      LIMIT 30
    `
    )
    .all();
  return { reportType: "operation_execution_summary", groupBy: options.groupBy, rows };
}

function getProductionReportSummary(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "r.reported_at");
  const groupExpr =
    options.groupBy === "product"
      ? "p.name"
      : options.groupBy === "operation"
        ? "o.name"
        : "strftime('%Y-%m-%d', r.reported_at)";
  const rows = database
    .prepare(
      `
      SELECT ${groupExpr} AS label,
        SUM(r.reported_qty) AS reported_qty,
        SUM(r.good_qty) AS good_qty,
        SUM(r.bad_qty) AS bad_qty,
        ROUND(SUM(r.good_qty) * 100.0 / NULLIF(SUM(r.reported_qty), 0), 1) AS yield_rate,
        MAX(r.reported_at) AS last_report_at
      FROM mes_production_reports r
      JOIN mes_work_orders w ON w.id = r.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = r.operation_id
      ${where.sql}
      GROUP BY ${groupExpr}
      ORDER BY MAX(r.reported_at) DESC
      LIMIT 40
    `
    )
    .all(...where.params);
  return { reportType: "production_report_summary", timeRange: options.timeRange, groupBy: options.groupBy, rows };
}

function getQualitySummary(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "q.inspected_at");
  const groupExpr =
    options.groupBy === "product"
      ? "p.name"
      : options.groupBy === "defect"
        ? "COALESCE(d.defect_type, '无缺陷')"
        : options.groupBy === "result"
          ? "q.result"
          : "o.name";
  const rows = database
    .prepare(
      `
      SELECT ${groupExpr} AS label,
        COUNT(DISTINCT q.id) AS inspection_count,
        SUM(q.sample_qty) AS sample_qty,
        SUM(q.fail_qty) AS fail_qty,
        COALESCE(SUM(d.defect_qty), 0) AS defect_qty,
        ROUND((SUM(q.sample_qty) - SUM(q.fail_qty)) * 100.0 / NULLIF(SUM(q.sample_qty), 0), 1) AS sample_pass_rate,
        MAX(q.inspected_at) AS last_inspected_at
      FROM mes_quality_inspections q
      JOIN mes_work_orders w ON w.id = q.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = q.operation_id
      LEFT JOIN mes_quality_defects d ON d.inspection_id = q.id
      ${where.sql}
      GROUP BY ${groupExpr}
      ORDER BY defect_qty DESC, fail_qty DESC
      LIMIT 30
    `
    )
    .all(...where.params);
  return { reportType: "quality_summary", timeRange: options.timeRange, groupBy: options.groupBy, rows };
}

function getTraceabilityDetails(database: DatabaseSync, options: { lotNo?: string; workOrderNo?: string; limit: number }) {
  const params: Array<string | number> = [];
  const filters: string[] = [];
  if (options.lotNo) {
    filters.push("tr.lot_no = ?");
    params.push(options.lotNo);
  }
  if (options.workOrderNo) {
    filters.push("w.work_order_no = ?");
    params.push(options.workOrderNo);
  }
  const where = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const rows = database
    .prepare(
      `
      SELECT tr.lot_no, w.work_order_no, p.name AS product_name, o.op_no, o.name AS operation_name,
        tr.sequence_no, tr.equipment_label, u.name AS operator_name,
        tr.input_qty, tr.output_qty, tr.good_qty, tr.bad_qty, tr.quality_result,
        tr.started_at, tr.ended_at
      FROM mes_traceability_records tr
      JOIN mes_work_orders w ON w.id = tr.work_order_id
      JOIN mes_products p ON p.id = w.product_id
      JOIN mes_route_operations o ON o.id = tr.operation_id
      LEFT JOIN mes_operators u ON u.id = tr.operator_id
      ${where}
      ORDER BY tr.lot_no DESC, tr.sequence_no
      LIMIT ?
    `
    )
    .all(...params, Math.min(120, Math.max(1, options.limit)));
  return { reportType: "traceability_details", lotNo: options.lotNo, workOrderNo: options.workOrderNo, rows };
}

function getScheduleSummary(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "s.planned_start_at");
  const groupExpr = options.groupBy === "status" ? "s.status" : "s.equipment_label";
  const rows = database
    .prepare(
      `
      SELECT ${groupExpr} AS label,
        COUNT(*) AS schedule_count,
        SUM(CASE WHEN s.status = 'running' THEN 1 ELSE 0 END) AS running_count,
        SUM(CASE WHEN s.status IN ('delayed', 'interrupted') THEN 1 ELSE 0 END) AS risk_count,
        ROUND(AVG(s.progress_percent), 1) AS avg_progress,
        MIN(s.planned_start_at) AS first_start_at,
        MAX(s.planned_end_at) AS last_end_at
      FROM mes_schedule_tasks s
      ${where.sql}
      GROUP BY ${groupExpr}
      ORDER BY risk_count DESC, schedule_count DESC
      LIMIT 30
    `
    )
    .all(...where.params);
  return { reportType: "schedule_summary", timeRange: options.timeRange, groupBy: options.groupBy, rows };
}

function getExecutionEvents(database: DatabaseSync, options: { timeRange: string; status?: string; limit: number }) {
  const where = timeWhere(options.timeRange, "ev.occurred_at");
  const params = [...where.params];
  const statusSql = options.status && options.status !== "all" ? `${where.sql ? " AND" : "WHERE"} ev.status = ?` : "";
  if (options.status && options.status !== "all") params.push(options.status);
  const rows = database
    .prepare(
      `
      SELECT ev.event_no, w.work_order_no, o.name AS operation_name, ev.event_type, ev.severity, ev.status,
        ev.message, ev.occurred_at, ev.resolved_at
      FROM mes_execution_events ev
      JOIN mes_work_orders w ON w.id = ev.work_order_id
      JOIN mes_route_operations o ON o.id = ev.operation_id
      ${where.sql}
      ${statusSql}
      ORDER BY CASE ev.status WHEN 'open' THEN 1 ELSE 2 END, ev.occurred_at DESC
      LIMIT ?
    `
    )
    .all(...params, Math.min(100, Math.max(1, options.limit)));
  return { reportType: "execution_events", timeRange: options.timeRange, status: options.status ?? "all", rows };
}

function formatTaskProgress(data: ReturnType<typeof getTaskProgress>, localMode: boolean) {
  const rows = data.rows as Array<{ task_no: string; product_name: string; status: string; planned_qty: number; completed_qty: number; progress_percent: number | null; yield_rate: number | null }>;
  return [
    `# 生产任务进度简报\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `## 统计口径\n\n- 时间范围：最近 30 天\n- 数据来源：mes_production_tasks、mes_products\n\n`,
    `| 任务 | 零件 | 状态 | 计划数量 | 完成数量 | 进度 | 良率 |\n| --- | --- | --- | ---: | ---: | ---: | ---: |\n`,
    rows.length
      ? rows.map((row) => `| ${row.task_no} | ${row.product_name} | ${statusLabel(row.status)} | ${row.planned_qty} | ${row.completed_qty} | ${row.progress_percent ?? 0}% | ${row.yield_rate ?? 100}% |\n`).join("")
      : `| 无任务 | - | - | 0 | 0 | 0% | - |\n`,
    `\n## 建议\n\n优先关注运行中但进度低于计划节奏的任务，并结合工序执行与排产看板判断卡点。\n`
  ].filter(Boolean);
}

function formatProductionSummary(data: ReturnType<typeof getProductionReportSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ label: string; reported_qty: number; good_qty: number; bad_qty: number; yield_rate: number | null; last_report_at: string }>;
  return [
    `# 生产报工统计\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 分组 | 报工数量 | 良品 | 不良 | 良率 | 最近报工 |\n| --- | ---: | ---: | ---: | ---: | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${row.label} | ${row.reported_qty} | ${row.good_qty} | ${row.bad_qty} | ${row.yield_rate ?? 100}% | ${formatDateTime(row.last_report_at)} |\n`).join("")
      : `| 无报工 | 0 | 0 | 0 | - | - |\n`,
    `\n## 结论\n\n报工数据可用于观察产出节奏和不良波动。若某天或某工序不良数量偏高，应下钻质量检验和缺陷分布。\n`
  ].filter(Boolean);
}

function formatQualitySummary(data: ReturnType<typeof getQualitySummary>, localMode: boolean) {
  const rows = data.rows as Array<{ label: string; inspection_count: number; sample_qty: number; fail_qty: number; defect_qty: number; sample_pass_rate: number | null; last_inspected_at: string }>;
  return [
    `# 质量检验与缺陷统计\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 分组 | 检验次数 | 抽检数量 | 不合格样本 | 缺陷数量 | 抽检合格率 | 最近检验 |\n| --- | ---: | ---: | ---: | ---: | ---: | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${row.label} | ${row.inspection_count} | ${row.sample_qty} | ${row.fail_qty} | ${row.defect_qty} | ${row.sample_pass_rate ?? 100}% | ${formatDateTime(row.last_inspected_at)} |\n`).join("")
      : `| 无检验 | 0 | 0 | 0 | 0 | - | - |\n`,
    `\n## 建议\n\n缺陷数量高的工序应优先复核工艺参数、刀具状态、夹具定位和检验规则。\n`
  ].filter(Boolean);
}

function formatScheduleSummary(data: ReturnType<typeof getScheduleSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ label: string; schedule_count: number; running_count: number; risk_count: number; avg_progress: number | null; first_start_at: string; last_end_at: string }>;
  return [
    `# 排产看板统计\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 分组 | 排产项 | 运行中 | 风险项 | 平均进度 | 时间范围 |\n| --- | ---: | ---: | ---: | ---: | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${row.label} | ${row.schedule_count} | ${row.running_count} | ${row.risk_count} | ${row.avg_progress ?? 0}% | ${formatDateTime(row.first_start_at)} - ${formatDateTime(row.last_end_at)} |\n`).join("")
      : `| 无排产 | 0 | 0 | 0 | 0% | - |\n`,
    `\n## 建议\n\n排产项集中的工位可能形成现场拥堵，应结合工序 WIP 和工单优先级调整执行顺序。\n`
  ].filter(Boolean);
}

function formatTraceability(data: ReturnType<typeof getTraceabilityDetails>, localMode: boolean) {
  const rows = data.rows as Array<{ lot_no: string; work_order_no: string; product_name: string; op_no: string; operation_name: string; equipment_label: string; operator_name: string | null; good_qty: number; bad_qty: number; quality_result: string }>;
  return [
    `# 批次追溯查询\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 批次 | 工单 | 零件 | 工序 | 设备/工位 | 操作员 | 良品/不良 | 质量结果 |\n| --- | --- | --- | --- | --- | --- | ---: | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${row.lot_no} | ${row.work_order_no} | ${row.product_name} | ${row.op_no} ${row.operation_name} | ${row.equipment_label} | ${row.operator_name ?? "-"} | ${row.good_qty}/${row.bad_qty} | ${qualityResultLabel(row.quality_result)} |\n`).join("")
      : `| 无记录 | - | - | - | - | - | - | - |\n`,
    `\n## 结论\n\n追溯链路用于查看批次经过的工序、设备、人员和质量结果，不表达库存位置或成本。\n`
  ].filter(Boolean);
}

function formatExecutionEvents(data: ReturnType<typeof getExecutionEvents>, localMode: boolean) {
  const rows = data.rows as Array<{ event_no: string; work_order_no: string; operation_name: string; event_type: string; severity: string; status: string; message: string; occurred_at: string }>;
  return [
    `# 现场异常事件\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 事件 | 工单 | 工序 | 类型 | 等级 | 状态 | 时间 |\n| --- | --- | --- | --- | --- | --- | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${row.event_no} | ${row.work_order_no} | ${row.operation_name} | ${eventTypeLabel(row.event_type)} | ${severityLabel(row.severity)} | ${row.status === "open" ? "打开" : "关闭"} | ${formatDateTime(row.occurred_at)} |\n`).join("")
      : `| 无异常 | - | - | - | - | - | - |\n`,
    `\n## 建议\n\n打开状态的异常应优先处理；关闭异常可用于复盘高频问题和制定工序改善动作。\n`
  ].filter(Boolean);
}

function timeWhere(range: string, column: string) {
  if (range === "all") {
    return { sql: "", params: [] as string[] };
  }

  const days = range === "last_24_hours" ? 1 : range === "last_7_days" ? 7 : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  return { sql: `WHERE ${column} >= ?`, params: [since] };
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
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function statusLabel(value: string) {
  return {
    scheduled: "已排产",
    waiting: "待执行",
    running: "运行",
    paused: "暂停",
    completed: "完成",
    delayed: "延误",
    abnormal: "异常"
  }[value] ?? value;
}

function qualityResultLabel(value: string) {
  return { pass: "合格", fail: "不合格", pending: "待判定", conditional_accept: "让步接收" }[value] ?? value;
}

function eventTypeLabel(value: string) {
  return {
    quality_hold: "质量冻结",
    process_pause: "过程暂停",
    rework_required: "返修",
    equipment_unavailable: "设备不可用",
    schedule_delay: "排产延误"
  }[value] ?? value;
}

function severityLabel(value: string) {
  return { info: "提示", warning: "警告", critical: "严重" }[value] ?? value;
}
