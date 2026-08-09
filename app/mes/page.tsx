"use client";

import { useEffect, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import ThemeToggle from "@/app/theme-toggle";
import type {
  MesDefectSummary,
  MesExecutionEvent,
  MesOperationExecution,
  MesProductionReport,
  MesQualityInspection,
  MesScheduleTask,
  MesSnapshot,
  MesStatus,
  MesTask,
  MesTraceRecord,
  MesWorkOrder
} from "@/lib/mes-types";

type View = "overview" | "tasks" | "orders" | "operations" | "schedule" | "reports" | "quality" | "trace" | "intelligence";

const views: Array<[View, string]> = [
  ["overview", "总览"],
  ["tasks", "生产任务"],
  ["orders", "工单"],
  ["operations", "工序执行"],
  ["schedule", "排产看板"],
  ["reports", "生产报工"],
  ["quality", "质量检验"],
  ["trace", "批次追溯"],
  ["intelligence", "智能"]
];

export default function MesPage() {
  const [snapshot, setSnapshot] = useState<MesSnapshot | null>(null);
  const [view, setView] = useState<View>("overview");
  const [traceLot, setTraceLot] = useState("");

  async function refresh() {
    const response = await fetch("/api/mes/overview", { cache: "no-store" });
    setSnapshot(await response.json());
  }

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 4000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedTrace = useMemo(() => {
    if (!snapshot) return [];
    const firstLot = snapshot.trace[0]?.lot_no ?? "";
    const lot = traceLot || firstLot;
    return snapshot.trace.filter((record) => record.lot_no === lot).sort((a, b) => a.sequence_no - b.sequence_no);
  }, [snapshot, traceLot]);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">金属件加工车间</div>
          <h1>工业数字化平台</h1>
        </div>
        <nav className="module-nav" aria-label="一级模块">
          <a className="module-pill" href="/slides">演示文档</a>
          <a className="module-pill" href="/scada">SCADA</a>
          <a className="module-pill active" href="/mes">MES</a>
          <a className="module-pill" href="/erp">ERP</a>
        </nav>
        <ThemeToggle />
        <div className="clock">
          <span>系统时间</span>
          <strong>{snapshot ? formatTime(snapshot.timestamp) : "--:--:--"}</strong>
        </div>
      </header>

      <section className="scada-frame">
        <aside className="subnav" aria-label="MES 页面">
          <div className="subnav-title">MES</div>
          {views.map(([id, label]) => (
            <button key={id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </aside>

        <section className="workspace">
          {!snapshot ? (
            <div className="loading-panel">正在加载生产执行状态...</div>
          ) : (
            <>
              {view === "overview" && <Overview snapshot={snapshot} setView={setView} />}
              {view === "tasks" && <Tasks tasks={snapshot.tasks} />}
              {view === "orders" && <WorkOrders orders={snapshot.workOrders} />}
              {view === "operations" && <Operations operations={snapshot.operations} />}
              {view === "schedule" && <ScheduleBoard schedule={snapshot.schedule} />}
              {view === "reports" && <Reports reports={snapshot.reports} />}
              {view === "quality" && <Quality inspections={snapshot.inspections} defects={snapshot.defects} />}
              {view === "trace" && <Traceability records={snapshot.trace} selected={selectedTrace} traceLot={traceLot} setTraceLot={setTraceLot} />}
              {view === "intelligence" && <Intelligence snapshot={snapshot} setView={setView} />}
            </>
          )}
        </section>
      </section>
    </main>
  );
}

function Intelligence({ snapshot, setView }: { snapshot: MesSnapshot; setView: (view: View) => void }) {
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const [promptOpen, setPromptOpen] = useState(false);
  const reports = buildMesIntelligenceEntries(snapshot);
  const riskCount = reports.filter((report) => report.level === "risk").length;
  const prompts = [
    "查询最近一个月各工序不良数量统计",
    "生成当前生产任务进度简报",
    "统计最近 30 天每日报工数量和良率",
    "查询当前运行工单和当前工序",
    "分析排产看板中哪些工位负荷较重",
    "查询最近一个月现场异常事件"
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
      const response = await fetch("/api/mes/intelligence/query", {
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

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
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
          <span className="eyebrow">MES 生产执行分析</span>
          <h2>智能分析中心</h2>
          <p>基于生产任务、工单、工序执行、排产、报工、质量检验和追溯数据生成现场执行报表。</p>
        </div>
        <div className="intelligence-kpis">
          <article>
            <span>可用入口</span>
            <strong>{reports.length}</strong>
          </article>
          <article>
            <span>运行工单</span>
            <strong>{snapshot.overview.runningOrders}</strong>
          </article>
          <article className={riskCount ? "risk" : ""}>
            <span>风险项</span>
            <strong>{riskCount}</strong>
          </article>
        </div>
      </div>

      <section className="intelligence-console">
        <div className="query-box">
          <textarea
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="输入要生成的 MES 报表或查询，例如：查询最近一个月各工序不良数量统计"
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
                  <span>数据支持：完整</span>
                  <button onClick={() => setView(report.targetView)}>查看数据</button>
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Overview({ snapshot, setView }: { snapshot: MesSnapshot; setView: (view: View) => void }) {
  const cards = [
    ["活跃任务", snapshot.overview.activeTasks, "个", "cyan"],
    ["运行工单", snapshot.overview.runningOrders, "张", "green"],
    ["执行工序", snapshot.overview.runningOperations, "道", "blue"],
    ["今日产出", snapshot.overview.todayCompletedQty, "件", "cyan"],
    ["今日良率", snapshot.overview.todayYield, "%", snapshot.overview.todayYield >= 97 ? "green" : "amber"],
    ["不良数量", snapshot.overview.todayBadQty, "件", snapshot.overview.todayBadQty > 10 ? "red" : "amber"],
    ["延误工单", snapshot.overview.delayedOrders, "张", snapshot.overview.delayedOrders ? "red" : "green"],
    ["现场异常", snapshot.overview.openEvents, "条", snapshot.overview.openEvents ? "amber" : "green"]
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

      <section className="panel mes-command-center">
        <PanelTitle title="生产执行态势" action="查看工序执行" onAction={() => setView("operations")} />
        <div className="mes-flow">
          {snapshot.charts.processWip.map((item, index) => (
            <div className="mes-flow-node" key={item.operation}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{item.operation}</strong>
              <div className="wip-tube">
                <i style={{ width: `${Math.min(100, item.qty / 8)}%` }} />
              </div>
              <em>{item.qty} 件待加工</em>
            </div>
          ))}
        </div>
      </section>

      <div className="overview-grid">
        <section className="panel">
          <PanelTitle title="近两周产出" action="生产报工" onAction={() => setView("reports")} />
          <OutputBars data={snapshot.charts.dailyOutput} />
        </section>
        <section className="panel">
          <PanelTitle title="质量趋势" action="质量检验" onAction={() => setView("quality")} />
          <QualityTrend data={snapshot.charts.qualityTrend} />
        </section>
        <section className="panel">
          <PanelTitle title="重点工单" action="查看全部" onAction={() => setView("orders")} />
          <OrderList orders={snapshot.workOrders.slice(0, 7)} compact />
        </section>
        <section className="panel">
          <PanelTitle title="现场异常" />
          <EventFeed events={snapshot.events.slice(0, 7)} />
        </section>
      </div>
    </div>
  );
}

function Tasks({ tasks }: { tasks: MesTask[] }) {
  return (
    <section className="panel full-panel">
      <PanelTitle title="生产任务" />
      <div className="table mes-table">
        <div className="table-row table-head">
          <span>任务</span>
          <span>零件</span>
          <span>优先级</span>
          <span>进度</span>
          <span>良率</span>
          <span>计划结束</span>
          <span>状态</span>
        </div>
        {tasks.map((task) => (
          <div className="table-row" key={task.id}>
            <span>{task.task_no}</span>
            <span>{task.product_name}</span>
            <span>P{task.priority}</span>
            <span>
              <Progress value={percent(task.completed_qty, task.planned_qty)} />
            </span>
            <span>{yieldRate(task.good_qty, task.completed_qty)}%</span>
            <span>{formatDateTime(task.planned_end_at)}</span>
            <span>
              <MesBadge status={task.status} />
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function WorkOrders({ orders }: { orders: MesWorkOrder[] }) {
  return (
    <div className="view-stack">
      <section className="panel">
        <PanelTitle title="工单执行" />
        <OrderList orders={orders} />
      </section>
    </div>
  );
}

function OrderList({ orders, compact = false }: { orders: MesWorkOrder[]; compact?: boolean }) {
  return (
    <div className={compact ? "mes-card-list compact" : "mes-card-list"}>
      {orders.map((order) => (
        <article className="mes-work-card" key={order.id}>
          <div className="mes-card-head">
            <div>
              <strong>{order.work_order_no}</strong>
              <span>{order.product_name} / {order.part_no}</span>
            </div>
            <MesBadge status={order.status} />
          </div>
          <Progress value={order.progress_percent} />
          <div className="mes-card-grid">
            <span>计划 <b>{order.planned_qty}</b></span>
            <span>完成 <b>{order.completed_qty}</b></span>
            <span>良品 <b>{order.good_qty}</b></span>
            <span>当前 <b>{order.current_operation_name ?? "完成"}</b></span>
          </div>
        </article>
      ))}
    </div>
  );
}

function Operations({ operations }: { operations: MesOperationExecution[] }) {
  return (
    <div className="operation-grid">
      {operations.map((item) => (
        <article className={`operation-card ${item.status}`} key={item.id}>
          <div className="operation-visual">
            <div className="spindle-disc">
              <i />
            </div>
            <div className="cutting-stream">
              <i style={{ width: `${Math.max(8, item.progress_percent)}%` }} />
            </div>
          </div>
          <div className="mes-card-head">
            <div>
              <strong>{item.op_no} {item.operation_name}</strong>
              <span>{item.work_order_no} / {item.product_name}</span>
            </div>
            <MesBadge status={item.status} />
          </div>
          <div className="operation-stats">
            <span>工位 <b>{item.equipment_label}</b></span>
            <span>人员 <b>{item.operator_name ?? "-"}</b></span>
            <span>节拍 <b>{item.actual_cycle_seconds.toFixed(1)}s</b></span>
            <span>完成 <b>{item.completed_qty}/{item.planned_qty}</b></span>
          </div>
          <Progress value={item.progress_percent} />
          {item.pause_reason && <p className="operation-alert">{item.pause_reason}</p>}
        </article>
      ))}
    </div>
  );
}

function ScheduleBoard({ schedule }: { schedule: MesScheduleTask[] }) {
  const groups = groupBy(schedule, (item) => item.equipment_label);
  const maxSpan = Math.max(...schedule.map((item) => new Date(item.planned_end_at).getTime()), Date.now());
  const minSpan = Math.min(...schedule.map((item) => new Date(item.planned_start_at).getTime()), Date.now());
  const span = Math.max(1, maxSpan - minSpan);

  return (
    <section className="panel full-panel">
      <PanelTitle title="排产看板" />
      <div className="schedule-board">
        {Object.entries(groups).map(([equipment, items]) => (
          <div className="schedule-lane" key={equipment}>
            <strong>{equipment}</strong>
            <div className="schedule-track">
              {items.map((item) => {
                const left = ((new Date(item.planned_start_at).getTime() - minSpan) / span) * 100;
                const width = Math.max(7, ((new Date(item.planned_end_at).getTime() - new Date(item.planned_start_at).getTime()) / span) * 100);
                return (
                  <div
                    className={`schedule-block ${item.status}`}
                    key={item.id}
                    style={{ left: `${left}%`, width: `${Math.min(width, 100 - left)}%` }}
                    title={`${item.work_order_no} ${item.operation_name}`}
                  >
                    <span>{item.operation_name}</span>
                    <em>{item.progress_percent.toFixed(0)}%</em>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function Reports({ reports }: { reports: MesProductionReport[] }) {
  return (
    <section className="panel full-panel">
      <PanelTitle title="生产报工" />
      <div className="table mes-table">
        <div className="table-row table-head">
          <span>报工号</span>
          <span>工单</span>
          <span>工序</span>
          <span>数量</span>
          <span>良品/不良</span>
          <span>人员</span>
          <span>时间</span>
        </div>
        {reports.map((report) => (
          <div className="table-row" key={report.id}>
            <span>{report.report_no}</span>
            <span>{report.work_order_no}</span>
            <span>{report.operation_name}</span>
            <span>{report.reported_qty}</span>
            <span>{report.good_qty}/{report.bad_qty}</span>
            <span>{report.operator_name ?? "-"}</span>
            <span>{formatDateTime(report.reported_at)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Quality({ inspections, defects }: { inspections: MesQualityInspection[]; defects: MesDefectSummary[] }) {
  return (
    <div className="view-stack">
      <div className="overview-grid">
        <section className="panel">
          <PanelTitle title="缺陷分布" />
          <DefectBars defects={defects} />
        </section>
        <section className="panel">
          <PanelTitle title="最新检验" />
          <InspectionList inspections={inspections.slice(0, 7)} />
        </section>
      </div>
      <section className="panel full-panel">
        <PanelTitle title="质量检验记录" />
        <div className="table mes-table">
          <div className="table-row table-head">
            <span>检验号</span>
            <span>工单</span>
            <span>零件</span>
            <span>工序</span>
            <span>抽检</span>
            <span>结果</span>
            <span>时间</span>
          </div>
          {inspections.map((item) => (
            <div className="table-row" key={item.id}>
              <span>{item.inspection_no}</span>
              <span>{item.work_order_no}</span>
              <span>{item.product_name}</span>
              <span>{item.operation_name}</span>
              <span>{item.pass_qty}/{item.fail_qty}</span>
              <span className={`quality-result ${item.result}`}>{qualityLabel(item.result)}</span>
              <span>{formatDateTime(item.inspected_at)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Traceability({
  records,
  selected,
  traceLot,
  setTraceLot
}: {
  records: MesTraceRecord[];
  selected: MesTraceRecord[];
  traceLot: string;
  setTraceLot: (value: string) => void;
}) {
  const lots = Array.from(new Set(records.map((record) => record.lot_no))).slice(0, 20);

  return (
    <div className="view-stack">
      <section className="panel trace-toolbar">
        <PanelTitle title="批次追溯" />
        <select value={traceLot || lots[0] || ""} onChange={(event) => setTraceLot(event.target.value)}>
          {lots.map((lot) => (
            <option key={lot} value={lot}>{lot}</option>
          ))}
        </select>
      </section>
      <section className="panel trace-map">
        {selected.map((record) => (
          <article className={`trace-step ${record.quality_result}`} key={record.id}>
            <span>{record.op_no}</span>
            <strong>{record.operation_name}</strong>
            <em>{record.equipment_label}</em>
            <div>
              <b>{record.operator_name ?? "-"}</b>
              <small>{record.good_qty}/{record.bad_qty}</small>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}

function OutputBars({ data }: { data: MesSnapshot["charts"]["dailyOutput"] }) {
  const max = Math.max(1, ...data.map((item) => item.good + item.bad));
  return (
    <div className="mes-bars">
      {data.map((item) => (
        <div className="mes-bar-day" key={item.day}>
          <div className="mes-bar-stack">
            <i className="good" style={{ height: `${(item.good / max) * 100}%` }} />
            <i className="bad" style={{ height: `${(item.bad / max) * 100}%` }} />
          </div>
          <span>{item.day}</span>
        </div>
      ))}
    </div>
  );
}

function QualityTrend({ data }: { data: MesSnapshot["charts"]["qualityTrend"] }) {
  return (
    <div className="quality-spark">
      {data.map((item) => (
        <div className="quality-point" key={item.day}>
          <span>{item.yield.toFixed(1)}%</span>
          <i style={{ height: `${Math.max(8, item.yield - 88) * 7}px` }} />
          <em>{item.day}</em>
        </div>
      ))}
    </div>
  );
}

function DefectBars({ defects }: { defects: MesDefectSummary[] }) {
  const max = Math.max(1, ...defects.map((item) => item.defect_qty));
  return (
    <div className="defect-bars">
      {defects.map((item) => (
        <div className="defect-row" key={item.defect_type}>
          <span>{item.defect_type}</span>
          <div><i style={{ width: `${(item.defect_qty / max) * 100}%` }} /></div>
          <b>{item.defect_qty}</b>
        </div>
      ))}
    </div>
  );
}

function InspectionList({ inspections }: { inspections: MesQualityInspection[] }) {
  return (
    <div className="feed-list">
      {inspections.map((item) => (
        <div className="feed-item" key={item.id}>
          <span className={`quality-dot ${item.result}`} />
          <div>
            <strong>{item.work_order_no} / {item.operation_name}</strong>
            <small>{qualityLabel(item.result)}，抽检 {item.sample_qty} 件</small>
          </div>
        </div>
      ))}
    </div>
  );
}

function EventFeed({ events }: { events: MesExecutionEvent[] }) {
  if (!events.length) {
    return <div className="empty-state">当前无现场异常</div>;
  }
  return (
    <div className="feed-list">
      {events.map((event) => (
        <div className="feed-item" key={event.id}>
          <span className={`event-dot ${event.severity}`} />
          <div>
            <strong>{event.work_order_no} / {event.operation_name}</strong>
            <small>{event.message}</small>
          </div>
          <em>{event.status === "open" ? "打开" : "关闭"}</em>
        </div>
      ))}
    </div>
  );
}

function Progress({ value }: { value: number }) {
  return (
    <div className="mes-progress">
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      <b>{value.toFixed(0)}%</b>
    </div>
  );
}

type MesIntelligenceEntry = {
  id: string;
  title: string;
  category: string;
  score: number;
  level: "normal" | "watch" | "risk";
  summary: string;
  facts: string[];
  targetView: View;
};

function buildMesIntelligenceEntries(snapshot: MesSnapshot): MesIntelligenceEntry[] {
  const delayed = snapshot.overview.delayedOrders;
  const openEvents = snapshot.overview.openEvents;
  const qualityAlerts = snapshot.overview.qualityAlerts;
  const topDefect = snapshot.defects[0];
  const topWip = snapshot.charts.processWip[0];
  const runningOps = snapshot.overview.runningOperations;

  return [
    {
      id: "task-progress",
      title: "生产任务进度",
      category: "任务执行",
      score: riskScore([delayed * 22, openEvents * 12, 96 - snapshot.overview.todayYield]),
      level: delayed || openEvents ? "risk" : "normal",
      summary: "汇总任务计划数量、完成数量、优先级、状态和良率，用于判断当前任务推进是否健康。",
      facts: [`活跃任务 ${snapshot.overview.activeTasks}`, `延误工单 ${delayed}`, `今日良率 ${snapshot.overview.todayYield}%`],
      targetView: "tasks"
    },
    {
      id: "work-orders",
      title: "工单执行状态",
      category: "现场执行",
      score: riskScore([snapshot.workOrders.filter((order) => order.status === "paused").length * 18, delayed * 16, runningOps * 2]),
      level: snapshot.workOrders.some((order) => order.status === "paused" || order.status === "delayed") ? "watch" : "normal",
      summary: "查看工单当前工序、进度、良品和不良数量，适合快速定位正在推进的生产对象。",
      facts: [`运行工单 ${snapshot.overview.runningOrders}`, `待执行 ${snapshot.workOrders.filter((order) => order.status === "waiting").length}`, `完成样本 ${snapshot.workOrders.filter((order) => order.status === "completed").length}`],
      targetView: "orders"
    },
    {
      id: "operation-wip",
      title: "工序 WIP 分布",
      category: "瓶颈观察",
      score: riskScore([topWip ? topWip.qty / 22 : 0, snapshot.operations.filter((opItem) => opItem.status === "paused").length * 18]),
      level: topWip && topWip.qty > 1200 ? "watch" : "normal",
      summary: "按工序查看待加工数量和执行状态，可辅助判断工序堆积点和排产压力。",
      facts: [`最高 WIP ${topWip ? `${topWip.operation} ${topWip.qty} 件` : "无"}`, `运行工序 ${runningOps}`, `排产项 ${snapshot.schedule.length}`],
      targetView: "operations"
    },
    {
      id: "reports",
      title: "生产报工统计",
      category: "产出节奏",
      score: riskScore([snapshot.overview.todayBadQty * 2, 97 - snapshot.overview.todayYield]),
      level: snapshot.overview.todayYield < 96.5 ? "watch" : "normal",
      summary: "按天、零件或工序统计报工数量、良品、不良和良率，用于观察产出节奏。",
      facts: [`今日产出 ${snapshot.overview.todayCompletedQty}`, `良品 ${snapshot.overview.todayGoodQty}`, `不良 ${snapshot.overview.todayBadQty}`],
      targetView: "reports"
    },
    {
      id: "quality",
      title: "质量缺陷分析",
      category: "质量改善",
      score: riskScore([qualityAlerts * 2, topDefect ? topDefect.defect_qty * 2 : 0]),
      level: qualityAlerts > 20 ? "risk" : qualityAlerts > 6 ? "watch" : "normal",
      summary: "统计检验结果和缺陷类型，帮助识别需要优先复核的工序、零件和质量问题。",
      facts: [`质量告警 ${qualityAlerts}`, `最高缺陷 ${topDefect ? `${topDefect.defect_type} ${topDefect.defect_qty}` : "无"}`, `检验记录 ${snapshot.inspections.length}`],
      targetView: "quality"
    },
    {
      id: "trace",
      title: "批次追溯查询",
      category: "过程追溯",
      score: riskScore([snapshot.trace.filter((record) => record.quality_result === "fail").length * 5]),
      level: snapshot.trace.some((record) => record.quality_result === "fail") ? "watch" : "normal",
      summary: "按批次或工单查看经过的工序、设备、人员、产出和质量结果。",
      facts: [`追溯记录 ${snapshot.trace.length}`, `异常结果 ${snapshot.trace.filter((record) => record.quality_result === "fail").length}`, `最近批次 ${snapshot.trace[0]?.lot_no ?? "-"}`],
      targetView: "trace"
    }
  ];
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
          <span>MES 智能生成</span>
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
  const riskColumnIndex = table.columns.findIndex((column) => /不良|缺陷|异常|风险|延误|fail|bad|risk/i.test(column));
  const values = valueColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[valueColumnIndex])).filter(Number.isFinite) : [];
  const riskValues = riskColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[riskColumnIndex])).filter(Number.isFinite) : [];
  const total = values.reduce((sum, value) => sum + value, 0);
  const riskTotal = riskValues.reduce((sum, value) => sum + value, 0);
  const topRow = values.length
    ? table.rows.reduce((best, row) => (parseNumber(row[valueColumnIndex]) > parseNumber(best[valueColumnIndex]) ? row : best), table.rows[0])
    : undefined;

  return [
    { label: "统计对象", value: table.rows.length, hint: "项", level: "normal" },
    { label: table.columns[valueColumnIndex] ?? "合计", value: total, hint: "累计", level: total > 0 ? "watch" : "normal" },
    { label: "风险数量", value: riskTotal, hint: "需关注", level: riskTotal > 0 ? "risk" : "normal" },
    { label: "最高项", value: topRow?.[0] ?? "-", hint: topRow && valueColumnIndex >= 0 ? `${topRow[valueColumnIndex]}` : "无", level: "normal" }
  ];
}

function findNumericColumn(table: Extract<ReportBlock, { type: "table" }>) {
  const preferred = table.columns.findIndex((column) => /数量|次数|合计|产出|完成|报工|缺陷|不良|count|total/i.test(column));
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

function riskScore(values: number[]) {
  return Math.round(Math.max(0, Math.min(100, values.reduce((sum, value) => sum + Math.max(0, value), 0))));
}

function PanelTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="panel-title">
      <h2>{title}</h2>
      {action && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

function MesBadge({ status }: { status: MesStatus }) {
  return <span className={`mes-badge ${status}`}>{statusLabel(status)}</span>;
}

function groupBy<T>(items: T[], pick: (item: T) => string) {
  return items.reduce<Record<string, T[]>>((groups, item) => {
    const key = pick(item);
    groups[key] = groups[key] ?? [];
    groups[key].push(item);
    return groups;
  }, {});
}

function percent(value: number, total: number) {
  return total ? Math.min(100, (value / total) * 100) : 0;
}

function yieldRate(good: number, completed: number) {
  return completed ? ((good / completed) * 100).toFixed(1) : "100.0";
}

function statusLabel(status: MesStatus) {
  const labels: Record<string, string> = {
    pending: "待下达",
    scheduled: "已排产",
    waiting: "待执行",
    running: "运行",
    paused: "暂停",
    completed: "完成",
    delayed: "延误",
    abnormal: "异常",
    planned: "计划",
    interrupted: "中断",
    skipped: "跳过"
  };
  return labels[status] ?? status;
}

function qualityLabel(result: MesQualityInspection["result"]) {
  const labels = {
    pass: "合格",
    fail: "不合格",
    conditional_accept: "让步接收"
  };
  return labels[result];
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("zh-CN", { hour12: false });
}

function formatDateTime(value: string | null) {
  if (!value) return "-";
  return new Date(value).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
}
