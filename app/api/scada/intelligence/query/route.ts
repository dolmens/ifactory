import { NextResponse } from "next/server";
import { DatabaseSync } from "node:sqlite";
import { db } from "@/lib/db";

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
        "你是工业数字化平台 SCADA 智能报表助手。你只能基于工具返回的数据生成报表，不要编造数据。SCADA 范围包括设备状态、点位趋势、报警、控制动作和自动控制规则；不要生成 OEE、工单、班次、产量、质量追溯等 MES 报表。输出中文 Markdown，包含统计口径、结果表格、结论和建议。"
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
  const normalized = query.toLowerCase();
  const chunks = normalized.includes("报警")
    ? formatAlarmStatistics(getAlarmStatistics(database, { timeRange: "last_30_days", groupBy: "device" }), true)
    : normalized.includes("控制") || normalized.includes("规则")
      ? formatControlSummary(getControlActionSummary(database, { timeRange: "last_30_days" }), true)
      : formatDeviceStatus(getDeviceStatus(database), true);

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
        name: "get_alarm_statistics",
        description: "统计 SCADA 报警次数，可按设备或报警类型分组。",
        parameters: {
          type: "object",
          properties: {
            timeRange: {
              type: "string",
              enum: ["last_24_hours", "last_7_days", "last_30_days", "all"],
              description: "统计时间范围"
            },
            groupBy: {
              type: "string",
              enum: ["device", "alarm_code", "severity"],
              description: "分组方式"
            }
          },
          required: ["timeRange", "groupBy"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_alarm_details",
        description: "查询 SCADA 报警明细。",
        parameters: {
          type: "object",
          properties: {
            timeRange: {
              type: "string",
              enum: ["last_24_hours", "last_7_days", "last_30_days", "all"]
            },
            deviceId: { type: "string" },
            limit: { type: "number" }
          },
          required: ["timeRange"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_device_status",
        description: "获取当前设备运行状态、模式、健康度和速度。",
        parameters: {
          type: "object",
          properties: {
            area: { type: "string" }
          }
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_control_action_summary",
        description: "统计手动控制和自动规则动作。",
        parameters: {
          type: "object",
          properties: {
            timeRange: {
              type: "string",
              enum: ["last_24_hours", "last_7_days", "last_30_days", "all"]
            }
          },
          required: ["timeRange"]
        }
      }
    },
    {
      type: "function",
      function: {
        name: "get_tag_trend_summary",
        description: "查询关键点位趋势摘要。",
        parameters: {
          type: "object",
          properties: {
            tagId: { type: "string" },
            timeRange: {
              type: "string",
              enum: ["last_24_hours", "last_7_days", "last_30_days", "all"]
            }
          },
          required: ["tagId", "timeRange"]
        }
      }
    }
  ];
}

function executeTool(toolCall: ToolCall) {
  const args = parseArgs(toolCall.function.arguments);
  const database = db();

  switch (toolCall.function.name) {
    case "get_alarm_statistics":
      return getAlarmStatistics(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        groupBy: stringArg(args.groupBy, "device")
      });
    case "get_alarm_details":
      return getAlarmDetails(database, {
        timeRange: stringArg(args.timeRange, "last_30_days"),
        deviceId: typeof args.deviceId === "string" ? args.deviceId : undefined,
        limit: numberArg(args.limit, 30)
      });
    case "get_device_status":
      return getDeviceStatus(database, typeof args.area === "string" ? args.area : undefined);
    case "get_control_action_summary":
      return getControlActionSummary(database, { timeRange: stringArg(args.timeRange, "last_30_days") });
    case "get_tag_trend_summary":
      return getTagTrendSummary(database, {
        tagId: stringArg(args.tagId, "mill-spindle-load"),
        timeRange: stringArg(args.timeRange, "last_24_hours")
      });
    default:
      return { error: `未知工具：${toolCall.function.name}` };
  }
}

function getAlarmStatistics(database: DatabaseSync, options: { timeRange: string; groupBy: string }) {
  const where = timeWhere(options.timeRange, "alarms.triggered_at");
  const groupExpr =
    options.groupBy === "alarm_code"
      ? "alarms.alarm_code"
      : options.groupBy === "severity"
        ? "alarms.severity"
        : "alarms.device_id";
  const labelExpr =
    options.groupBy === "device"
      ? "devices.name"
      : options.groupBy === "alarm_code"
        ? "alarms.title"
        : "alarms.severity";

  const rows = database
    .prepare(
      `
      SELECT
        ${groupExpr} AS group_key,
        ${labelExpr} AS label,
        COUNT(*) AS alarm_count,
        SUM(CASE WHEN alarms.severity IN ('critical', 'emergency') THEN 1 ELSE 0 END) AS serious_count,
        MAX(alarms.triggered_at) AS last_alarm_at
      FROM alarms
      JOIN devices ON devices.id = alarms.device_id
      ${where.sql}
      GROUP BY ${groupExpr}, ${labelExpr}
      ORDER BY alarm_count DESC, serious_count DESC
      LIMIT 20
    `
    )
    .all(...where.params);

  return {
    reportType: "alarm_statistics",
    timeRange: options.timeRange,
    groupBy: options.groupBy,
    rows
  };
}

function getAlarmDetails(database: DatabaseSync, options: { timeRange: string; deviceId?: string; limit: number }) {
  const where = timeWhere(options.timeRange, "alarms.triggered_at");
  const params = [...where.params];
  const deviceSql = options.deviceId ? " AND alarms.device_id = ?" : "";
  if (options.deviceId) {
    params.push(options.deviceId);
  }

  const rows = database
    .prepare(
      `
      SELECT devices.name AS device_name, alarms.alarm_code, alarms.title, alarms.severity, alarms.status,
        alarms.value, alarms.threshold, alarms.triggered_at, alarms.acknowledged_at, alarms.cleared_at
      FROM alarms
      JOIN devices ON devices.id = alarms.device_id
      ${where.sql}
      ${deviceSql}
      ORDER BY alarms.triggered_at DESC
      LIMIT ?
    `
    )
    .all(...params, Math.min(100, Math.max(1, options.limit)));

  return { reportType: "alarm_details", timeRange: options.timeRange, deviceId: options.deviceId, rows };
}

function getDeviceStatus(database: DatabaseSync, area?: string) {
  const rows = area
    ? database.prepare("SELECT * FROM devices WHERE area = ? ORDER BY process_stage, name").all(area)
    : database.prepare("SELECT * FROM devices ORDER BY area, process_stage, name").all();
  return { reportType: "device_status", area: area ?? "all", rows };
}

function getControlActionSummary(database: DatabaseSync, options: { timeRange: string }) {
  const where = timeWhere(options.timeRange, "control_actions.created_at");
  const rows = database
    .prepare(
      `
      SELECT control_actions.source, control_actions.action_type, devices.name AS device_name,
        COUNT(*) AS action_count, MAX(control_actions.created_at) AS last_action_at
      FROM control_actions
      JOIN devices ON devices.id = control_actions.device_id
      ${where.sql}
      GROUP BY control_actions.source, control_actions.action_type, devices.name
      ORDER BY action_count DESC
      LIMIT 30
    `
    )
    .all(...where.params);
  return { reportType: "control_action_summary", timeRange: options.timeRange, rows };
}

function getTagTrendSummary(database: DatabaseSync, options: { tagId: string; timeRange: string }) {
  const where = timeWhere(options.timeRange, "tag_readings.recorded_at");
  const rows = database
    .prepare(
      `
      SELECT tags.name, tags.unit,
        MIN(tag_readings.value) AS min_value,
        MAX(tag_readings.value) AS max_value,
        AVG(tag_readings.value) AS avg_value,
        COUNT(*) AS sample_count,
        MIN(tag_readings.recorded_at) AS first_at,
        MAX(tag_readings.recorded_at) AS last_at
      FROM tag_readings
      JOIN tags ON tags.id = tag_readings.tag_id
      ${where.sql} AND tag_readings.tag_id = ?
      GROUP BY tags.name, tags.unit
    `
    )
    .all(...where.params, options.tagId);
  return { reportType: "tag_trend_summary", timeRange: options.timeRange, tagId: options.tagId, rows };
}

function formatAlarmStatistics(data: ReturnType<typeof getAlarmStatistics>, localMode: boolean) {
  const rows = data.rows as Array<{
    label: string;
    alarm_count: number;
    serious_count: number;
    last_alarm_at: string | null;
  }>;

  return [
    `# 最近一个月设备报警次数统计\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `## 统计口径\n\n- 时间范围：最近 30 天\n- 数据来源：alarms、devices\n- 分组方式：设备\n\n`,
    `## 统计结果\n\n| 设备 | 报警次数 | 严重/紧急 | 最近报警时间 |\n| --- | ---: | ---: | --- |\n`,
    rows.length
      ? rows
          .map(
            (row) =>
              `| ${row.label} | ${row.alarm_count} | ${row.serious_count} | ${row.last_alarm_at ? formatDateTime(row.last_alarm_at) : "-"} |\n`
          )
          .join("")
      : `| 无报警记录 | 0 | 0 | - |\n`,
    `\n## 结论\n\n`,
    rows.length
      ? `报警主要集中在 ${rows[0].label}，最近一次报警时间为 ${rows[0].last_alarm_at ? formatDateTime(rows[0].last_alarm_at) : "-"}。建议优先结合报警类型、设备状态和相关点位趋势排查重复报警原因。\n`
      : `最近 30 天没有报警记录，当前报警风险较低。\n`
  ].filter(Boolean);
}

function formatControlSummary(data: ReturnType<typeof getControlActionSummary>, localMode: boolean) {
  const rows = data.rows as Array<{ source: string; action_type: string; device_name: string; action_count: number; last_action_at: string }>;
  return [
    `# 最近一个月控制动作统计\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `| 来源 | 动作 | 设备 | 次数 | 最近时间 |\n| --- | --- | --- | ---: | --- |\n`,
    rows.length
      ? rows.map((row) => `| ${sourceLabel(row.source)} | ${row.action_type} | ${row.device_name} | ${row.action_count} | ${formatDateTime(row.last_action_at)} |\n`).join("")
      : `| - | - | 无控制动作 | 0 | - |\n`,
    `\n## 结论\n\n控制动作可用于判断人工干预和自动规则接管频率。若手动动作集中在关键设备，建议检查设备是否长期脱离自动控制。\n`
  ].filter(Boolean);
}

function formatDeviceStatus(data: ReturnType<typeof getDeviceStatus>, localMode: boolean) {
  const rows = data.rows as Array<{
    name: string;
    area: string;
    actual_state: string;
    mode: string;
    health_score: number;
    current_speed_percent: number;
  }>;
  const stopped = rows.filter((row) => row.actual_state !== "running");
  return [
    `# 当前设备运行状态简报\n\n`,
    localMode ? `> 当前未配置 DeepSeek API Key，以下为本地受控查询生成的报表。\n\n` : "",
    `## 总览\n\n- 设备总数：${rows.length}\n- 非运行设备：${stopped.length}\n- 手动模式设备：${rows.filter((row) => row.mode === "manual").length}\n\n`,
    `## 非运行设备\n\n| 设备 | 区域 | 状态 | 模式 | 健康度 |\n| --- | --- | --- | --- | ---: |\n`,
    stopped.length
      ? stopped.map((row) => `| ${row.name} | ${row.area} | ${row.actual_state} | ${row.mode} | ${row.health_score.toFixed(1)} |\n`).join("")
      : `| 无 | - | - | - | - |\n`,
    `\n## 建议\n\n优先检查非运行且处于主工艺路径的设备；若设备处于手动模式，确认是否需要恢复自动控制。\n`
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

function sourceLabel(value: string) {
  return { manual: "手动", rule: "规则", system: "系统" }[value] ?? value;
}
