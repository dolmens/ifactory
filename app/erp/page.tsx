"use client";

import { useEffect, useMemo, useState } from "react";
import type { KeyboardEvent } from "react";
import ThemeToggle from "@/app/theme-toggle";
import type {
  ErpApInvoice,
  ErpArInvoice,
  ErpAiAgent,
  ErpAiDecision,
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
} from "@/lib/erp-types";

type View = "overview" | "customers" | "sales" | "items" | "bom" | "suppliers" | "purchase" | "inventory" | "finance" | "margin" | "intelligence";
type ConversationMessage = { id: string; role: "user" | "assistant"; content: string };

const views: Array<[View, string]> = [
  ["overview", "总览"],
  ["customers", "客户"],
  ["sales", "销售订单"],
  ["items", "物料"],
  ["bom", "BOM"],
  ["suppliers", "供应商"],
  ["purchase", "采购订单"],
  ["inventory", "库存"],
  ["finance", "应收应付"],
  ["margin", "成本毛利"],
  ["intelligence", "智能"]
];

export default function ErpPage() {
  const [snapshot, setSnapshot] = useState<ErpSnapshot | null>(null);
  const [view, setView] = useState<View>("overview");

  async function refresh() {
    const response = await fetch("/api/erp/overview", { cache: "no-store" });
    setSnapshot(await response.json());
  }

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, 8000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">企业经营资源</div>
          <h1>工业数字化平台</h1>
        </div>
        <nav className="module-nav" aria-label="一级模块">
          <a className="module-pill" href="/slides">演示文档</a>
          <a className="module-pill" href="/scada">SCADA</a>
          <a className="module-pill" href="/mes">MES</a>
          <a className="module-pill active" href="/erp">ERP</a>
        </nav>
        <ThemeToggle />
        <div className="clock">
          <span>系统时间</span>
          <strong>{snapshot ? formatTime(snapshot.timestamp) : "--:--:--"}</strong>
        </div>
      </header>

      <section className="scada-frame">
        <aside className="subnav" aria-label="ERP 页面">
          <div className="subnav-title">ERP</div>
          {views.map(([id, label]) => (
            <button key={id} className={view === id ? "selected" : ""} onClick={() => setView(id)}>
              {label}
            </button>
          ))}
        </aside>

        <section className="workspace">
          {!snapshot ? (
            <div className="loading-panel">正在加载经营资源状态...</div>
          ) : (
            <>
              {view === "overview" && <Overview snapshot={snapshot} setView={setView} />}
              {view === "customers" && <Customers customers={snapshot.customers} />}
              {view === "sales" && <SalesOrders orders={snapshot.salesOrders} />}
              {view === "items" && <Items items={snapshot.items} mrp={snapshot.mrp} />}
              {view === "bom" && <Bom lines={snapshot.bomLines} />}
              {view === "suppliers" && <Suppliers suppliers={snapshot.suppliers} />}
              {view === "purchase" && <PurchaseOrders orders={snapshot.purchaseOrders} />}
              {view === "inventory" && <Inventory balances={snapshot.inventory} movements={snapshot.movements} />}
              {view === "finance" && <Finance ar={snapshot.arInvoices} ap={snapshot.apInvoices} snapshot={snapshot} />}
              {view === "margin" && <Margin margins={snapshot.margins} snapshot={snapshot} />}
              {view === "intelligence" && <Intelligence snapshot={snapshot} setView={setView} refresh={refresh} />}
            </>
          )}
        </section>
      </section>
    </main>
  );
}

function Intelligence({ snapshot, setView, refresh }: { snapshot: ErpSnapshot; setView: (view: View) => void; refresh: () => Promise<void> }) {
  const [query, setQuery] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [pendingAgentSource, setPendingAgentSource] = useState("");
  const [agentSaving, setAgentSaving] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState("");
  const [promptOpen, setPromptOpen] = useState(false);
  const reports = buildErpIntelligenceEntries(snapshot);
  const riskCount = reports.filter((report) => report.level === "risk").length;
  const pendingDecisions = snapshot.aiDecisions.filter((decision) => decision.status === "pending").length;
  const prompts = [
    "统计最近 30 天销售订单金额按客户分布",
    "查询当前库存缺货和低库存物料",
    "查看最近一次 MRP 建议",
    "查询应收逾期客户排行",
    "查询应付账款和逾期供应商",
    "分析产品毛利率排行",
    "统计最近 30 天采购订单按供应商分布",
    "查询逾期销售订单和交付风险"
  ];

  async function submit(nextQuery = messages.length ? chatInput : query) {
    const trimmed = nextQuery.trim();
    if (!trimmed || isStreaming) {
      return;
    }

    setError("");
    setQuery("");
    setChatInput("");
    if (looksLikeAgentRequest(trimmed)) {
      setPendingAgentSource(trimmed);
    }
    setIsStreaming(true);
    const userMessage: ConversationMessage = { id: `user-${Date.now()}`, role: "user", content: trimmed };
    const assistantMessage: ConversationMessage = { id: `assistant-${Date.now()}`, role: "assistant", content: "" };
    const history = messages.map((message) => ({ role: message.role, content: message.content }));
    const assistantId = assistantMessage.id;
    setMessages((current) => [...current, userMessage, assistantMessage]);

    try {
      const response = await fetch("/api/erp/intelligence/query", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmed, history })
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
        const chunk = decoder.decode(value, { stream: true });
        setMessages((current) => current.map((message) => (message.id === assistantId ? { ...message, content: message.content + chunk } : message)));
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

  function handleChatKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit(chatInput);
    }
  }

  async function saveAgent() {
    if (!pendingAgentSource || agentSaving) return;
    setAgentSaving(true);
    try {
      const response = await fetch("/api/erp/agents", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceText: pendingAgentSource })
      });
      if (!response.ok) {
        throw new Error("智能体保存失败");
      }
      setPendingAgentSource("");
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "智能体保存失败");
    } finally {
      setAgentSaving(false);
    }
  }

  const hasConversation = Boolean(messages.length || isStreaming || error);

  return (
    <div className="view-stack">
      <div className="intelligence-hero">
        <div>
          <span className="eyebrow">ERP 经营资源分析</span>
          <h2>智能分析中心</h2>
          <p>基于客户、销售订单、供应商、采购订单、物料、库存、MRP、应收应付和成本毛利数据生成经营报表。</p>
        </div>
        <div className="intelligence-kpis">
          <article>
            <span>可用入口</span>
            <strong>{reports.length}</strong>
          </article>
          <article>
            <span>活跃订单</span>
            <strong>{snapshot.overview.activeSalesOrders + snapshot.overview.activePurchaseOrders}</strong>
          </article>
          <article className={riskCount ? "risk" : ""}>
            <span>风险项</span>
            <strong>{riskCount}</strong>
          </article>
          <article className={pendingDecisions ? "risk" : ""}>
            <span>待决策</span>
            <strong>{pendingDecisions}</strong>
          </article>
        </div>
      </div>

      {!hasConversation && (
        <section className="intelligence-console">
          <div className="query-box">
            <textarea
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="查询 ERP 数据、生成报表，或描述你想创建的智能体"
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
                <span>Enter 发送，Shift + Enter 换行</span>
              </div>
              <button disabled={isStreaming || !query.trim()} onClick={() => submit()}>
                发送
              </button>
            </div>
          </div>
        </section>
      )}

      {!hasConversation && <AiDecisionPanel decisions={snapshot.aiDecisions} refresh={refresh} setView={setView} />}

      {hasConversation ? (
        <section className="chat-panel">
          <div className="chat-head">
            <div>
              <span>ERP AI 对话</span>
              <strong>智能分析与智能体创建</strong>
            </div>
            <button
              onClick={() => {
                setMessages([]);
                setChatInput("");
                setPendingAgentSource("");
                setError("");
              }}
            >
              返回入口
            </button>
          </div>
          <div className="chat-thread">
            {messages.map((message) => (
              <article className={`chat-message ${message.role}`} key={message.id}>
                <span>{message.role === "user" ? "你" : "AI"}</span>
                <div>
                  {message.role === "assistant" ? (
                    message.content ? <RenderedReport content={message.content} streaming={isStreaming && message.id === messages[messages.length - 1]?.id} /> : <span className="typing-caret">正在思考...</span>
                  ) : (
                    <p>{message.content}</p>
                  )}
                </div>
              </article>
            ))}
            {error ? <div className="stream-error">{error}</div> : null}
          </div>
          <div className="chat-composer">
            <textarea value={chatInput} onChange={(event) => setChatInput(event.target.value)} onKeyDown={handleChatKeyDown} placeholder="继续回答或补充要求" rows={2} />
            {pendingAgentSource && !isStreaming ? (
              <button disabled={agentSaving} onClick={saveAgent}>
                {agentSaving ? "保存中" : "加入智能体列表"}
              </button>
            ) : null}
            <button disabled={isStreaming || !chatInput.trim()} onClick={() => submit(chatInput)}>
              {isStreaming ? "生成中" : "发送"}
            </button>
          </div>
        </section>
      ) : (
        <>
          <AiAgentPanel agents={snapshot.aiAgents} refresh={refresh} />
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

function AiAgentPanel({ agents, refresh }: { agents: ErpAiAgent[]; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState<number | null>(null);

  async function act(agent: ErpAiAgent, action: "start" | "pause" | "run") {
    setBusy(agent.id);
    try {
      const response = await fetch(`/api/erp/agents/${agent.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      if (!response.ok) throw new Error("智能体操作失败");
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel ai-agent-panel">
      <PanelTitle title="智能体列表" />
      <div className="agent-grid">
        {agents.map((agent) => {
          const scope = safeJson(agent.scope_json) as { item_type_label?: string };
          const strategy = safeJson(agent.strategy_json) as { shortage_within_days?: number; supplier_rating?: string; max_order_amount?: number };
          const parsedSteps = safeJson(agent.steps_json);
          const steps = Array.isArray(parsedSteps) ? parsedSteps as Array<{ name?: string; type?: string }> : [];
          return (
            <article className={`agent-card ${agent.status}`} key={agent.id}>
              <div className="agent-card-head">
                <div>
                  <span>{agent.agent_no}</span>
                  <h3>{agent.name}</h3>
                </div>
                <strong>{agentStatusLabel(agent.status)}</strong>
              </div>
              <div className="agent-meta">
                <span>触发 <b>{agent.trigger_type}</b></span>
                <span>范围 <b>{scope.item_type_label ?? "ERP"}</b></span>
                <span>金额 <b>{strategy.max_order_amount ? money(strategy.max_order_amount) : "-"}</b></span>
                <span>供应商 <b>{strategy.supplier_rating ? `${strategy.supplier_rating} 级` : "-"}</b></span>
              </div>
              <div className="agent-steps">
                {steps.slice(0, 4).map((step, index) => (
                  <span key={`${agent.id}-${index}`}>{step.name ?? step.type}</span>
                ))}
              </div>
              <p>{agent.last_result ?? "尚未运行"}</p>
              <div className="agent-actions">
                <button disabled={busy === agent.id} onClick={() => act(agent, agent.status === "running" ? "pause" : "start")}>
                  {agent.status === "running" ? "停用" : "启动"}
                </button>
                <button disabled={busy === agent.id || agent.status !== "running"} onClick={() => act(agent, "run")}>
                  立即运行
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function AiDecisionPanel({
  decisions,
  refresh,
  setView
}: {
  decisions: ErpAiDecision[];
  refresh: () => Promise<void>;
  setView: (view: View) => void;
}) {
  const [busy, setBusy] = useState<number | null>(null);
  const visible = decisions.filter((decision) => decision.status === "pending" || decision.status === "failed" || decision.status === "executed" || decision.status === "rejected").slice(0, 6);
  const pending = visible.filter((decision) => decision.status === "pending").length;

  async function decide(decision: ErpAiDecision, action: "approve" | "reject" | "retry") {
    setBusy(decision.id);
    try {
      const response = await fetch(`/api/erp/ai-decisions/${decision.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action })
      });
      if (!response.ok) {
        throw new Error("决策处理失败");
      }
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="panel ai-decision-panel">
      <PanelTitle title="AI 辅助决策" action="采购订单" onAction={() => setView("purchase")} />
      <div className="decision-headline">
        <div>
          <span>事件驱动</span>
          <strong>{pending ? `${pending} 条待批准` : "当前无待批准建议"}</strong>
        </div>
        <p>系统根据库存、MRP、在途采购、销售需求、供应商等级、交期和应付风险构造上下文，由模型生成可审核的采购决策。</p>
      </div>

      {visible.length ? (
        <div className="ai-decision-grid">
          {visible.map((decision) => (
            <article className={`ai-decision-card ${decision.status}`} key={decision.id}>
              <div className="ai-decision-card-head">
                <div>
                  <span>{decision.decision_no}</span>
                  <h3>{decision.title}</h3>
                </div>
                <strong>{Math.round(decision.confidence * 100)}%</strong>
              </div>
              <p>{decision.summary}</p>
              <div className="decision-meta">
                <span>供应商 <b>{decision.supplier_name ?? "-"}</b></span>
                <span>金额 <b>{money(decision.estimated_amount)}</b></span>
                <span>状态 <b>{aiDecisionStatusLabel(decision.status)}</b></span>
              </div>
              <div className="decision-lines">
                {decision.lines.slice(0, 3).map((line) => (
                  <div key={`${decision.id}-${line.item_id}`}>
                    <span>{line.item_code}</span>
                    <strong>{line.qty.toFixed(1)} {line.unit}</strong>
                    <em>{money(line.amount)}</em>
                  </div>
                ))}
              </div>
              <div className="decision-reason">
                <span>依据</span>
                <p>{decision.reason}</p>
              </div>
              <div className="decision-risk">
                <span>风险</span>
                <p>{decision.risk}</p>
              </div>
              {decision.status === "pending" ? (
                <div className="decision-actions">
                  <button disabled={busy === decision.id} onClick={() => decide(decision, "reject")}>驳回</button>
                  <button disabled={busy === decision.id} onClick={() => decide(decision, "approve")}>批准生成草案</button>
                </div>
              ) : decision.status === "failed" ? (
                <div className="decision-actions">
                  <button disabled={busy === decision.id} onClick={() => decide(decision, "retry")}>重新评估</button>
                </div>
              ) : (
                <div className="decision-actions muted">
                  <span>{aiDecisionStatusLabel(decision.status)}</span>
                </div>
              )}
            </article>
          ))}
        </div>
      ) : (
        <div className="empty table-empty">当前没有 AI 辅助决策建议。库存、MRP 或在途采购变化后，系统会自动生成待审批建议。</div>
      )}
    </section>
  );
}

type ErpIntelligenceEntry = {
  id: string;
  title: string;
  category: string;
  score: number;
  level: "normal" | "watch" | "risk";
  summary: string;
  facts: string[];
  targetView: View;
};

function buildErpIntelligenceEntries(snapshot: ErpSnapshot): ErpIntelligenceEntry[] {
  const overdueSales = snapshot.salesOrders.filter((order) => order.status === "overdue").length;
  const overduePurchase = snapshot.purchaseOrders.filter((order) => order.status === "overdue").length;
  const mrpActions = snapshot.mrp.filter((row) => row.suggestion_type !== "none").length;
  const lowMarginProducts = snapshot.charts.marginByProduct.filter((row) => row.margin_rate < 25).length;
  const overdueArCustomers = snapshot.customers.filter((customer) => customer.overdue_amount > 0).length;
  const overdueApSuppliers = snapshot.suppliers.filter((supplier) => supplier.overdue_orders > 0 || supplier.ap_balance > 0).length;
  const worstMargin = snapshot.charts.marginByProduct.reduce<typeof snapshot.charts.marginByProduct[number] | undefined>(
    (worst, item) => (!worst || item.margin_rate < worst.margin_rate ? item : worst),
    undefined
  );

  return [
    {
      id: "sales-fulfillment",
      title: "销售履约分析",
      category: "订单收入",
      score: riskScore([overdueSales * 18, Math.max(0, snapshot.overview.activeSalesOrders - 8) * 4]),
      level: overdueSales ? "risk" : snapshot.overview.activeSalesOrders > 8 ? "watch" : "normal",
      summary: "汇总客户订单金额、发货进度和逾期状态，帮助判断交付承诺与收入确认压力。",
      facts: [`本月销售 ${money(snapshot.overview.monthSalesAmount)}`, `活跃销售 ${snapshot.overview.activeSalesOrders}`, `逾期销售 ${overdueSales}`],
      targetView: "sales"
    },
    {
      id: "inventory-mrp",
      title: "库存与 MRP 风险",
      category: "物料保障",
      score: riskScore([snapshot.overview.shortageItems * 25, snapshot.overview.lowStockItems * 12, mrpActions * 4]),
      level: snapshot.overview.shortageItems ? "risk" : snapshot.overview.lowStockItems ? "watch" : "normal",
      summary: "识别缺货、低库存、积压和 MRP 建议，辅助采购与生产补料优先级判断。",
      facts: [`缺货 ${snapshot.overview.shortageItems}`, `低库存 ${snapshot.overview.lowStockItems}`, `MRP 建议 ${mrpActions}`],
      targetView: "inventory"
    },
    {
      id: "ar-aging",
      title: "应收逾期分析",
      category: "回款风险",
      score: riskScore([snapshot.overview.overdueArAmount / 20000, overdueArCustomers * 12]),
      level: snapshot.overview.overdueArAmount > 0 ? "risk" : "normal",
      summary: "按客户查看应收余额和逾期金额，用于安排催收优先级和信用政策复核。",
      facts: [`应收余额 ${money(snapshot.overview.arBalance)}`, `逾期应收 ${money(snapshot.overview.overdueArAmount)}`, `逾期客户 ${overdueArCustomers}`],
      targetView: "finance"
    },
    {
      id: "purchase-receipt",
      title: "采购到货风险",
      category: "供应保障",
      score: riskScore([overduePurchase * 18, Math.max(0, snapshot.overview.activePurchaseOrders - 8) * 4]),
      level: overduePurchase ? "risk" : snapshot.overview.activePurchaseOrders > 8 ? "watch" : "normal",
      summary: "查看供应商订单金额、到货进度和逾期情况，辅助判断关键物料能否及时到位。",
      facts: [`本月采购 ${money(snapshot.overview.monthPurchaseAmount)}`, `活跃采购 ${snapshot.overview.activePurchaseOrders}`, `逾期采购 ${overduePurchase}`],
      targetView: "purchase"
    },
    {
      id: "margin",
      title: "成本毛利分析",
      category: "利润质量",
      score: riskScore([lowMarginProducts * 18, Math.max(0, 30 - snapshot.overview.grossMarginRate) * 4]),
      level: snapshot.overview.grossMarginRate < 25 || lowMarginProducts > 2 ? "watch" : "normal",
      summary: "对比销售收入、标准成本和毛利率，识别报价、成本或产品结构带来的利润压力。",
      facts: [`综合毛利 ${snapshot.overview.grossMarginRate}%`, `低毛利产品 ${lowMarginProducts}`, `最低项 ${worstMargin ? `${worstMargin.product} ${worstMargin.margin_rate}%` : "-"}`],
      targetView: "margin"
    },
    {
      id: "customer-credit",
      title: "客户信用与回款",
      category: "客户经营",
      score: riskScore([snapshot.customers.filter((customer) => customer.credit_level === "C").length * 15, overdueArCustomers * 10]),
      level: overdueArCustomers ? "watch" : "normal",
      summary: "结合客户信用等级、销售额、应收余额和逾期金额，辅助客户分层和授信复核。",
      facts: [`客户 ${snapshot.customers.length}`, `C 级客户 ${snapshot.customers.filter((customer) => customer.credit_level === "C").length}`, `逾期客户 ${overdueArCustomers}`],
      targetView: "customers"
    },
    {
      id: "supplier-finance",
      title: "供应商付款分析",
      category: "付款节奏",
      score: riskScore([snapshot.overview.overdueApAmount / 20000, overdueApSuppliers * 8]),
      level: snapshot.overview.overdueApAmount > 0 ? "watch" : "normal",
      summary: "观察供应商应付余额、逾期付款和供应交期，帮助平衡现金流与供应稳定性。",
      facts: [`应付余额 ${money(snapshot.overview.apBalance)}`, `逾期应付 ${money(snapshot.overview.overdueApAmount)}`, `关注供应商 ${overdueApSuppliers}`],
      targetView: "suppliers"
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
          <span>ERP 智能生成</span>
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
  const riskColumnIndex = table.columns.findIndex((column) => /逾期|缺货|低库存|积压|缺口|风险|overdue|shortage|risk/i.test(column));
  const values = valueColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[valueColumnIndex])).filter(Number.isFinite) : [];
  const riskValues = riskColumnIndex >= 0 ? table.rows.map((row) => parseNumber(row[riskColumnIndex])).filter(Number.isFinite) : [];
  const total = values.reduce((sum, value) => sum + value, 0);
  const riskTotal = riskValues.reduce((sum, value) => sum + value, 0);
  const topRow = values.length && valueColumnIndex >= 0
    ? table.rows.reduce((best, row) => (parseNumber(row[valueColumnIndex]) > parseNumber(best[valueColumnIndex]) ? row : best), table.rows[0])
    : undefined;

  return [
    { label: "统计对象", value: table.rows.length, hint: "项", level: "normal" },
    { label: table.columns[valueColumnIndex] ?? "合计", value: total, hint: "累计", level: total > 0 ? "watch" : "normal" },
    { label: "风险金额/数量", value: riskTotal, hint: "需关注", level: riskTotal > 0 ? "risk" : "normal" },
    { label: "最高项", value: topRow?.[0] ?? "-", hint: topRow && valueColumnIndex >= 0 ? `${topRow[valueColumnIndex]}` : "无", level: "normal" }
  ];
}

function findNumericColumn(table: Extract<ReportBlock, { type: "table" }>) {
  const preferred = table.columns.findIndex((column) => /金额|余额|收入|成本|毛利|数量|次数|订单|缺口|合计|count|total/i.test(column));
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

function Overview({ snapshot, setView }: { snapshot: ErpSnapshot; setView: (view: View) => void }) {
  const cards = [
    ["本月销售", money(snapshot.overview.monthSalesAmount), "", "cyan"],
    ["本月采购", money(snapshot.overview.monthPurchaseAmount), "", "blue"],
    ["销售订单", snapshot.overview.activeSalesOrders, "张", "green"],
    ["采购订单", snapshot.overview.activePurchaseOrders, "张", "amber"],
    ["库存健康", snapshot.overview.inventoryHealth, "分", snapshot.overview.inventoryHealth >= 80 ? "green" : "amber"],
    ["低库存", snapshot.overview.lowStockItems, "项", snapshot.overview.lowStockItems ? "red" : "green"],
    ["应收余额", money(snapshot.overview.arBalance), "", "violet"],
    ["毛利率", snapshot.overview.grossMarginRate, "%", snapshot.overview.grossMarginRate >= 30 ? "green" : "amber"]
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

      <section className="panel erp-chain-panel">
        <PanelTitle title="经营链路" />
        <div className="erp-chain">
          {[
            ["客户需求", snapshot.overview.activeSalesOrders, "张销售订单"],
            ["物料需求", snapshot.mrp.filter((row) => row.suggestion_type !== "none").length, "条建议"],
            ["采购到货", snapshot.overview.activePurchaseOrders, "张采购订单"],
            ["库存保障", snapshot.overview.inventoryHealth, "健康分"],
            ["应收应付", money(snapshot.overview.arBalance - snapshot.overview.apBalance), "净额"],
            ["毛利分析", `${snapshot.overview.grossMarginRate}%`, "综合毛利率"]
          ].map(([label, value, hint], index) => (
            <article className="erp-chain-step" key={label}>
              <span>{String(index + 1).padStart(2, "0")}</span>
              <strong>{value}</strong>
              <em>{label}</em>
              <small>{hint}</small>
            </article>
          ))}
        </div>
      </section>

      <div className="overview-grid">
        <section className="panel">
          <PanelTitle title="销售趋势" action="销售订单" onAction={() => setView("sales")} />
          <AmountBars data={snapshot.charts.salesTrend} color="cyan" />
        </section>
        <section className="panel">
          <PanelTitle title="现金流" action="应收应付" onAction={() => setView("finance")} />
          <CashBars data={snapshot.charts.cashTrend} />
        </section>
        <section className="panel">
          <PanelTitle title="库存风险" action="库存" onAction={() => setView("inventory")} />
          <RiskDonut data={snapshot.charts.inventoryRisk} />
        </section>
        <section className="panel">
          <PanelTitle title="低毛利产品" action="成本毛利" onAction={() => setView("margin")} />
          <MarginRanks data={snapshot.charts.marginByProduct} />
        </section>
      </div>
    </div>
  );
}

function Customers({ customers }: { customers: ErpCustomer[] }) {
  return (
    <section className="panel full-panel">
      <PanelTitle title="客户管理" />
      <div className="table erp-table">
        <div className="table-row table-head">
          <span>客户</span>
          <span>行业/区域</span>
          <span>信用</span>
          <span>销售额</span>
          <span>应收余额</span>
          <span>逾期</span>
          <span>账期</span>
        </div>
        {customers.map((item) => (
          <div className="table-row" key={item.id}>
            <span>{item.name}</span>
            <span>{item.industry} / {item.region}</span>
            <span><ErpBadge status={item.credit_level} /></span>
            <span>{money(item.sales_amount)}</span>
            <span>{money(item.ar_balance)}</span>
            <span className={item.overdue_amount > 0 ? "erp-risk-text" : ""}>{money(item.overdue_amount)}</span>
            <span>{item.payment_terms}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function SalesOrders({ orders }: { orders: ErpSalesOrder[] }) {
  return (
    <div className="erp-card-grid">
      {orders.map((order) => (
        <article className={`erp-order-card ${order.status}`} key={order.id}>
          <div className="mes-card-head">
            <div>
              <strong>{order.sales_order_no}</strong>
              <span>{order.customer_name}</span>
            </div>
            <ErpBadge status={order.status} />
          </div>
          <Progress value={order.fulfillment_rate ?? 0} />
          <div className="mes-card-grid">
            <span>金额 <b>{money(order.total_amount)}</b></span>
            <span>行数 <b>{order.line_count}</b></span>
            <span>订购 <b>{order.ordered_qty}</b></span>
            <span>需求 <b>{formatDate(order.required_date)}</b></span>
          </div>
        </article>
      ))}
    </div>
  );
}

function Items({ items, mrp }: { items: ErpItem[]; mrp: ErpMrpSuggestion[] }) {
  return (
    <div className="view-stack">
      <section className="panel full-panel">
        <PanelTitle title="物料主数据" />
        <div className="table erp-table">
          <div className="table-row table-head">
            <span>物料</span>
            <span>类型</span>
            <span>规格</span>
            <span>成本/售价</span>
            <span>可用库存</span>
            <span>安全/再订货</span>
            <span>状态</span>
          </div>
          {items.map((item) => (
            <div className="table-row" key={item.id}>
              <span>{item.item_code} / {item.name}</span>
              <span>{itemTypeLabel(item.item_type)}</span>
              <span>{item.specification}</span>
              <span>{money(item.standard_cost)} / {item.sale_price ? money(item.sale_price) : "-"}</span>
              <span>{item.qty_available.toFixed(1)} {item.unit}</span>
              <span>{item.safety_stock} / {item.reorder_point}</span>
              <span><ErpBadge status={item.stock_status} /></span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel full-panel">
        <PanelTitle title="物料需求计划" />
        <MrpTable rows={mrp} />
      </section>
    </div>
  );
}

function Bom({ lines }: { lines: ErpBomLine[] }) {
  const groups = groupBy(lines, (line) => line.parent_item);
  return (
    <div className="erp-bom-grid">
      {Object.entries(groups).map(([parent, group]) => (
        <section className="panel" key={parent}>
          <PanelTitle title={parent} />
          <div className="bom-lines">
            {group.map((line) => (
              <div key={line.id}>
                <span>{line.component_code}</span>
                <strong>{line.component_item}</strong>
                <em>{line.qty_per} / 损耗 {(line.scrap_rate * 100).toFixed(1)}%</em>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Suppliers({ suppliers }: { suppliers: ErpSupplier[] }) {
  return (
    <section className="panel full-panel">
      <PanelTitle title="供应商管理" />
      <div className="table erp-table">
        <div className="table-row table-head">
          <span>供应商</span>
          <span>品类/区域</span>
          <span>等级</span>
          <span>交期</span>
          <span>采购额</span>
          <span>应付余额</span>
          <span>逾期订单</span>
        </div>
        {suppliers.map((item) => (
          <div className="table-row" key={item.id}>
            <span>{item.name}</span>
            <span>{item.category} / {item.region}</span>
            <span><ErpBadge status={item.rating} /></span>
            <span>{item.lead_time_days} 天</span>
            <span>{money(item.purchase_amount)}</span>
            <span>{money(item.ap_balance)}</span>
            <span className={item.overdue_orders > 0 ? "erp-risk-text" : ""}>{item.overdue_orders}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function PurchaseOrders({ orders }: { orders: ErpPurchaseOrder[] }) {
  return (
    <div className="erp-card-grid">
      {orders.map((order) => (
        <article className={`erp-order-card ${order.status}`} key={order.id}>
          <div className="mes-card-head">
            <div>
              <strong>{order.purchase_order_no}</strong>
              <span>{order.supplier_name}</span>
            </div>
            <ErpBadge status={order.status} />
          </div>
          <Progress value={order.receipt_rate ?? 0} />
          <div className="mes-card-grid">
            <span>金额 <b>{money(order.total_amount)}</b></span>
            <span>行数 <b>{order.line_count}</b></span>
            <span>采购 <b>{order.ordered_qty}</b></span>
            <span>预计 <b>{formatDate(order.expected_date)}</b></span>
          </div>
        </article>
      ))}
    </div>
  );
}

function Inventory({ balances, movements }: { balances: ErpInventoryBalance[]; movements: ErpInventoryMovement[] }) {
  return (
    <div className="view-stack">
      <section className="panel full-panel">
        <PanelTitle title="库存余额" />
        <div className="table erp-table">
          <div className="table-row table-head">
            <span>物料</span>
            <span>仓库</span>
            <span>现有</span>
            <span>预留</span>
            <span>可用</span>
            <span>安全库存</span>
            <span>状态</span>
          </div>
          {balances.map((item) => (
            <div className="table-row" key={item.id}>
              <span>{item.item_code} / {item.item_name}</span>
              <span>{item.warehouse_name}</span>
              <span>{item.qty_on_hand.toFixed(1)}</span>
              <span>{item.qty_reserved.toFixed(1)}</span>
              <span>{item.qty_available.toFixed(1)}</span>
              <span>{item.safety_stock}</span>
              <span><ErpBadge status={item.stock_status} /></span>
            </div>
          ))}
        </div>
      </section>
      <section className="panel full-panel">
        <PanelTitle title="出入库流水" />
        <MovementTable rows={movements} />
      </section>
    </div>
  );
}

function Finance({ ar, ap, snapshot }: { ar: ErpArInvoice[]; ap: ErpApInvoice[]; snapshot: ErpSnapshot }) {
  return (
    <div className="view-stack">
      <div className="metric-grid finance-metrics">
        {[
          ["应收余额", money(snapshot.overview.arBalance), "", "violet"],
          ["应收逾期", money(snapshot.overview.overdueArAmount), "", snapshot.overview.overdueArAmount ? "red" : "green"],
          ["应付余额", money(snapshot.overview.apBalance), "", "blue"],
          ["应付逾期", money(snapshot.overview.overdueApAmount), "", snapshot.overview.overdueApAmount ? "amber" : "green"]
        ].map(([label, value, unit, color]) => (
          <article className={`metric-card ${color}`} key={label}>
            <span>{label}</span>
            <strong>{value}<small>{unit}</small></strong>
          </article>
        ))}
      </div>
      <div className="overview-grid">
        <InvoiceTable title="应收账款" rows={ar} type="ar" />
        <InvoiceTable title="应付账款" rows={ap} type="ap" />
      </div>
    </div>
  );
}

function Margin({ margins, snapshot }: { margins: ErpMarginSnapshot[]; snapshot: ErpSnapshot }) {
  return (
    <div className="view-stack">
      <section className="panel">
        <PanelTitle title="产品毛利排行" />
        <MarginRanks data={snapshot.charts.marginByProduct} />
      </section>
      <section className="panel full-panel">
        <PanelTitle title="低毛利订单明细" />
        <div className="table erp-table">
          <div className="table-row table-head">
            <span>销售订单</span>
            <span>产品</span>
            <span>收入</span>
            <span>标准成本</span>
            <span>毛利</span>
            <span>毛利率</span>
            <span>时间</span>
          </div>
          {margins.map((item) => (
            <div className="table-row" key={item.id}>
              <span>{item.sales_order_no}</span>
              <span>{item.item_name}</span>
              <span>{money(item.revenue)}</span>
              <span>{money(item.standard_cost)}</span>
              <span>{money(item.gross_margin)}</span>
              <span className={item.gross_margin_rate < 20 ? "erp-risk-text" : ""}>{item.gross_margin_rate.toFixed(1)}%</span>
              <span>{formatDate(item.snapshot_at)}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function MrpTable({ rows }: { rows: ErpMrpSuggestion[] }) {
  return (
    <div className="table erp-table">
      <div className="table-row table-head">
        <span>物料</span>
        <span>类型</span>
        <span>需求</span>
        <span>库存</span>
        <span>在途</span>
        <span>缺口</span>
        <span>建议</span>
      </div>
      {rows.map((row) => (
        <div className="table-row" key={row.id}>
          <span>{row.item_code} / {row.item_name}</span>
          <span>{itemTypeLabel(row.item_type)}</span>
          <span>{row.demand_qty.toFixed(1)}</span>
          <span>{row.on_hand_qty.toFixed(1)}</span>
          <span>{row.incoming_qty.toFixed(1)}</span>
          <span className={row.shortage_qty > 0 ? "erp-risk-text" : ""}>{row.shortage_qty.toFixed(1)}</span>
          <span>{suggestionLabel(row.suggestion_type)} {row.suggested_order_qty || ""}</span>
        </div>
      ))}
    </div>
  );
}

function MovementTable({ rows }: { rows: ErpInventoryMovement[] }) {
  return (
    <div className="table erp-table">
      <div className="table-row table-head">
        <span>流水</span>
        <span>物料</span>
        <span>仓库</span>
        <span>类型</span>
        <span>数量</span>
        <span>来源</span>
        <span>时间</span>
      </div>
      {rows.map((row) => (
        <div className="table-row" key={row.id}>
          <span>{row.movement_no}</span>
          <span>{row.item_name}</span>
          <span>{row.warehouse_name}</span>
          <span>{movementLabel(row.movement_type)}</span>
          <span className={row.qty < 0 ? "erp-risk-text" : ""}>{row.qty.toFixed(1)}</span>
          <span>{row.reference_no}</span>
          <span>{formatDate(row.moved_at)}</span>
        </div>
      ))}
    </div>
  );
}

function InvoiceTable({ title, rows, type }: { title: string; rows: Array<ErpArInvoice | ErpApInvoice>; type: "ar" | "ap" }) {
  return (
    <section className="panel">
      <PanelTitle title={title} />
      <div className="finance-list">
        {rows.slice(0, 16).map((row) => (
          <article className={`finance-line ${row.status}`} key={row.id}>
            <div>
              <strong>{row.invoice_no}</strong>
              <span>{type === "ar" ? (row as ErpArInvoice).customer_name : (row as ErpApInvoice).supplier_name}</span>
            </div>
            <div>
              <b>{money(row.balance)}</b>
              <small>{invoiceStatusLabel(row.status)} / {formatDate(row.due_date)}</small>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function AmountBars({ data, color }: { data: Array<{ day: string; amount: number }>; color: "cyan" | "amber" }) {
  const max = Math.max(1, ...data.map((item) => item.amount));
  return (
    <div className="erp-bars">
      {data.map((item) => (
        <div className="erp-bar-day" key={item.day}>
          <i className={color} style={{ height: `${Math.max(5, (item.amount / max) * 100)}%` }} />
          <span>{item.day}</span>
        </div>
      ))}
    </div>
  );
}

function CashBars({ data }: { data: ErpSnapshot["charts"]["cashTrend"] }) {
  const max = Math.max(1, ...data.map((item) => Math.max(item.receipts, item.payments)));
  return (
    <div className="erp-bars">
      {data.map((item) => (
        <div className="erp-bar-day cash" key={item.day}>
          <i className="green" style={{ height: `${Math.max(5, (item.receipts / max) * 100)}%` }} />
          <i className="red" style={{ height: `${Math.max(5, (item.payments / max) * 100)}%` }} />
          <span>{item.day}</span>
        </div>
      ))}
    </div>
  );
}

function RiskDonut({ data }: { data: ErpSnapshot["charts"]["inventoryRisk"] }) {
  const total = data.reduce((sum, item) => sum + item.count, 0) || 1;
  return (
    <div className="erp-risk-grid">
      {data.map((item) => (
        <article className={item.status} key={item.status}>
          <strong>{item.count}</strong>
          <span>{stockStatusLabel(item.status)}</span>
          <i style={{ width: `${(item.count / total) * 100}%` }} />
        </article>
      ))}
    </div>
  );
}

function MarginRanks({ data }: { data: ErpSnapshot["charts"]["marginByProduct"] }) {
  const max = Math.max(1, ...data.map((item) => item.revenue));
  return (
    <div className="defect-bars">
      {data.map((item) => (
        <div className="defect-row" key={item.product}>
          <span>{item.product}</span>
          <div><i style={{ width: `${(item.revenue / max) * 100}%` }} /></div>
          <b className={item.margin_rate < 25 ? "erp-risk-text" : ""}>{item.margin_rate}%</b>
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

function PanelTitle({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="panel-title">
      <h2>{title}</h2>
      {action && <button onClick={onAction}>{action}</button>}
    </div>
  );
}

function ErpBadge({ status }: { status: string }) {
  return <span className={`erp-badge ${status}`}>{statusLabel(status)}</span>;
}

function groupBy<T>(items: T[], pick: (item: T) => string) {
  return items.reduce<Record<string, T[]>>((groups, item) => {
    const key = pick(item);
    groups[key] = groups[key] ?? [];
    groups[key].push(item);
    return groups;
  }, {});
}

function riskScore(values: number[]) {
  return Math.round(Math.max(0, Math.min(100, values.reduce((sum, value) => sum + Math.max(0, value), 0))));
}

function statusLabel(status: string) {
  const labels: Record<string, string> = {
    A: "A",
    B: "B",
    C: "C",
    confirmed: "已确认",
    partially_shipped: "部分发货",
    shipped: "已发货",
    released: "已下达",
    partially_received: "部分到货",
    received: "已到货",
    closed: "关闭",
    overdue: "逾期",
    cancelled: "取消",
    normal: "正常",
    low: "低库存",
    shortage: "缺货",
    excess: "积压"
  };
  return labels[status] ?? status;
}

function itemTypeLabel(type: string) {
  return { raw: "原材料", semi: "半成品", finished: "成品", tooling: "刀具", consumable: "辅料" }[type] ?? type;
}

function suggestionLabel(type: string) {
  return { purchase: "建议采购", produce: "建议生产", none: "无缺口" }[type] ?? type;
}

function movementLabel(type: string) {
  return {
    purchase_receipt: "采购入库",
    sales_shipment: "销售出库",
    adjustment_in: "调整入库",
    adjustment_out: "调整出库",
    production_issue: "生产发料",
    production_receipt: "成品入库"
  }[type] ?? type;
}

function invoiceStatusLabel(status: string) {
  return { open: "未结", partial: "部分", paid: "已结", overdue: "逾期" }[status] ?? status;
}

function aiDecisionStatusLabel(status: string) {
  return { pending: "待批准", executed: "已生成草案", rejected: "已驳回", skipped: "已跳过", failed: "失败" }[status] ?? status;
}

function agentStatusLabel(status: string) {
  return { running: "运行中", paused: "已停用", error: "异常" }[status] ?? status;
}

function safeJson(value: string) {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return {};
  }
}

function looksLikeAgentRequest(value: string) {
  return /智能体|agent|自动|创建|新建|定时|周期|每天|每周|每月|触发|监控|由我审批|生成草案|当.+时|如果.+就/.test(value);
}

function stockStatusLabel(status: string) {
  return { normal: "正常", low: "低库存", shortage: "缺货", excess: "积压" }[status] ?? status;
}

function money(value: number | string) {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return String(value);
  if (Math.abs(amount) >= 10000) return `¥${(amount / 10000).toFixed(1)}万`;
  return `¥${Math.round(amount).toLocaleString("zh-CN")}`;
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString("zh-CN", { hour12: false });
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" });
}
