# MES 数据结构与模拟数据生成设计

## 1. 设计目标

MES 模块聚焦金属件加工车间的生产执行过程，用于展示生产任务、工单、工序执行、报工、排产看板、质量检验和批次追溯等制造执行能力。

本模块当前不要求与 SCADA、ERP 做真实联动。SCADA 中的设备名称可以作为 MES 的工位或设备标签复用，但 MES 仿真数据独立生成。

界面和用户可见文案中不使用“演示”“Demo”等字样。

## 2. 边界约束

### 2.1 纳入 MES 的范围

- 生产任务。
- 工单。
- 工艺路线。
- 工序执行。
- 排产看板。
- 生产报工。
- 质量检验。
- 缺陷记录。
- 工序级批次追溯。
- 现场异常。
- 操作员和班组标签。

### 2.2 明确排除的范围

以下能力属于 ERP、MRP、WMS、QMS、EAM 或其他系统，不纳入当前 MES 模块：

- 销售订单、客户、合同。
- 采购订单、供应商。
- 仓库、库位、库存余额、入库、出库、盘点。
- MRP 物料需求计算。
- BOM 展开、齐套检查、缺料分析。
- 成本、价格、应收应付、财务。
- 发货、物流。
- 完整设备维修工单和备件管理。
- 完整质量体系文件、供应商质量、客户投诉。

MES 中可以保留产品、工艺、批次等生产现场必要字段，但这些字段只用于识别生产对象和执行过程，不表达库存、采购、销售或成本含义。

## 3. 核心业务对象

```text
产品/零件
  └── 工艺路线
        └── 工序

生产任务
  └── 工单
        ├── 工序执行
        ├── 排产任务
        ├── 生产报工
        ├── 质量检验
        └── 批次追溯记录
```

## 4. 数据表设计

所有 MES 表使用 `mes_` 前缀，避免和 SCADA、ERP 表混淆。

### 4.1 产品表 `mes_products`

表示车间加工的零件类型，只保存生产执行所需的工艺识别信息。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 产品 ID |
| part_no | text unique | 零件号 |
| name | text | 零件名称 |
| drawing_no | text | 图号 |
| revision | text | 版本 |
| material_grade | text | 材质牌号，仅作工艺说明 |
| process_family | text | 工艺族，例如车铣复合、热处理件 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

建议种子数据：

- 铝合金阀体。
- 不锈钢轴套。
- 汽车支架。
- 减速机端盖。
- 液压阀块。

### 4.2 工艺路线表 `mes_process_routes`

表示某个产品的加工路线。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 路线 ID |
| product_id | integer | 产品 ID |
| route_code | text unique | 工艺路线编号 |
| route_name | text | 工艺路线名称 |
| revision | text | 路线版本 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

### 4.3 工序表 `mes_route_operations`

表示工艺路线中的顺序工序。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 工序 ID |
| route_id | integer | 工艺路线 ID |
| op_no | text | 工序号，例如 OP10 |
| sequence_no | integer | 顺序号 |
| name | text | 工序名称 |
| workstation | text | 工位名称 |
| equipment_label | text | 设备标签，例如 CNC 车床 |
| equipment_type | text | 设备类型 |
| standard_cycle_seconds | integer | 单件标准节拍 |
| setup_minutes | integer | 准备时间 |
| inspection_required | integer | 是否需要检验 |
| first_piece_required | integer | 是否首件检验 |
| status | text | active、inactive |

建议通用工序：

- OP10 自动上料。
- OP20 CNC 车削。
- OP30 CNC 铣削。
- OP40 钻孔攻丝。
- OP50 去毛刺。
- OP60 清洗。
- OP70 热处理。
- OP80 尺寸检测。

不同产品不必拥有完全相同路线。例如部分产品可以跳过去毛刺或热处理。

### 4.4 生产任务表 `mes_production_tasks`

表示生产部门下达给车间的任务，不包含销售订单来源。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 任务 ID |
| task_no | text unique | 任务编号 |
| product_id | integer | 产品 ID |
| planned_qty | integer | 计划数量 |
| completed_qty | integer | 已完成数量 |
| good_qty | integer | 合格数量 |
| bad_qty | integer | 不合格数量 |
| priority | integer | 优先级，1 最高 |
| planned_start_at | text | 计划开始时间 |
| planned_end_at | text | 计划结束时间 |
| actual_start_at | text | 实际开始时间 |
| actual_end_at | text | 实际结束时间 |
| status | text | pending、scheduled、running、paused、completed、delayed、abnormal |
| created_at | text | 创建时间 |

### 4.5 工单表 `mes_work_orders`

表示生产任务拆分后的执行单元。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 工单 ID |
| work_order_no | text unique | 工单编号 |
| task_id | integer | 生产任务 ID |
| product_id | integer | 产品 ID |
| route_id | integer | 工艺路线 ID |
| planned_qty | integer | 工单计划数量 |
| completed_qty | integer | 已完成数量 |
| good_qty | integer | 合格数量 |
| bad_qty | integer | 不合格数量 |
| current_operation_id | integer | 当前工序 ID |
| progress_percent | real | 进度 |
| planned_start_at | text | 计划开始时间 |
| planned_end_at | text | 计划结束时间 |
| actual_start_at | text | 实际开始时间 |
| actual_end_at | text | 实际结束时间 |
| status | text | waiting、running、paused、completed、delayed、abnormal |
| created_at | text | 创建时间 |

### 4.6 工序执行表 `mes_operation_executions`

表示某个工单在某道工序上的执行状态，是 MES 仿真的核心表。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 执行 ID |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| sequence_no | integer | 工序顺序 |
| equipment_label | text | 执行设备或工位 |
| operator_id | integer | 操作员 ID |
| planned_qty | integer | 计划加工数量 |
| input_qty | integer | 投入数量 |
| completed_qty | integer | 完成数量 |
| good_qty | integer | 合格数量 |
| bad_qty | integer | 不合格数量 |
| standard_cycle_seconds | integer | 标准节拍 |
| actual_cycle_seconds | real | 当前仿真实际节拍 |
| progress_percent | real | 本工序进度 |
| status | text | waiting、running、paused、completed、abnormal、skipped |
| abnormal_flag | integer | 是否异常 |
| pause_reason | text | 暂停原因 |
| started_at | text | 开始时间 |
| ended_at | text | 结束时间 |
| updated_at | text | 更新时间 |

### 4.7 排产任务表 `mes_schedule_tasks`

用于展示排产看板。它只表达工单工序在工位上的时间占用，不做 APS 优化和 MRP 计算。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 排产项 ID |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| equipment_label | text | 设备或工位 |
| planned_start_at | text | 计划开始时间 |
| planned_end_at | text | 计划结束时间 |
| actual_start_at | text | 实际开始时间 |
| actual_end_at | text | 实际结束时间 |
| status | text | planned、running、completed、delayed、interrupted |
| progress_percent | real | 进度 |
| sort_index | integer | 看板排序 |

### 4.8 生产报工表 `mes_production_reports`

表示操作员或系统对工序产出的报工记录。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 报工 ID |
| report_no | text unique | 报工编号 |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| operator_id | integer | 操作员 ID |
| reported_qty | integer | 报工数量 |
| good_qty | integer | 合格数量 |
| bad_qty | integer | 不合格数量 |
| report_type | text | auto、manual、correction |
| reported_at | text | 报工时间 |
| note | text | 备注 |

### 4.9 质量检验表 `mes_quality_inspections`

表示首件、巡检、完工检验等车间检验结果。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 检验 ID |
| inspection_no | text unique | 检验编号 |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| inspector_id | integer | 检验员 ID |
| inspection_type | text | first_piece、patrol、final |
| sample_qty | integer | 抽检数量 |
| pass_qty | integer | 合格数量 |
| fail_qty | integer | 不合格数量 |
| result | text | pass、fail、conditional_accept |
| inspected_at | text | 检验时间 |
| note | text | 备注 |

### 4.10 质量缺陷表 `mes_quality_defects`

表示检验发现的缺陷分布。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 缺陷 ID |
| inspection_id | integer | 检验 ID |
| defect_type | text | 缺陷类型 |
| defect_qty | integer | 缺陷数量 |
| disposition | text | rework、scrap、concession |

建议缺陷类型：

- 尺寸超差。
- 表面划伤。
- 毛刺残留。
- 孔位偏移。
- 螺纹不良。
- 热处理硬度不足。
- 清洗残留。

### 4.11 批次追溯表 `mes_traceability_records`

表示一个工单批次经过每道工序的路径。该表不表达库存流转，只表达现场生产履历。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 追溯 ID |
| lot_no | text | 批次号 |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| sequence_no | integer | 工序顺序 |
| equipment_label | text | 设备或工位 |
| operator_id | integer | 操作员 ID |
| input_qty | integer | 投入数量 |
| output_qty | integer | 产出数量 |
| good_qty | integer | 合格数量 |
| bad_qty | integer | 不合格数量 |
| quality_result | text | pass、fail、pending |
| started_at | text | 开始时间 |
| ended_at | text | 结束时间 |

### 4.12 操作员表 `mes_operators`

用于展示现场人员和班组，不做登录认证。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 操作员 ID |
| name | text | 姓名 |
| role | text | operator、inspector、leader |
| team | text | 班组 |
| skill_tags | text | 技能标签，JSON 字符串 |
| status | text | active、off_shift |

### 4.13 现场异常表 `mes_execution_events`

表示生产执行中的异常事件。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 事件 ID |
| event_no | text unique | 事件编号 |
| work_order_id | integer | 工单 ID |
| operation_id | integer | 工序 ID |
| event_type | text | quality_hold、process_pause、rework_required、equipment_unavailable、schedule_delay |
| severity | text | info、warning、critical |
| status | text | open、closed |
| message | text | 事件描述 |
| occurred_at | text | 发生时间 |
| resolved_at | text | 关闭时间 |

## 5. 关键关系

```mermaid
erDiagram
  mes_products ||--o{ mes_process_routes : has
  mes_process_routes ||--o{ mes_route_operations : contains
  mes_products ||--o{ mes_production_tasks : planned_for
  mes_production_tasks ||--o{ mes_work_orders : splits_into
  mes_work_orders ||--o{ mes_operation_executions : executes
  mes_route_operations ||--o{ mes_operation_executions : defines
  mes_work_orders ||--o{ mes_schedule_tasks : scheduled_as
  mes_work_orders ||--o{ mes_production_reports : reports
  mes_work_orders ||--o{ mes_quality_inspections : inspected_by
  mes_quality_inspections ||--o{ mes_quality_defects : finds
  mes_work_orders ||--o{ mes_traceability_records : traced_by
  mes_operators ||--o{ mes_operation_executions : operates
  mes_operators ||--o{ mes_production_reports : reports
```

## 6. 初始模拟数据规模

建议首次初始化时生成：

| 数据类型 | 数量 |
| --- | --- |
| 产品 | 5 |
| 工艺路线 | 5 |
| 工序 | 30 到 40 |
| 操作员/检验员/班组长 | 15 到 20 |
| 生产任务 | 20 到 30 |
| 工单 | 40 到 70 |
| 工序执行 | 200 到 400 |
| 排产任务 | 200 到 400 |
| 生产报工 | 150 到 300 |
| 质量检验 | 80 到 180 |
| 质量缺陷 | 40 到 120 |
| 批次追溯记录 | 200 到 400 |
| 现场异常 | 40 到 100 |

数据时间范围建议覆盖最近 30 天，并包含：

- 已完成任务。
- 当前运行任务。
- 暂停任务。
- 延误任务。
- 质量异常任务。
- 等待开始任务。

这样可以支撑首页、列表、看板、报表和智能查询。

## 7. 模拟数据生成逻辑

### 7.1 初始化流程

1. 创建产品和工艺路线。
2. 为每条路线生成工序。
3. 创建操作员、检验员和班组长。
4. 在最近 30 天内生成生产任务。
5. 将每个生产任务拆成 1 到 4 个工单。
6. 为每个工单按路线生成工序执行记录。
7. 为每个工序执行生成排产任务。
8. 为历史已执行工序生成报工、检验、缺陷和追溯记录。
9. 为部分异常场景生成现场异常事件。

### 7.2 时间仿真方式

MES 不需要像 SCADA 一样每秒写入大量点位数据。推荐采用“状态推进式仿真”：

- 每次访问 MES API 时检查距离上次推进的时间。
- 如果超过 10 到 30 秒，则执行一次推进。
- 推进时只更新正在运行、接近计划时间或存在异常的工单与工序。
- 历史报工、检验、异常按事件生成，不按秒生成。

需要新增仿真状态表：

```text
mes_simulation_state
├── key
├── value
└── updated_at
```

核心键值：

- `last_mes_tick_at`：上次 MES 仿真推进时间。
- `production_speed_factor`：生产时间加速倍率，例如 8 到 20。
- `quality_seed`：质量波动种子。

### 7.3 工序推进逻辑

每次仿真推进执行以下步骤：

1. 查找状态为 `running` 的工序执行。
2. 根据时间差和实际节拍计算新增完成数量。
3. 根据产品、工序和随机扰动计算合格数量与不合格数量。
4. 更新工序执行的 `completed_qty`、`good_qty`、`bad_qty`、`progress_percent`。
5. 同步更新排产任务进度。
6. 每累计一定数量，生成一条生产报工记录。
7. 若工序完成，写入追溯记录结束时间。
8. 若工序要求检验，按规则生成检验记录。
9. 若检验失败，生成缺陷记录和异常事件。
10. 若当前工序完成且无质量阻塞，启动下一道工序。
11. 若全部工序完成，更新工单和生产任务状态。

新增完成数量计算：

```text
elapsed_sim_seconds = elapsed_real_seconds * production_speed_factor
produced_delta = floor(elapsed_sim_seconds / actual_cycle_seconds)
```

实际节拍计算：

```text
actual_cycle_seconds = standard_cycle_seconds
  * product_complexity_factor
  * operation_difficulty_factor
  * random_noise_factor
```

建议范围：

- `product_complexity_factor`：0.9 到 1.35。
- `operation_difficulty_factor`：0.9 到 1.5。
- `random_noise_factor`：0.85 到 1.25。

### 7.4 质量生成逻辑

每个产品和工序设置基础良率：

```text
operation_yield = product_base_yield
  - operation_defect_risk
  - abnormal_penalty
  + small_random_noise
```

建议范围：

- 产品基础良率：96.5% 到 99.2%。
- 高风险工序扣减：0.5% 到 3%。
- 异常事件扣减：2% 到 8%。
- 随机扰动：-1% 到 +1%。

高风险工序示例：

- CNC 车削：尺寸超差、表面划伤。
- CNC 铣削：尺寸超差、毛刺残留。
- 钻孔攻丝：孔位偏移、螺纹不良。
- 热处理：硬度不足。
- 清洗：清洗残留。
- 尺寸检测：最终不合格汇总。

### 7.5 异常事件生成逻辑

异常不应过多，否则界面会显得失真。建议每次推进对运行工序做低概率判断：

| 异常类型 | 触发概率 | 影响 |
| --- | --- | --- |
| quality_hold | 0.5% 到 1.5% | 工序暂停，等待质量处理 |
| process_pause | 0.8% 到 2% | 工序暂停一段时间 |
| rework_required | 0.5% 到 1% | 产生返修数量 |
| equipment_unavailable | 0.5% 到 1% | 当前工位中断 |
| schedule_delay | 基于计划结束时间判断 | 标记延误 |

事件关闭逻辑：

- `process_pause` 可在 1 到 5 次推进后自动关闭。
- `quality_hold` 需要生成检验结果后关闭。
- `rework_required` 可保留为 closed，但在报工中体现不良或返修。
- `equipment_unavailable` 当前只作为 MES 现场异常，不反向控制 SCADA 设备。

### 7.6 排产看板生成逻辑

排产看板只展示工序级计划，不做高级排产优化。

初始化时：

- 按任务优先级和计划开始时间排序。
- 将工序依次分配到对应工位。
- 同一工位避免计划时间完全重叠。
- 计划时长 = 准备时间 + 标准节拍 * 数量。

运行时：

- 工序未到计划时间：`planned`。
- 工序正在执行：`running`。
- 工序已完成：`completed`。
- 当前时间超过计划结束且未完成：`delayed`。
- 工序异常暂停：`interrupted`。

### 7.7 报工生成逻辑

生产报工按工序进展生成，而不是按固定时间生成。

触发条件：

- 工序完成。
- 工序完成数量达到批量阈值，例如每 20 到 50 件。
- 工序暂停前生成阶段性报工。

报工数量规则：

```text
reported_qty = 当前完成数量 - 上次已报工数量
good_qty = reported_qty * 当前良率
bad_qty = reported_qty - good_qty
```

### 7.8 批次追溯生成逻辑

每个工单生成一个批次号：

```text
LOT-YYYYMMDD-四位序号
```

每道工序开始时创建或更新追溯记录：

- 记录工单批次。
- 记录工序、设备、操作员。
- 记录投入数量。
- 记录开始时间。

每道工序结束时补全：

- 产出数量。
- 合格数量。
- 不合格数量。
- 质量结果。
- 结束时间。

追溯链路只回答“这批零件在车间经过了哪些工序、谁操作、在哪台设备、结果如何”，不回答库存位置和成本。

## 8. 状态汇总规则

### 8.1 工单进度

```text
work_order_progress =
  所有工序 completed_qty 加权汇总 / 所有工序 planned_qty 汇总
```

为了让进度更贴近生产实际，可以按工序标准工时加权：

```text
operation_weight = standard_cycle_seconds * planned_qty + setup_minutes * 60
```

### 8.2 生产任务进度

```text
task_progress =
  关联工单 completed_qty 合计 / 关联工单 planned_qty 合计
```

任务合格率：

```text
task_yield =
  关联工单 good_qty 合计 / 关联工单 completed_qty 合计
```

### 8.3 延误判断

```text
当前时间 > planned_end_at 且 status != completed
```

若延误发生：

- 工单状态设为 `delayed`。
- 对应排产任务状态设为 `delayed`。
- 生成 `schedule_delay` 现场异常。

### 8.4 异常判断

工序发生质量冻结、过程暂停、设备不可用时：

- 工序状态设为 `abnormal` 或 `paused`。
- 工单状态设为 `abnormal` 或 `paused`。
- 排产任务状态设为 `interrupted`。
- 生产任务若存在多个异常工单，则设为 `abnormal`。

## 9. 页面与数据接口支撑

### 9.1 MES 总览

需要数据：

- 今日运行工单数。
- 当前执行工序数。
- 今日完成数量。
- 今日合格率。
- 延误工单数。
- 当前异常数。
- 关键工序进度。
- 最新报工。
- 最新质量异常。

主要表：

- `mes_production_tasks`
- `mes_work_orders`
- `mes_operation_executions`
- `mes_production_reports`
- `mes_quality_inspections`
- `mes_execution_events`

### 9.2 生产任务

需要数据：

- 任务列表。
- 计划数量、完成数量、合格数量、不良数量。
- 状态、优先级、计划时间、实际时间。
- 任务下工单进度。

主要表：

- `mes_production_tasks`
- `mes_products`
- `mes_work_orders`

### 9.3 工单

需要数据：

- 工单列表。
- 当前工序。
- 工序完成情况。
- 报工汇总。
- 异常状态。

主要表：

- `mes_work_orders`
- `mes_route_operations`
- `mes_operation_executions`
- `mes_production_reports`
- `mes_execution_events`

### 9.4 工序执行

需要数据：

- 工序队列。
- 正在执行工序。
- 设备或工位。
- 操作员。
- 标准节拍和实际节拍。
- 投入、产出、良品、不良品。

主要表：

- `mes_operation_executions`
- `mes_route_operations`
- `mes_operators`

### 9.5 排产看板

需要数据：

- 工位维度的计划条。
- 计划开始和结束。
- 实际开始和结束。
- 状态和进度。

主要表：

- `mes_schedule_tasks`
- `mes_work_orders`
- `mes_route_operations`

### 9.6 生产报工

需要数据：

- 报工流水。
- 报工数量。
- 合格和不合格数量。
- 报工类型。
- 操作员。

主要表：

- `mes_production_reports`
- `mes_work_orders`
- `mes_route_operations`
- `mes_operators`

### 9.7 质量检验

需要数据：

- 检验记录。
- 检验类型。
- 抽检数量。
- 合格和不合格数量。
- 缺陷分布。

主要表：

- `mes_quality_inspections`
- `mes_quality_defects`
- `mes_work_orders`
- `mes_route_operations`

### 9.8 批次追溯

需要数据：

- 批次号。
- 工单。
- 工序链路。
- 设备或工位。
- 操作员。
- 投入、产出、质量结果。

主要表：

- `mes_traceability_records`
- `mes_work_orders`
- `mes_route_operations`
- `mes_operators`

## 10. 可支撑的查询和报表

当前数据结构可支撑以下 MES 查询与统计：

- 当前有哪些工单正在执行？
- 今天完成了多少件？
- 哪些工单已经延误？
- 哪些工序发生过异常？
- 某个工单当前进行到哪一道工序？
- 某个批次经过了哪些工序和设备？
- 哪些工序不良最多？
- 哪类缺陷最高频？
- 哪些工位当前排产最紧张？
- 最近 24 小时有哪些报工记录？
- 某个产品最近 30 天的合格率如何？
- 当前暂停工单的原因是什么？

需要注意：

- OEE 可以作为 MES 的设备利用分析扩展，但若要准确计算，需要设备运行状态历史。当前 MES 设计不依赖 SCADA 状态历史，首期不把 OEE 作为核心页面。
- 物料齐套率、库存周转、采购到货、成本差异等查询不属于当前 MES 数据范围。

## 11. 实现建议

首期实现时建议：

1. 新增 `lib/mes-db.ts` 或在现有 `lib/db.ts` 中增加 MES schema 初始化。
2. 新增 `lib/mes-simulation.ts`，与 SCADA 仿真逻辑分离。
3. 新增 `/api/mes/overview`，统一返回 MES 首页所需数据。
4. 再逐步增加任务、工单、工序、报工、质量、追溯 API。
5. MES 页面先做完整信息架构和总览，再做分页面。

数据库仍使用 SQLite。MES 数据以事件和状态为主，不需要高频写入点位历史，因此数据增长远低于 SCADA。
