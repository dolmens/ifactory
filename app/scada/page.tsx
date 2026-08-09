"use client";

import { useEffect, useMemo, useState } from "react";
import ThemeToggle from "@/app/theme-toggle";
import type { Alarm, ControlRule, Device, Snapshot, Tag } from "@/lib/types";

type View = "overview" | "process" | "devices" | "alarms" | "rules" | "trends" | "intelligence";

const views: Array<[View, string]> = [
  ["overview", "总览"],
  ["process", "工艺流程"],
  ["devices", "设备"],
  ["alarms", "报警"],
  ["rules", "控制规则"],
  ["trends", "趋势"],
  ["intelligence", "智能"]
];

const faultControls = [
  { code: "coolant_low", title: "冷却液低液位", target: "中央冷却液箱", hint: "限制 CNC 启动" },
  { code: "spindle_hot", title: "主轴温度过高", target: "加工中心主轴", hint: "启动冷却风机" },
  { code: "hydraulic_low", title: "液压压力不足", target: "液压站", hint: "保护停机" },
  { code: "air_high", title: "气源压力偏高", target: "空压机", hint: "打开泄压阀" },
  { code: "chip_block", title: "排屑机堵转", target: "1# 排屑机", hint: "紧急停机" },
  { code: "furnace_over", title: "热处理炉超温", target: "热处理炉", hint: "停止加热" },
  { code: "spindle_vibration", title: "主轴振动偏高", target: "1# CNC 车床", hint: "振动报警" }
];

export default function ScadaPage() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [view, setView] = useState<View>("overview");
  const [busy, setBusy] = useState<string | null>(null);

  async function refresh() {
    const response = await fetch("/api/scada/overview", { cache: "no-store" });
    setSnapshot(await response.json());
  }

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 1000);
    return () => window.clearInterval(timer);
  }, []);

  async function command(deviceId: string, commandValue: "run" | "stop") {
    setBusy(deviceId);
    await fetch(`/api/scada/devices/${deviceId}/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: commandValue })
    });
    await refresh();
    setBusy(null);
  }

  async function speed(deviceId: string, targetSpeedPercent: number) {
    setBusy(deviceId);
    await fetch(`/api/scada/devices/${deviceId}/speed`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ targetSpeedPercent })
    });
    await refresh();
    setBusy(null);
  }

  async function ack(alarmId: number) {
    await fetch(`/api/scada/alarms/${alarmId}/ack`, { method: "POST" });
    await refresh();
  }

  async function toggleRule(ruleId: string) {
    await fetch(`/api/scada/rules/${ruleId}/toggle`, { method: "POST" });
    await refresh();
  }

  async function injectFault(code: string, action: "inject" | "clear" | "clear_all") {
    const busyKey = action === "clear_all" ? "fault-all" : `fault-${code}`;
    setBusy(busyKey);
    await fetch("/api/scada/faults", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, action })
    });
    await refresh();
    setBusy(null);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">金属件加工车间</div>
          <h1>工业数字化平台</h1>
        </div>
        <nav className="module-nav" aria-label="一级模块">
          <a className="module-pill" href="/slides">演示文档</a>
          <a className="module-pill active" href="/scada">SCADA</a>
          <a className="module-pill" href="/mes">MES</a>
          <a className="module-pill" href="/erp">ERP</a>
        </nav>
        <ThemeToggle />
        <div className="clock">
          <span>系统时间</span>
          <strong>{snapshot ? formatTime(snapshot.timestamp) : "--:--:--"}</strong>
        </div>
      </header>

      <section className="scada-frame">
        <aside className="subnav" aria-label="SCADA 页面">
          <div className="subnav-title">SCADA</div>
          {views.map(([id, label]) => (
            <button key={id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </aside>

        <section className="workspace">
          {!snapshot ? (
            <div className="loading-panel">正在加载车间状态...</div>
          ) : (
            <>
              {view === "overview" && <Overview snapshot={snapshot} setView={setView} />}
              {view === "process" && <Process snapshot={snapshot} command={command} speed={speed} busy={busy} />}
              {view === "devices" && <Devices snapshot={snapshot} command={command} speed={speed} busy={busy} />}
              {view === "alarms" && <Alarms snapshot={snapshot} ack={ack} injectFault={injectFault} busy={busy} />}
              {view === "rules" && <Rules snapshot={snapshot} toggleRule={toggleRule} />}
              {view === "trends" && <Trends snapshot={snapshot} />}
              {view === "intelligence" && <Intelligence snapshot={snapshot} setView={setView} />}
            </>
          )}
        </section>
      </section>
    </main>
  );
}

function Overview({ snapshot, setView }: { snapshot: Snapshot; setView: (view: View) => void }) {
  const cards = [
    ["设备总数", snapshot.overview.totalDevices, "台", "cyan"],
    ["运行设备", snapshot.overview.runningDevices, "台", "green"],
    ["在线率", Math.round((snapshot.overview.onlineDevices / snapshot.overview.totalDevices) * 100), "%", "blue"],
    ["当前报警", snapshot.overview.activeAlarms, "条", snapshot.overview.criticalAlarms ? "red" : "amber"],
    ["车间负载", snapshot.overview.workshopLoad, "%", "cyan"],
    ["当前能耗", snapshot.overview.energyKw, "kW", "violet"],
    ["健康度", snapshot.overview.healthScore, "分", "green"],
    ["今日控制", snapshot.overview.controlActionsToday, "次", "amber"]
  ];

  return (
    <div className="view-stack">
      <div className="metric-grid">
        {cards.map(([label, value, unit, color]) => (
          <article className={`metric-card ${color}`} key={label}>
            <span>{label}</span>
            <strong>
              {value}
              <small>{unit}</small>
            </strong>
          </article>
        ))}
      </div>

      <div className="overview-grid">
        <section className="panel large-panel">
          <PanelTitle title="车间实时流程" action="进入工艺流程" onAction={() => setView("process")} />
          <MetalProcessDiagram snapshot={snapshot} compact />
        </section>
        <section className="panel">
          <PanelTitle title="关键参数" />
          <div className="gauge-list">
            <Gauge label="冷却液液位" value={tag(snapshot.tags, "coolant-level")} unit="%" max={100} />
            <Gauge label="液压压力" value={tag(snapshot.tags, "hydraulic-pressure")} unit="MPa" max={8} />
            <Gauge label="主轴温度" value={tag(snapshot.tags, "mill-spindle-temp")} unit="°C" max={100} hot />
            <Gauge label="热处理炉温度" value={tag(snapshot.tags, "furnace-temp")} unit="°C" max={800} hot />
          </div>
        </section>
        <section className="panel">
          <PanelTitle title="实时报警" action="查看全部" onAction={() => setView("alarms")} />
          <AlarmFeed alarms={snapshot.alarms.slice(0, 6)} />
        </section>
        <section className="panel">
          <PanelTitle title="控制动作" />
          <ActionFeed snapshot={snapshot} />
        </section>
      </div>
    </div>
  );
}

function Process({
  snapshot,
  command,
  speed,
  busy
}: {
  snapshot: Snapshot;
  command: (id: string, command: "run" | "stop") => void;
  speed: (id: string, target: number) => void;
  busy: string | null;
}) {
  const conveyor = device(snapshot.devices, "work-conveyor-01");
  const chip = device(snapshot.devices, "chip-conveyor-01");

  return (
    <div className="view-stack">
      <section className="panel hero-process">
        <PanelTitle title="金属件加工工艺车间" />
        <MetalProcessDiagram snapshot={snapshot} />
      </section>
      <div className="process-bottom">
        <section className="panel">
          <PanelTitle title="现场控制" />
          <div className="quick-controls">
            {["cnc-lathe-01", "cnc-mill-01", "coolant-pump-01", "chip-conveyor-01"].map((id) => (
              <DeviceMiniControl key={id} device={device(snapshot.devices, id)} command={command} busy={busy} />
            ))}
          </div>
        </section>
        <section className="panel">
          <PanelTitle title="速度设定" />
          {conveyor && <SpeedSlider device={conveyor} onChange={speed} busy={busy === conveyor.id} />}
          {chip && <SpeedSlider device={chip} onChange={speed} busy={busy === chip.id} />}
        </section>
        <section className="panel">
          <PanelTitle title="报警流" />
          <AlarmFeed alarms={snapshot.alarms.slice(0, 5)} />
        </section>
      </div>
    </div>
  );
}

function Devices({
  snapshot,
  command,
  speed,
  busy
}: {
  snapshot: Snapshot;
  command: (id: string, command: "run" | "stop") => void;
  speed: (id: string, target: number) => void;
  busy: string | null;
}) {
  return (
    <div className="device-grid">
      {snapshot.devices.map((item) => (
        <article className="device-card" key={item.id}>
          <div className="device-card-head">
            <div>
              <strong>{item.name}</strong>
              <span>{item.area} / {item.process_stage}</span>
            </div>
            <StatusBadge device={item} />
          </div>
          <div className="device-stats">
            <span>模式 <b>{modeLabel(item.mode)}</b></span>
            <span>健康 <b>{item.health_score.toFixed(1)}</b></span>
            <span>速度 <b>{item.current_speed_percent.toFixed(0)}%</b></span>
            <span>目标 <b>{item.target_speed_percent.toFixed(0)}%</b></span>
          </div>
          <div className="device-actions">
            <button disabled={busy === item.id} onClick={() => command(item.id, "run")}>启动</button>
            <button disabled={busy === item.id} onClick={() => command(item.id, "stop")}>停止</button>
          </div>
          {(item.device_type === "conveyor" || item.device_type === "chip_conveyor") && (
            <SpeedSlider device={item} onChange={speed} busy={busy === item.id} />
          )}
        </article>
      ))}
    </div>
  );
}

function Alarms({
  snapshot,
  ack,
  injectFault,
  busy
}: {
  snapshot: Snapshot;
  ack: (id: number) => void;
  injectFault: (code: string, action: "inject" | "clear" | "clear_all") => void;
  busy: string | null;
}) {
  const activeFaults = new Set(snapshot.faults.map((fault) => fault.code));
  return (
    <div className="view-stack">
      <section className="panel full-panel">
        <PanelTitle title="故障注入" action={snapshot.faults.length ? "恢复全部" : undefined} onAction={() => injectFault("", "clear_all")} />
        <div className="fault-grid">
          {faultControls.map((fault) => {
            const active = activeFaults.has(fault.code);
            const busyKey = `fault-${fault.code}`;
            return (
              <article className={`fault-card ${active ? "active" : ""}`} key={fault.code}>
                <div>
                  <span>{fault.target}</span>
                  <strong>{fault.title}</strong>
                  <small>{fault.hint}</small>
                </div>
                <button
                  className="fault-action"
                  disabled={busy === busyKey || busy === "fault-all"}
                  title={active ? "恢复故障" : "拉响警报"}
                  aria-label={active ? `恢复${fault.title}` : `拉响${fault.title}警报`}
                  onClick={() => injectFault(fault.code, active ? "clear" : "inject")}
                >
                  <span aria-hidden="true">{active ? "↺" : "⚠️"}</span>
                </button>
              </article>
            );
          })}
        </div>
      </section>

      <section className="panel full-panel">
        <PanelTitle title="报警与事件" />
        <div className="table">
          <div className="table-row table-head">
            <span>等级</span>
            <span>报警</span>
            <span>设备</span>
            <span>当前值</span>
            <span>时间</span>
            <span>状态</span>
          </div>
          {snapshot.alarms.length ? (
            snapshot.alarms.map((alarm) => (
              <div className="table-row" key={alarm.id}>
                <span className={`severity ${alarm.severity}`}>{severityLabel(alarm.severity)}</span>
                <span>{alarm.title}</span>
                <span>{device(snapshot.devices, alarm.device_id)?.name ?? alarm.device_id}</span>
                <span>{alarm.value?.toFixed(1) ?? "-"}</span>
                <span>{formatTime(alarm.triggered_at)}</span>
                <span>
                  {alarm.status === "active" ? (
                    <button className="small-action" onClick={() => ack(alarm.id)}>确认</button>
                  ) : (
                    "已确认"
                  )}
                </span>
              </div>
            ))
          ) : (
            <div className="empty table-empty">当前无活动报警，可通过上方故障注入触发报警联动。</div>
          )}
        </div>
      </section>
    </div>
  );
}

function Rules({ snapshot, toggleRule }: { snapshot: Snapshot; toggleRule: (id: string) => void }) {
  return (
    <div className="rule-grid">
      {snapshot.rules.map((rule) => (
        <article className={`rule-card ${rule.enabled ? "enabled" : "disabled"}`} key={rule.id}>
          <div>
            <span className="rule-code">{rule.code}</span>
            <h3>{rule.name}</h3>
            <p>{rule.description}</p>
          </div>
          <div className="rule-footer">
            <span>最近触发：{rule.last_triggered_at ? formatTime(rule.last_triggered_at) : "无"}</span>
            <button onClick={() => toggleRule(rule.id)}>{rule.enabled ? "停用" : "启用"}</button>
          </div>
        </article>
      ))}
    </div>
  );
}

function Trends({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="trend-grid">
      <TrendPanel title="加工中心主轴负载" data={snapshot.charts.spindleLoad} unit="%" color="#24d1ff" />
      <TrendPanel title="冷却液液位" data={snapshot.charts.coolantLevel} unit="%" color="#4ade80" />
      <TrendPanel title="液压压力" data={snapshot.charts.hydraulicPressure} unit="MPa" color="#fbbf24" />
      <TrendPanel title="热处理炉温度" data={snapshot.charts.furnaceTemperature} unit="°C" color="#fb7185" />
    </div>
  );
}

function Intelligence({ snapshot, setView }: { snapshot: Snapshot; setView: (view: View) => void }) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const [promptOpen, setPromptOpen] = useState(false);
  const reports = buildOptimizationReports(snapshot);
  const topRisk = reports.reduce((max, report) => Math.max(max, report.score), 0);
  const complete = reports.filter((report) => report.readiness === "完整").length;
  const prompts = [
    "查询最近一个月内设备报警次数统计",
    "生成当前车间运行优化简报",
    "分析主轴温度、负载和振动是否存在异常关联",
    "查看冷却液系统是否可能影响 CNC 稳定性",
    "找出最近报警最值得关注的设备",
    "分析自动控制规则最近的触发效果"
  ];

  async function submit(nextQuery = query) {
    const trimmed = nextQuery.trim();
    if (!trimmed || isStreaming) {
      return;
    }

    setSubmittedQuery(trimmed);
    setAnswer("");
    setError("");
    setIsStreaming(true);

    try {
      const response = await fetch("/api/scada/intelligence/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed })
      });

      if (!response.ok || !response.body) {
        throw new Error("报表生成请求失败");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        setAnswer((current) => current + decoder.decode(value, { stream: true }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "报表生成失败");
    } finally {
      setIsStreaming(false);
    }
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  const hasConversation = Boolean(submittedQuery || answer || isStreaming || error);

  return (
    <div className="view-stack">
      <div className="intelligence-hero">
        <div>
          <span className="eyebrow">SCADA 优化导向报表</span>
          <h2>智能分析中心</h2>
          <p>基于设备状态、工艺参数、报警、控制动作和趋势数据，识别影响车间稳定性的设备与工艺因素。</p>
        </div>
        <div className="intelligence-kpis">
          <article>
            <span>可用报表</span>
            <strong>{reports.length}</strong>
          </article>
          <article>
            <span>数据完整</span>
            <strong>{complete}</strong>
          </article>
          <article className={topRisk >= 75 ? "risk" : ""}>
            <span>最高风险</span>
            <strong>{topRisk}</strong>
          </article>
        </div>
      </div>

      <section className="intelligence-console">
        <div className="query-box">
          <textarea
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入要生成的 SCADA 报表或查询，例如：查询最近一个月内设备报警次数统计"
            rows={3}
          />
          <div className="query-actions">
            <div className="query-helper">
              <details className="prompt-dropdown" open={promptOpen} onToggle={(event) => setPromptOpen(event.currentTarget.open)}>
                <summary>推荐查询</summary>
                <div className="prompt-menu">
                  {prompts.map((prompt) => (
                    <span
                      key={prompt}
                      role="menuitem"
                      tabIndex={0}
                      onClick={() => {
                        setQuery(prompt);
                        setPromptOpen(false);
                        submit(prompt);
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setQuery(prompt);
                          setPromptOpen(false);
                          submit(prompt);
                        }
                      }}
                    >
                      {prompt}
                    </span>
                  ))}
                </div>
              </details>
              <span>Enter 生成，Shift + Enter 换行</span>
            </div>
            <div>
              {hasConversation && (
                <button
                  onClick={() => {
                    setSubmittedQuery("");
                    setAnswer("");
                    setError("");
                  }}
                >
                  返回入口
                </button>
              )}
              <button disabled={isStreaming || !query.trim()} onClick={() => submit()}>
                {isStreaming ? "生成中" : "生成报表"}
              </button>
            </div>
          </div>
        </div>
      </section>

      {hasConversation ? (
        <section className="stream-panel">
          <div className="user-query">
            <span>查询</span>
            <strong>{submittedQuery}</strong>
          </div>
          <div className="stream-output">
            {answer ? <RenderedReport content={answer} streaming={isStreaming} /> : null}
            {isStreaming ? <span className="typing-caret">正在生成...</span> : null}
            {error ? <div className="stream-error">{error}</div> : null}
          </div>
        </section>
      ) : (
        <>
          <div className="report-grid">
            {reports.map((report) => (
              <article className={`report-card ${report.level}`} key={report.id}>
                <div className="report-card-head">
                  <div>
                    <span>{report.category}</span>
                    <h3>{report.title}</h3>
                  </div>
                  <strong>{report.score}</strong>
                </div>
                <p>{report.summary}</p>
                <div className="report-facts">
                  {report.facts.map((fact) => (
                    <span key={fact}>{fact}</span>
                  ))}
                </div>
                <div className="report-footer">
                  <span>数据支持：{report.readiness}</span>
                  {report.targetView ? <ReportLink targetView={report.targetView} setView={setView} /> : null}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function ReportLink({ targetView, setView }: { targetView: View; setView: (view: View) => void }) {
  return <button onClick={() => setView(targetView)}>查看数据</button>;
}

type ReportBlock =
  | { type: "h1"; text: string }
  | { type: "h2"; text: string }
  | { type: "quote"; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; items: string[] }
  | { type: "table"; columns: string[]; rows: string[][] };

function RenderedReport({ content, streaming }: { content: string; streaming: boolean }) {
  const blocks = useMemo(() => parseReportMarkdown(content), [content]);
  const tables = blocks.filter((block): block is Extract<ReportBlock, { type: "table" }> => block.type === "table");
  const primaryTable = tables[0];
  const title = blocks.find((block): block is Extract<ReportBlock, { type: "h1" }> => block.type === "h1")?.text ?? "智能报表";
  const metrics = buildReportMetrics(primaryTable);

  return (
    <div className="rendered-report">
      <div className="rendered-report-head">
        <div>
          <span>SCADA 智能生成</span>
          <h2>{title}</h2>
        </div>
        <div className={`report-live-badge ${streaming ? "active" : ""}`}>{streaming ? "生成中" : "已生成"}</div>
      </div>

      {metrics.length ? (
        <div className="generated-metrics">
          {metrics.map((metric) => (
            <article key={metric.label} className={metric.level}>
              <span>{metric.label}</span>
              <strong>{metric.value}</strong>
              <small>{metric.hint}</small>
            </article>
          ))}
        </div>
      ) : null}

      {primaryTable ? <ReportBarChart table={primaryTable} /> : null}

      <div className="report-blocks">
        {blocks.map((block, index) => (
          <ReportBlockView block={block} key={`${block.type}-${index}`} />
        ))}
      </div>
    </div>
  );
}

function ReportBlockView({ block }: { block: ReportBlock }) {
  if (block.type === "h1") {
    return null;
  }
  if (block.type === "h2") {
    return <h3 className="report-section-title">{block.text}</h3>;
  }
  if (block.type === "quote") {
    return <div className="report-note">{block.text}</div>;
  }
  if (block.type === "paragraph") {
    return <p className="report-paragraph">{block.text}</p>;
  }
  if (block.type === "list") {
    return (
      <ul className="report-list">
        {block.items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    );
  }
  return (
    <div className="generated-table-wrap">
      <table className="generated-table">
        <thead>
          <tr>
            {block.columns.map((column) => (
              <th key={column}>{column}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={`${row.join("-")}-${rowIndex}`}>
              {block.columns.map((column, columnIndex) => (
                <td key={`${column}-${columnIndex}`}>{row[columnIndex] ?? ""}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ReportBarChart({ table }: { table: Extract<ReportBlock, { type: "table" }> }) {
  const valueColumnIndex = findNumericColumn(table);
  if (valueColumnIndex < 0) {
    return null;
  }

  const rows = table.rows
    .map((row) => ({
      label: row[0] || "未命名",
      value: parseNumber(row[valueColumnIndex])
    }))
    .filter((row) => Number.isFinite(row.value))
    .slice(0, 8);
  const max = Math.max(1, ...rows.map((row) => row.value));

  if (!rows.length) {
    return null;
  }

  return (
    <section className="generated-chart">
      <div className="generated-chart-title">
        <span>排行视图</span>
        <strong>{table.columns[valueColumnIndex]}</strong>
      </div>
      <div className="bar-ranking">
        {rows.map((row) => (
          <div className="bar-rank-row" key={row.label}>
            <span>{row.label}</span>
            <i>
              <b style={{ width: `${Math.max(5, (row.value / max) * 100)}%` }} />
            </i>
            <strong>{row.value}</strong>
          </div>
        ))}
      </div>
    </section>
  );
}

function parseReportMarkdown(content: string): ReportBlock[] {
  const lines = content.split(/\r?\n/);
  const blocks: ReportBlock[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index].trim();
    if (!line) {
      index += 1;
      continue;
    }

    if (line.startsWith("# ")) {
      blocks.push({ type: "h1", text: stripMarkdown(line.slice(2)) });
      index += 1;
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push({ type: "h2", text: stripMarkdown(line.slice(3)) });
      index += 1;
      continue;
    }

    if (line.startsWith(">")) {
      blocks.push({ type: "quote", text: stripMarkdown(line.replace(/^>\s?/, "")) });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const tableLines: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        tableLines.push(lines[index].trim());
        index += 1;
      }
      const parsed = parseTable(tableLines);
      if (parsed) {
        blocks.push(parsed);
      }
      continue;
    }

    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith("- ")) {
        items.push(stripMarkdown(lines[index].trim().slice(2)));
        index += 1;
      }
      blocks.push({ type: "list", items });
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (
      index < lines.length &&
      lines[index].trim() &&
      !lines[index].trim().startsWith("#") &&
      !lines[index].trim().startsWith(">") &&
      !lines[index].trim().startsWith("|") &&
      !lines[index].trim().startsWith("- ")
    ) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", text: stripMarkdown(paragraph.join(" ")) });
  }

  return blocks;
}

function isTableStart(lines: string[], index: number) {
  return lines[index]?.trim().startsWith("|") && lines[index + 1]?.includes("---");
}

function parseTable(lines: string[]): Extract<ReportBlock, { type: "table" }> | null {
  if (lines.length < 2) {
    return null;
  }
  const columns = splitTableRow(lines[0]);
  const rows = lines.slice(2).map(splitTableRow).filter((row) => row.some(Boolean));
  return { type: "table", columns, rows };
}

function splitTableRow(line: string) {
  return line
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => stripMarkdown(cell.trim()));
}

function buildReportMetrics(table?: Extract<ReportBlock, { type: "table" }>) {
  if (!table) {
    return [];
  }
  const valueColumnIndex = findNumericColumn(table);
  const seriousColumnIndex = table.columns.findIndex((column) => /严重|紧急|critical|emergency/i.test(column));
  const values = valueColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[valueColumnIndex])).filter(Number.isFinite) : [];
  const seriousValues = seriousColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[seriousColumnIndex])).filter(Number.isFinite) : [];
  const total = values.reduce((sum, value) => sum + value, 0);
  const seriousTotal = seriousValues.reduce((sum, value) => sum + value, 0);
  const topRow = values.length
    ? table.rows.reduce((best, row) => (parseNumber(row[valueColumnIndex]) > parseNumber(best[valueColumnIndex]) ? row : best), table.rows[0])
    : undefined;

  return [
    { label: "统计对象", value: table.rows.length, hint: "项", level: "normal" },
    { label: table.columns[valueColumnIndex] ?? "合计", value: total, hint: "累计", level: total > 0 ? "watch" : "normal" },
    { label: "严重/紧急", value: seriousTotal, hint: "需优先关注", level: seriousTotal > 0 ? "risk" : "normal" },
    { label: "最高项", value: topRow?.[0] ?? "-", hint: topRow && valueColumnIndex >= 0 ? `${topRow[valueColumnIndex]} 次` : "无", level: "normal" }
  ];
}

function findNumericColumn(table: Extract<ReportBlock, { type: "table" }>) {
  const preferred = table.columns.findIndex((column) => /次数|数量|合计|count|total/i.test(column));
  if (preferred >= 0) {
    return preferred;
  }
  return table.columns.findIndex((_, columnIndex) => table.rows.some((row) => Number.isFinite(parseNumber(row[columnIndex]))));
}

function parseNumber(value?: string) {
  if (!value) {
    return Number.NaN;
  }
  const normalized = value.replace(/,/g, "").match(/-?\d+(\.\d+)?/);
  return normalized ? Number(normalized[0]) : Number.NaN;
}

function stripMarkdown(value: string) {
  return value.replace(/\*\*(.*?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
}

function MetalProcessDiagram({ snapshot, compact = false }: { snapshot: Snapshot; compact?: boolean }) {
  const tags = snapshot.tags;
  const d = (id: string) => device(snapshot.devices, id);
  const coolant = tag(tags, "coolant-level");
  const hydraulic = tag(tags, "hydraulic-pressure");
  const air = tag(tags, "air-pressure");
  const furnace = tag(tags, "furnace-temp");

  return (
    <div className={`process-diagram ${compact ? "compact" : ""}`}>
      <ProcessNode title="原料暂存" subtitle="棒料 / 毛坯" state="idle" />
      <ProcessArrow active />
      <RobotNode device={d("robot-load-01")} />
      <ProcessArrow active={isRunning(d("robot-load-01"))} />
      <CncNode title="CNC 车削" device={d("cnc-lathe-01")} load={tag(tags, "lathe-spindle-load")} temp={tag(tags, "lathe-spindle-temp")} />
      <ProcessArrow active={isRunning(d("work-conveyor-01"))} speed={d("work-conveyor-01")?.current_speed_percent} />
      <CncNode title="CNC 铣削" device={d("cnc-mill-01")} load={tag(tags, "mill-spindle-load")} temp={tag(tags, "mill-spindle-temp")} />
      <ProcessArrow active={isRunning(d("work-conveyor-01"))} speed={d("work-conveyor-01")?.current_speed_percent} />
      <ProcessNode title="钻孔攻丝" subtitle={stateText(d("drill-tap-01"))} state={isRunning(d("drill-tap-01")) ? "run" : "idle"} />
      <ProcessArrow active={isRunning(d("work-conveyor-01"))} />
      <FurnaceNode temp={furnace} device={d("furnace-01")} />
      <ProcessArrow active />
      <ProcessNode title="尺寸检测" subtitle={`合格率 ${tag(tags, "quality-rate").toFixed(1)}%`} state="inspect" />
      <ProcessArrow active />
      <ProcessNode title="成品暂存" subtitle="入库缓冲" state="idle" />

      <div className="utility-row">
        <TankNode label="冷却液箱" value={coolant} />
        <PumpNode device={d("coolant-pump-01")} label="冷却液泵" />
        <PumpNode device={d("lubrication-pump-01")} label="润滑泵" />
        <PressureNode label="液压站" value={hydraulic} unit="MPa" device={d("hydraulic-01")} />
        <PressureNode label="空压机" value={air} unit="MPa" device={d("air-compressor-01")} />
        <ConveyorNode label="排屑机" device={d("chip-conveyor-01")} load={tag(tags, "chip-conveyor-load")} />
      </div>
    </div>
  );
}

function ProcessNode({ title, subtitle, state }: { title: string; subtitle: string; state: "run" | "idle" | "inspect" }) {
  return (
    <div className={`process-node ${state}`}>
      <span>{title}</span>
      <strong>{subtitle}</strong>
    </div>
  );
}

function ProcessArrow({ active, speed = 55 }: { active?: boolean; speed?: number }) {
  return <div className={`process-arrow ${active ? "active" : ""}`} style={{ "--speed": `${Math.max(12, 80 - (speed ?? 50) * 0.6)}s` } as React.CSSProperties} />;
}

function CncNode({ title, device, load, temp }: { title: string; device?: Device; load: number; temp: number }) {
  const running = isRunning(device);
  return (
    <div className={`cnc-node ${running ? "running" : "stopped"}`}>
      <div className="cnc-window">
        <div className="spindle" />
        <div className="tool-bit" />
      </div>
      <div>
        <span>{title}</span>
        <strong>{device?.name}</strong>
        <small>负载 {load.toFixed(0)}% / {temp.toFixed(0)}°C</small>
      </div>
    </div>
  );
}

function RobotNode({ device }: { device?: Device }) {
  return (
    <div className={`robot-node ${isRunning(device) ? "running" : ""}`}>
      <div className="robot-arm" />
      <span>自动上料</span>
      <strong>{stateText(device)}</strong>
    </div>
  );
}

function FurnaceNode({ temp, device }: { temp: number; device?: Device }) {
  const heat = Math.min(1, temp / 760);
  return (
    <div className={`furnace-node ${isRunning(device) ? "running" : ""}`} style={{ "--heat": heat } as React.CSSProperties}>
      <div className="furnace-core" />
      <span>热处理炉</span>
      <strong>{temp.toFixed(0)}°C</strong>
    </div>
  );
}

function TankNode({ label, value }: { label: string; value: number }) {
  return (
    <div className={`tank-node ${value < 25 ? "warn" : value > 88 ? "hot" : ""}`}>
      <div className="tank-shell">
        <div className="tank-liquid" style={{ height: `${value}%` }} />
      </div>
      <span>{label}</span>
      <strong>{value.toFixed(0)}%</strong>
    </div>
  );
}

function PumpNode({ device, label }: { device?: Device; label: string }) {
  return (
    <div className={`pump-node ${isRunning(device) ? "running" : ""}`}>
      <div className="pump-rotor" />
      <span>{label}</span>
      <strong>{stateText(device)}</strong>
    </div>
  );
}

function PressureNode({ label, value, unit, device }: { label: string; value: number; unit: string; device?: Device }) {
  return (
    <div className={`pressure-node ${isRunning(device) ? "running" : ""}`}>
      <div className="pressure-ring" style={{ "--value": `${Math.min(100, value * 14)}%` } as React.CSSProperties} />
      <span>{label}</span>
      <strong>{value.toFixed(2)} {unit}</strong>
    </div>
  );
}

function ConveyorNode({ label, device, load }: { label: string; device?: Device; load: number }) {
  return (
    <div className={`conveyor-node ${isRunning(device) ? "running" : ""}`} style={{ "--belt-speed": `${Math.max(0.6, 4 - (device?.current_speed_percent ?? 0) / 35)}s` } as React.CSSProperties}>
      <div className="belt"><i /><i /><i /></div>
      <span>{label}</span>
      <strong>负载 {load.toFixed(0)}%</strong>
    </div>
  );
}

function DeviceMiniControl({
  device,
  command,
  busy
}: {
  device?: Device;
  command: (id: string, command: "run" | "stop") => void;
  busy: string | null;
}) {
  if (!device) return null;
  return (
    <div className="mini-control">
      <div>
        <strong>{device.name}</strong>
        <StatusBadge device={device} />
      </div>
      <div>
        <button disabled={busy === device.id} onClick={() => command(device.id, "run")}>启动</button>
        <button disabled={busy === device.id} onClick={() => command(device.id, "stop")}>停止</button>
      </div>
    </div>
  );
}

function SpeedSlider({ device, onChange, busy }: { device: Device; onChange: (id: string, target: number) => void; busy: boolean }) {
  const [value, setValue] = useState(device.target_speed_percent);

  useEffect(() => {
    setValue(device.target_speed_percent);
  }, [device.target_speed_percent]);

  return (
    <div className="speed-slider">
      <div>
        <span>{device.name}</span>
        <strong>{device.current_speed_percent.toFixed(0)}% / {value.toFixed(0)}%</strong>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        value={value}
        disabled={busy}
        onChange={(event) => setValue(Number(event.target.value))}
        onMouseUp={() => onChange(device.id, value)}
        onTouchEnd={() => onChange(device.id, value)}
      />
    </div>
  );
}

function Gauge({ label, value, unit, max, hot = false }: { label: string; value: number; unit: string; max: number; hot?: boolean }) {
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  return (
    <div className="gauge">
      <div className="gauge-head">
        <span>{label}</span>
        <strong>{value.toFixed(unit === "MPa" ? 2 : 1)}{unit}</strong>
      </div>
      <div className={`bar ${hot ? "hot" : ""}`}><i style={{ width: `${pct}%` }} /></div>
    </div>
  );
}

function TrendPanel({ title, data, unit, color }: { title: string; data: Array<{ time: string; value: number }>; unit: string; color: string }) {
  const points = useMemo(() => sparklinePoints(data), [data]);
  const latest = data.at(-1)?.value ?? 0;
  return (
    <section className="panel trend-panel">
      <PanelTitle title={title} />
      <strong className="trend-value">{latest.toFixed(unit === "MPa" ? 2 : 1)}{unit}</strong>
      <svg viewBox="0 0 320 130" role="img" aria-label={title}>
        <defs>
          <linearGradient id={`grad-${title}`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.35" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        <polyline fill="none" stroke={color} strokeWidth="3" points={points.line} />
        <polygon fill={`url(#grad-${title})`} points={`0,130 ${points.line} 320,130`} />
      </svg>
    </section>
  );
}

function PanelTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="panel-title">
      <h2>{title}</h2>
      {action && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

function AlarmFeed({ alarms }: { alarms: Alarm[] }) {
  if (!alarms.length) {
    return <div className="empty">当前无活动报警</div>;
  }
  return (
    <div className="alarm-feed">
      {alarms.map((alarm) => (
        <div className={`alarm-line ${alarm.severity}`} key={alarm.id}>
          <span>{severityLabel(alarm.severity)}</span>
          <strong>{alarm.title}</strong>
          <small>{formatTime(alarm.triggered_at)}</small>
        </div>
      ))}
    </div>
  );
}

function ActionFeed({ snapshot }: { snapshot: Snapshot }) {
  return (
    <div className="action-feed">
      {snapshot.actions.slice(0, 7).map((action) => (
        <div key={action.id}>
          <span>{formatTime(action.created_at)}</span>
          <strong>{action.message}</strong>
        </div>
      ))}
    </div>
  );
}

function StatusBadge({ device }: { device: Device }) {
  return <span className={`status-badge ${device.actual_state}`}>{stateText(device)}</span>;
}

function tag(tags: Tag[], id: string) {
  return tags.find((item) => item.id === id)?.current_value ?? 0;
}

type OptimizationReport = {
  id: string;
  title: string;
  category: string;
  score: number;
  level: "normal" | "watch" | "risk";
  readiness: "完整" | "基础" | "近似";
  summary: string;
  facts: string[];
  targetView?: View;
};

function buildOptimizationReports(snapshot: Snapshot): OptimizationReport[] {
  const alarms = snapshot.alarms;
  const activeCritical = alarms.filter((alarm) => alarm.severity === "critical" || alarm.severity === "emergency").length;
  const coolantLevel = tag(snapshot.tags, "coolant-level");
  const coolantConcentration = tag(snapshot.tags, "coolant-concentration");
  const coolantFlow = tag(snapshot.tags, "coolant-flow");
  const hydraulicPressure = tag(snapshot.tags, "hydraulic-pressure");
  const airPressure = tag(snapshot.tags, "air-pressure");
  const latheLoad = tag(snapshot.tags, "lathe-spindle-load");
  const millLoad = tag(snapshot.tags, "mill-spindle-load");
  const latheTemp = tag(snapshot.tags, "lathe-spindle-temp");
  const millTemp = tag(snapshot.tags, "mill-spindle-temp");
  const vibration = tag(snapshot.tags, "lathe-vibration");
  const toolLife = tag(snapshot.tags, "tool-life");
  const conveyorSpeed = tag(snapshot.tags, "work-conveyor-speed");
  const conveyorCurrent = tag(snapshot.tags, "work-conveyor-current");
  const chipLoad = tag(snapshot.tags, "chip-conveyor-load");
  const furnaceTemp = tag(snapshot.tags, "furnace-temp");
  const runningDevices = snapshot.overview.runningDevices;
  const manualDevices = snapshot.devices.filter((item) => item.mode === "manual").length;
  const stoppedCore = ["cnc-lathe-01", "cnc-mill-01", "drill-tap-01"].filter((id) => !isRunning(device(snapshot.devices, id))).length;

  return [
    {
      id: "bottleneck",
      title: "设备瓶颈识别",
      category: "生产稳定性",
      score: riskScore([stoppedCore * 24, activeCritical * 18, manualDevices * 6, snapshot.overview.workshopLoad - 75]),
      level: riskLevel(stoppedCore * 24 + activeCritical * 18 + manualDevices * 6),
      readiness: "基础",
      summary: stoppedCore > 0 ? "存在核心加工设备处于停止或手动状态，可能影响后续产线节拍。" : "核心加工设备保持运行，当前瓶颈风险主要来自负载和报警波动。",
      facts: [`运行设备 ${runningDevices}/${snapshot.overview.totalDevices}`, `核心停机 ${stoppedCore} 台`, `手动模式 ${manualDevices} 台`],
      targetView: "devices"
    },
    {
      id: "spindle",
      title: "主轴负载与温度关联",
      category: "切削参数优化",
      score: riskScore([Math.max(latheLoad, millLoad) - 72, Math.max(latheTemp, millTemp) - 72, vibration * 7 - 30, 35 - toolLife]),
      level: riskLevel(Math.max(latheLoad, millLoad) - 62 + Math.max(latheTemp, millTemp) - 64 + vibration * 4),
      readiness: "完整",
      summary: "可用于判断切削参数、进给倍率、刀具状态和冷却策略是否需要调整。",
      facts: [`最高负载 ${Math.max(latheLoad, millLoad).toFixed(0)}%`, `最高温度 ${Math.max(latheTemp, millTemp).toFixed(0)}°C`, `振动 ${vibration.toFixed(1)}mm/s`, `刀具寿命 ${toolLife.toFixed(0)}%`],
      targetView: "trends"
    },
    {
      id: "coolant",
      title: "冷却液系统稳定性",
      category: "公辅系统",
      score: riskScore([25 - coolantLevel, Math.abs(coolantConcentration - 8) * 8, 28 - coolantFlow]),
      level: riskLevel(25 - coolantLevel + Math.abs(coolantConcentration - 8) * 8 + 28 - coolantFlow),
      readiness: "基础",
      summary: "当前可分析中央冷却液液位、浓度和流量；每台 CNC 支路流量/压力仍建议后续补充。",
      facts: [`液位 ${coolantLevel.toFixed(0)}%`, `浓度 ${coolantConcentration.toFixed(1)}%`, `流量 ${coolantFlow.toFixed(0)}L/min`],
      targetView: "trends"
    },
    {
      id: "pressure",
      title: "液压与气源波动",
      category: "公辅系统",
      score: riskScore([4.7 - hydraulicPressure, (airPressure - 0.72) * 80, (0.48 - airPressure) * 80]),
      level: riskLevel((4.7 - hydraulicPressure) * 20 + Math.abs(airPressure - 0.62) * 75),
      readiness: "完整",
      summary: "用于优化空压机、液压站、泄压阀和夹具动作稳定性。",
      facts: [`液压 ${hydraulicPressure.toFixed(2)}MPa`, `气压 ${airPressure.toFixed(2)}MPa`, `报警 ${alarms.filter((alarm) => alarm.alarm_code.includes("AIR") || alarm.alarm_code.includes("HYD")).length} 条`],
      targetView: "trends"
    },
    {
      id: "alarms",
      title: "高频报警与重复报警",
      category: "异常治理",
      score: riskScore([alarms.length * 8, activeCritical * 18]),
      level: riskLevel(alarms.length * 8 + activeCritical * 18),
      readiness: "完整",
      summary: alarms.length ? "当前存在未清除报警，建议优先处理严重等级和重复出现的设备。" : "当前无活动报警，可关注历史报警频次和规则触发趋势。",
      facts: [`活动报警 ${alarms.length} 条`, `严重/紧急 ${activeCritical} 条`, `未确认 ${alarms.filter((alarm) => alarm.status === "active").length} 条`],
      targetView: "alarms"
    },
    {
      id: "rules",
      title: "自动控制规则效果",
      category: "控制策略优化",
      score: riskScore([snapshot.rules.filter((rule) => !rule.enabled).length * 18, snapshot.actions.filter((action) => action.source === "rule").length * 3]),
      level: riskLevel(snapshot.rules.filter((rule) => !rule.enabled).length * 18),
      readiness: "完整",
      summary: "可评估规则启用状态、触发频次和触发后的设备动作，后续可用于调整阈值、迟滞区间和冷却时间。",
      facts: [`启用规则 ${snapshot.rules.filter((rule) => rule.enabled).length}/${snapshot.rules.length}`, `规则动作 ${snapshot.actions.filter((action) => action.source === "rule").length} 次`, `手动动作 ${snapshot.actions.filter((action) => action.source === "manual").length} 次`],
      targetView: "rules"
    },
    {
      id: "conveyor",
      title: "输送线与排屑机运行优化",
      category: "物流与排屑",
      score: riskScore([chipLoad - 72, conveyorCurrent * 5 - 52, conveyorSpeed - 86]),
      level: riskLevel(chipLoad - 58 + conveyorCurrent * 3 + conveyorSpeed - 72),
      readiness: "完整",
      summary: "用于判断工件转运速度、排屑能力和堵转风险是否匹配当前加工负载。",
      facts: [`输送速度 ${conveyorSpeed.toFixed(0)}%`, `输送电流 ${conveyorCurrent.toFixed(1)}A`, `排屑负载 ${chipLoad.toFixed(0)}%`],
      targetView: "process"
    },
    {
      id: "furnace",
      title: "热处理炉温度稳定性",
      category: "工艺稳定性",
      score: riskScore([furnaceTemp - 710, 600 - furnaceTemp]),
      level: riskLevel(Math.abs(furnaceTemp - 680) - 26),
      readiness: "完整",
      summary: "用于观察炉温是否接近上限或偏离稳定区间，为加热与排风策略提供依据。",
      facts: [`炉温 ${furnaceTemp.toFixed(0)}°C`, `上限 735°C`, `规则 ${snapshot.rules.find((rule) => rule.code === "FURNACE_OVER_TEMP")?.enabled ? "启用" : "停用"}`],
      targetView: "trends"
    },
    {
      id: "health",
      title: "设备健康风险提示",
      category: "预防性维护",
      score: riskScore([85 - snapshot.overview.healthScore, 35 - toolLife, vibration * 7 - 32, alarms.length * 5]),
      level: riskLevel(85 - snapshot.overview.healthScore + 35 - toolLife + vibration * 4),
      readiness: "基础",
      summary: "基于健康度、振动、刀具寿命和报警生成风险提示；完整维修闭环后续归入设备管理或 MES 扩展。",
      facts: [`平均健康 ${snapshot.overview.healthScore.toFixed(1)}`, `刀具寿命 ${toolLife.toFixed(0)}%`, `振动 ${vibration.toFixed(1)}mm/s`],
      targetView: "devices"
    }
  ];
}

function riskScore(inputs: number[]) {
  const raw = inputs.reduce((sum, value) => sum + Math.max(0, value), 0);
  return Math.round(Math.max(0, Math.min(100, raw)));
}

function riskLevel(value: number): OptimizationReport["level"] {
  if (value >= 55) return "risk";
  if (value >= 25) return "watch";
  return "normal";
}

function device(devices: Device[], id: string) {
  return devices.find((item) => item.id === id);
}

function isRunning(item?: Device) {
  return item?.actual_state === "running" || item?.actual_state === "starting";
}

function stateText(item?: Device) {
  if (!item) return "--";
  const map = {
    running: "运行",
    stopped: "停止",
    starting: "启动中",
    stopping: "停止中",
    faulted: "故障"
  };
  return map[item.actual_state];
}

function modeLabel(mode: Device["mode"]) {
  return { auto: "自动", manual: "手动", maintenance: "维护" }[mode];
}

function severityLabel(severity: Alarm["severity"]) {
  return { info: "提示", warning: "警告", critical: "严重", emergency: "紧急" }[severity];
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(new Date(value));
}

function sparklinePoints(data: Array<{ value: number }>) {
  if (!data.length) return { line: "" };
  const values = data.map((item) => item.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = Math.max(1, max - min);
  const line = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * 320;
      const y = 118 - ((value - min) / spread) * 100;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return { line };
}
