"use client";

import { useEffect, useMemo, useState } from "react";
import styles from "./slides.module.css";

const slides = [
  { id: "cover", kicker: "Enterprise Agent", title: "企业智能体解决方案", claim: "从预定义流程，走向目标导向的动态执行" },
  { id: "thesis", kicker: "01 / 主命题", title: "企业 AI 落地的难点，不是模型不强", claim: "真正的落地瓶颈，是 AI 缺少企业业务上下文、实时状态、可调用工具和私有经营逻辑。" },
  { id: "workflow", kicker: "02 / Workflow", title: "Workflow 的核心，是用预定义流程组织工作", claim: "它适合稳定、确定、可提前建模的业务，但真实经营越来越多地发生在预设流程之外。" },
  { id: "copilot", kicker: "03 / Copilot", title: "Copilot 让流程中的节点更聪明", claim: "它提升个人和局部环节效率，但流程本身仍然是固定的。" },
  { id: "agent", kicker: "04 / Agent", title: "Agent 的核心，是目标导向的动态执行", claim: "它先理解目标，再根据上下文、知识、工具和策略组织任务路径。" },
  { id: "compare", kicker: "05 / 本质差异", title: "三种模式的差异，不是智能程度，而是组织方式", claim: "从“流程是否走完”，转向“目标是否完成”。" },
  { id: "anatomy", kicker: "06 / Agent 构成", title: "Agent 的执行力来自业务上下文基础设施", claim: "知识决定判断边界，状态提供实时感知，工具赋予行动能力，技能沉淀企业独有逻辑。" },
  { id: "loop", kicker: "07 / Business AI OS", title: "企业 Agent 是覆盖感知、决策、执行、反馈的业务操作系统", claim: "目标进入 Agent 后，流程不再被提前画死，而是在治理约束下动态生成、执行和沉淀。" },
  { id: "case", kicker: "08 / 典型场景", title: "一个业务目标，触发跨系统动态执行", claim: "以制造企业交付延迟为例，Agent 不需要预先定义所有异常流程，也能围绕目标组织分析与行动。" },
  { id: "value", kicker: "09 / 总结", title: "企业智能体构建的是企业 AI 共生体", claim: "它不是做现有流程的自动化，而是让 AI 可以感知企业、调用工具、吸收经验，并围绕目标持续执行。" }
];

const transitionModes = [
  ["业务上下文缺失", "AI 不懂企业", "客户、产品、权限、流程、战略和经营逻辑没有进入模型上下文"],
  ["执行闭环缺失", "AI 只能建议", "大量应用停留在问答和内容生成，无法跨系统推动业务结果"],
  ["组织能力缺失", "Know-how 难复制", "绩优经验、判断条件、行动策略和质量标准没有被工程化"]
];

const workflowLimits = [
  ["固定节点", "路径在流程设计阶段被提前确定"],
  ["固定表单", "输入被压缩成预设字段"],
  ["固定规则", "分支依赖事先配置"],
  ["异常外溢", "未覆盖场景回到线下协调"]
];

const copilotItems = [
  ["写", "邮件、报告、方案"],
  ["查", "制度、资料、知识"],
  ["读", "会议、文档、数据"],
  ["填", "表单、摘要、说明"]
];

const compareRows = [
  ["起点", "流程定义", "流程节点", "业务目标"],
  ["路径", "固定节点流转", "局部辅助", "动态规划"],
  ["智能位置", "规则与配置", "某个环节", "任务全链路"],
  ["异常处理", "跳出流程", "提示或建议", "重新规划或请求确认"],
  ["结果标准", "流程走完", "节点更快", "目标完成"]
];

const anatomyItems = [
  ["知识", "业务规则与权责边界", "章程、制度、审批权限、SOP、风险红线、历史案例"],
  ["状态", "统一业务事件层", "订单、库存、排产、告警、设备状态、质量异常与经营指标"],
  ["工具", "可调用执行接口", "采购、工单、审批、通知、系统写回、设备控制与外部服务"],
  ["技能", "私有经营逻辑", "定价、风控、调度、优先级、绩优经验与行业 Know-how"]
];

const loopNodes = ["感知", "决策", "执行", "反馈", "验证", "审计", "沉淀"];

const caseSystems = ["订单", "库存", "排产", "设备", "质检"];
const valueItems = ["运行数据建模", "操作接口工具化", "经验知识技能化", "统计报表生成", "目标导向自动化", "企业 AI 共生体"];

function cx(...names: Array<string | false | undefined>) {
  return names.filter(Boolean).join(" ");
}

export default function SlidesPage() {
  const [active, setActive] = useState(0);
  const current = slides[active];
  const progress = useMemo(() => `${((active + 1) / slides.length) * 100}%`, [active]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        setActive((index) => Math.min(index + 1, slides.length - 1));
      }

      if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault();
        setActive((index) => Math.max(index - 1, 0));
      }

      if (event.key === "Home") setActive(0);
      if (event.key === "End") setActive(slides.length - 1);
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const go = (direction: -1 | 1) => {
    setActive((index) => Math.max(0, Math.min(index + direction, slides.length - 1)));
  };

  return (
    <main className={styles.stage}>
      <div className={styles.aurora} aria-hidden="true" />
      <header className={styles.chrome}>
        <div>
          <span className={styles.systemLabel}>企业智能体解决方案</span>
          <strong>{current.kicker}</strong>
        </div>
        <nav className={styles.moduleNav} aria-label="一级模块">
          <a className={styles.activeModule} href="/slides">演示文档</a>
          <a href="/scada">SCADA</a>
          <a href="/mes">MES</a>
          <a href="/erp">ERP</a>
        </nav>
        <div className={styles.progressTrack} aria-hidden="true">
          <span style={{ width: progress }} />
        </div>
        <div className={styles.counter}>
          {String(active + 1).padStart(2, "0")} / {String(slides.length).padStart(2, "0")}
        </div>
      </header>

      <section className={styles.slideShell} aria-live="polite">
        {current.id === "cover" && <CoverSlide />}
        {current.id === "thesis" && <ThesisSlide />}
        {current.id === "workflow" && <WorkflowSlide />}
        {current.id === "copilot" && <CopilotSlide />}
        {current.id === "agent" && <AgentSlide />}
        {current.id === "compare" && <CompareSlide />}
        {current.id === "anatomy" && <AnatomySlide />}
        {current.id === "loop" && <LoopSlide />}
        {current.id === "case" && <CaseSlide />}
        {current.id === "value" && <ValueSlide />}
      </section>

      <nav className={styles.controls} aria-label="演示页导航">
        <button type="button" onClick={() => go(-1)} disabled={active === 0} aria-label="上一页">
          ‹
        </button>
        <div className={styles.dots} aria-label="页码">
          {slides.map((slide, index) => (
            <button
              key={slide.id}
              type="button"
              aria-label={`第 ${index + 1} 页`}
              aria-current={index === active ? "page" : undefined}
              onClick={() => setActive(index)}
            />
          ))}
        </div>
        <button type="button" onClick={() => go(1)} disabled={active === slides.length - 1} aria-label="下一页">
          ›
        </button>
      </nav>
    </main>
  );
}

function SlideIntro({ kicker, title, claim }: { kicker: string; title: string; claim: string }) {
  return (
    <div className={styles.introBlock}>
      <span className={styles.kicker}>{kicker}</span>
      <h1>{title}</h1>
      <p>{claim}</p>
    </div>
  );
}

function CoverSlide() {
  return (
    <article className={cx(styles.slide, styles.coverSlide)}>
      <div className={styles.coverCopy}>
        <span className={styles.kicker}>Enterprise Agent</span>
        <h1>企业智能体解决方案</h1>
        <p>从预定义流程，走向目标导向的动态执行</p>
      </div>
      <div className={styles.coreVisual} aria-hidden="true">
        <div className={styles.orbitRing} />
        <div className={styles.orbitRing} />
        <div className={styles.agentCore}>
          <span>Agent</span>
          <strong>目标导向执行</strong>
        </div>
        {["知识", "状态", "工具", "技能", "目标", "治理"].map((item, index) => (
          <i key={item} className={styles.orbitNode} style={{ "--node-index": index } as React.CSSProperties}>
            {item}
          </i>
        ))}
      </div>
    </article>
  );
}

function ThesisSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="01 / 主命题" title="企业 AI 落地的难点，不是模型不强" claim="真正的落地瓶颈，是 AI 缺少企业业务上下文、实时状态、可调用工具和私有经营逻辑。" />
      <div className={styles.evolution}>
        {transitionModes.map(([mode, label, text], index) => (
          <div key={mode} className={styles.evolutionStep}>
            <span>0{index + 1}</span>
            <strong>{mode}</strong>
            <b>{label}</b>
            <p>{text}</p>
          </div>
        ))}
      </div>
      <p className={cx(styles.statement, styles.tightStatement)}>企业智能体项目的本质，是把企业真实做事方式变成 AI 可复用、可验证、可执行的组织资产。</p>
    </article>
  );
}

function WorkflowSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="02 / Workflow" title="Workflow 的核心，是让业务沿预定义流程流转" claim="它适合稳定、确定、可提前建模的业务，但真实业务越来越多地发生在预设流程之外。" />
      <p className={cx(styles.statement, styles.tightStatement)}>预定义流程的假设是：企业工作可以被提前建模成固定节点、固定表单、固定规则和固定审批链。</p>
      <div className={styles.frictionGrid}>
        {workflowLimits.map(([title, text], index) => (
          <section key={title} className={styles.frictionItem}>
            <span>0{index + 1}</span>
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ))}
      </div>
    </article>
  );
}

function CopilotSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="03 / Copilot" title="Copilot 让流程中的节点更聪明" claim="它提升个人和局部环节效率，但流程本身仍然是固定的。" />
      <div className={styles.maturity}>
        {copilotItems.map(([title, text], index) => (
          <section key={title} className={styles.maturityStep}>
            <span>能力 {index + 1}</span>
            <h2>{title}</h2>
            <p>{text}</p>
          </section>
        ))}
      </div>
      <p className={cx(styles.statement, styles.tightStatement)}>Copilot 是“节点增强”，不是“流程重构”。</p>
    </article>
  );
}

function AgentSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="04 / Agent" title="Agent 的核心，是目标导向的动态执行" claim="它先理解目标，再根据上下文、知识、工具和策略组织任务路径。" />
      <div className={cx(styles.definitionVisual, styles.agentDefinitionVisual)}>
        <div className={styles.definitionCore}>
          <span>业务目标</span>
          <strong>动态执行</strong>
        </div>
        {["理解目标", "感知状态", "调用知识", "选择工具", "执行动作", "结果反馈"].map((node, index) => (
          <div key={node} className={styles.definitionNode} style={{ "--node-index": index } as React.CSSProperties}>
            {node}
          </div>
        ))}
      </div>
    </article>
  );
}

function CompareSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="05 / 本质差异" title="三种模式的差异，不是智能程度，而是组织方式" claim="从“流程是否走完”，转向“目标是否完成”。" />
      <div className={cx(styles.compareRows, styles.compareRowsFour)}>
        <div>
          <strong>维度</strong>
          <span>Workflow</span>
          <span>Copilot</span>
          <b>Agent</b>
        </div>
        {compareRows.map(([label, workflow, copilot, agent]) => (
          <div key={label}>
            <strong>{label}</strong>
            <span>{workflow}</span>
            <span>{copilot}</span>
            <b>{agent}</b>
          </div>
        ))}
      </div>
    </article>
  );
}

function AnatomySlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="06 / Agent 构成" title="Agent 的执行力来自四个核心能力" claim="知识决定判断边界，状态提供实时感知，工具赋予行动能力，技能沉淀企业独有逻辑。" />
      <div className={styles.anatomyGrid}>
        {anatomyItems.map(([title, subtitle, text], index) => (
          <section key={title} className={styles.anatomyItem}>
            <span>0{index + 1}</span>
            <h2>{title}</h2>
            <strong>{subtitle}</strong>
            <p>{text}</p>
          </section>
        ))}
      </div>
    </article>
  );
}

function LoopSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="07 / Business AI OS" title="企业 Agent 是覆盖感知、决策、执行、反馈的业务操作系统" claim="目标进入 Agent 后，流程不再被提前画死，而是在治理约束下动态生成、执行和沉淀。" />
      <div className={styles.loopTrack}>
        {loopNodes.map((node, index) => (
          <div key={node} className={styles.loopNode}>
            <span>{String(index + 1).padStart(2, "0")}</span>
            <strong>{node}</strong>
          </div>
        ))}
      </div>
      <p className={styles.statement}>Business AI OS 连接业务语义、事件状态、工具接口、Skills、Memory、RAG、权限治理和审计追溯。</p>
    </article>
  );
}

function CaseSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="08 / 典型场景" title="一个业务目标，触发跨系统动态执行" claim="以制造企业交付延迟为例，Agent 不需要预先定义所有异常流程，也能围绕目标组织分析与行动。" />
      <div className={styles.caseBoard}>
        <div className={styles.caseQuestion}>目标：解释本周交付延迟，并给出可执行处理方案</div>
        <div className={styles.systemStack}>
          {caseSystems.map((item) => (
            <span key={item}>{item}状态</span>
          ))}
        </div>
        <div className={styles.caseAgent}>
          <span>Agent</span>
          <strong>动态组织任务</strong>
        </div>
        <div className={styles.actionList}>
          <b>输出</b>
          <span>定位延迟主因</span>
          <span>识别受影响订单</span>
          <span>发起补救动作</span>
          <span>沉淀新的处理策略</span>
        </div>
      </div>
    </article>
  );
}

function ValueSlide() {
  return (
    <article className={styles.slide}>
      <SlideIntro kicker="09 / 总结" title="企业智能体构建的是企业 AI 共生体" claim="它不是做现有流程的自动化，而是让 AI 可以感知企业、调用工具、吸收经验，并围绕目标持续执行。" />
      <div className={styles.valueGrid}>
        {valueItems.map((item) => (
          <span key={item}>{item}</span>
        ))}
      </div>
      <div className={styles.roadmap}>
        {["状态让 AI 感知", "工具让 AI 行动", "技能补足 AI 专业", "目标驱动任务闭环"].map((item, index) => (
          <div key={item}>
            <span>作用 {index + 1}</span>
            <strong>{item}</strong>
          </div>
        ))}
      </div>
    </article>
  );
}
