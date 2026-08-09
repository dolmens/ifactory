# iFactory 工业数字化与企业智能体演示平台

iFactory 是一个面向制造企业的工业数字化演示平台，用于展示 SCADA、MES、ERP 三类企业运行系统如何与企业智能体能力结合。

项目当前包含两部分：

- 工业数字化 Demo：覆盖 SCADA、MES、ERP 三个模块，使用本地模拟数据呈现设备、生产执行和经营资源状态。
- 企业智能体演示文档：以 HTML5 slides 的形式介绍企业智能体从 Workflow、Copilot 到 Agent 的演进，以及知识、状态、工具、技能如何构成企业 AI 共生体。

系统不连接真实 PLC、传感器、工业总线或企业生产系统，所有业务数据均由项目内置的仿真逻辑生成，适合用于方案演示、概念验证和客户沟通。

## 功能模块

### 演示文档

路径：`/slides`

HTML5 形式的企业智能体演示文档，核心观点包括：

- 企业 AI 落地难点不是模型不强，而是缺少业务上下文、实时状态、可调用工具和私有经营逻辑。
- Workflow 是预定义流程，Copilot 是流程节点增强，Agent 是目标导向的动态执行。
- 企业 Agent 的执行力来自知识、状态、工具和技能。
- 企业智能体不是做旧流程自动化，而是构建企业 AI 共生体。

### SCADA

路径：`/scada`

用于展示金属件加工车间的现场监控能力，包括：

- 车间运行总览
- 工艺流程可视化
- 设备状态与控制
- 报警与事件
- 自动控制规则
- 工艺参数趋势
- 智能分析入口

### MES

路径：`/mes`

用于展示生产执行过程，包括：

- 生产任务
- 工单
- 工序执行
- 排产看板
- 生产报工
- 质量检验
- 批次追溯
- 智能报表生成

### ERP

路径：`/erp`

用于展示企业经营资源管理能力，包括：

- 经营总览
- 客户与销售订单
- 物料与 BOM
- 供应商与采购订单
- 库存
- 应收应付
- 成本毛利
- 智能分析中心

## 企业 Skill 示例

项目在 `docs/example-skills/` 下提供了几个企业 Skill 文档示例，用于说明企业如何将专业判断逻辑、经营规则、岗位经验和最佳实践封装成 Agent 可调用的能力模块。

当前示例包括：

- 交付风险评估 Skill
- 报价毛利校验 Skill
- 库存健康度判断 Skill
- 经营指标归因 Skill

## 主题切换

SCADA、MES、ERP 顶部提供 `深色 / 浅色` 主题切换：

- 深色：适合近距离演示和科技感展示。
- 浅色：适合投影仪、会议室和客户宣讲。

主题选择会保存在浏览器本地，再次打开时保持上次选择。

## 本地运行

### 环境要求

- Node.js
- npm

### 安装依赖

```bash
npm install
```

### 启动开发服务

```bash
npm run dev
```

启动后访问：

```text
http://localhost:3000
```

默认首页会跳转到 SCADA 模块。也可以直接访问：

```text
http://localhost:3000/slides
http://localhost:3000/scada
http://localhost:3000/mes
http://localhost:3000/erp
```

### 生产构建

```bash
npm run build
```

### 启动生产服务

```bash
npm run start
```

## 项目结构

```text
app/
  slides/          HTML5 演示文档
  scada/           SCADA 页面
  mes/             MES 页面
  erp/             ERP 页面
  api/             本地模拟数据 API
  globals.css      全局样式
  theme.css        深色/浅色主题覆盖
  theme-toggle.tsx 主题切换组件

lib/
  simulation.ts       SCADA 仿真逻辑
  mes-simulation.ts   MES 仿真逻辑
  erp-simulation.ts   ERP 仿真逻辑
  db.ts               本地 SQLite 数据访问
  *-types.ts          业务类型定义

docs/
  design.md                  平台设计文档
  intelligence-reports.md    智能报表能力说明
  *-data-simulation.md       模拟数据设计
  example-skills/            企业 Skill 示例
```

## 使用建议

客户宣讲时建议从 `/slides` 开始，先说明企业智能体的价值和构建逻辑，再切换到 `/scada`、`/mes`、`/erp` 展示运行数据、业务状态和智能分析入口。

如果使用投影仪，建议先在任一 Demo 页切换到 `浅色` 主题，再进行现场演示。
