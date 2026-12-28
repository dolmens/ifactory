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

## 数据库配置

项目默认使用本地 SQLite 文件 `data/ifactory.sqlite`。应用启动和首次访问不会自动建表或播种；首次运行前请执行 `npm run db:seed`。初始化脚本复用原有建表和种子逻辑，因此生成的数据时间窗口、仿真状态和清理口径与旧程序一致。

如需切换到 Turso（或其他 libSQL 服务），在 `.env.local` 中配置：

```bash
TURSO_DATABASE_URL=libsql://your-database-name.turso.io
TURSO_AUTH_TOKEN=your-auth-token
```

也可以使用通用变量：

```bash
DATABASE_URL=libsql://your-database-name.turso.io
DATABASE_AUTH_TOKEN=your-auth-token
```

`DATABASE_URL` / `DATABASE_AUTH_TOKEN` 的优先级高于 `TURSO_DATABASE_URL` / `TURSO_AUTH_TOKEN`。未设置远程连接变量时，系统始终回退到本地 SQLite。数据库访问统一经过 `lib/database.ts` 的异步接口，业务模块不直接依赖 `node:sqlite`。

### 初始化本地演示数据

```bash
# 建表并写入初始演示数据；已有业务数据时会跳过对应模块的种子
npm run db:seed

# 只创建/更新表结构，不写入演示数据
npm run db:migrate

# 重置 DATABASE_URL 指向的数据库；远程库不支持通过该命令直接删除重建
npm run db:reset

# 当 .env.local 配置了 Turso 时，用该命令显式重置本地 SQLite
npm run db:reset:local
```

如需恢复旧版本“应用首次访问时自动建表并播种”的行为，可设置 `DATABASE_AUTO_SETUP=true`；此时可用 `DATABASE_AUTO_SEED=false` 只建表、不播种。生产/Vercel 不建议开启启动自动初始化，应提前通过 `db:reseed:turso` 或导入脚本准备数据库。

### 导入演示数据到 Turso

项目内置的 ERP/MES 演示数据较多，不建议在 Vercel Serverless 冷启动时通过网页请求自动播种。先在本地生成完整 SQLite 数据，再批量导入 Turso：

```bash
npm run db:import:turso -- --reset
```

`--reset` 会先清空目标 Turso 数据库中的表和视图，再按本地 `data/ifactory.sqlite` 重建结构并批量写入数据，仅用于可重置的演示库。

如果要丢弃本地运行后累积的数据、重新生成初始种子并覆盖 Turso，可执行：

```bash
npm run db:reseed:turso
```

### 部署到 Vercel

Vercel 的文件系统是临时的，不能使用运行时生成的本地 SQLite。部署时在 Vercel Environment Variables 中配置：

```bash
TURSO_DATABASE_URL=libsql://your-database-name.turso.io
TURSO_AUTH_TOKEN=your-auth-token
DATABASE_AUTO_SETUP=false
SCADA_TICK_INTERVAL_MS=0
MES_TICK_INTERVAL_MS=0
ERP_TICK_INTERVAL_MS=0
```

间隔设为 `0` 会关闭对应模块由页面请求触发的自动设备仿真、工单推进、实时订单/MRP 生成和历史清理；手动控制、审批、新增数据等显式写接口仍可使用。需要保留动态演示时不要设为 `0`，或配置更大的间隔。

并确保部署前已经执行过数据导入。建议将 Vercel Function Region 选在与 Turso 数据库相同或更近的区域，以降低每次 SQL 往返延迟。

仿真频率可按模块单独调整，未配置模块变量时使用全局变量：

```bash
SIMULATION_TICK_INTERVAL_MS=5000
SCADA_TICK_INTERVAL_MS=5000
MES_TICK_INTERVAL_MS=10000
ERP_TICK_INTERVAL_MS=60000
```

`DEMO_AUTO_SIMULATION=false` 仍可作为兼容旧配置的全局关闭开关；但模块间隔为 `0` 时优先级最高。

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
# 首次运行先执行初始化；已有 data/ifactory.sqlite 可跳过
npm run db:seed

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
  database.ts         SQLite/Turso(libSQL) 统一异步数据库适配层
  simulation.ts       SCADA 仿真逻辑
  mes-simulation.ts   MES 仿真逻辑
  erp-simulation.ts   ERP 仿真逻辑
  db.ts               数据库初始化、种子数据与 SCADA 查询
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
