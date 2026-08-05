# ERP 数据结构与模拟数据生成设计

## 1. 设计目标

ERP 模块聚焦企业经营资源管理，用于展示制造企业中订单、客户、供应商、采购、库存、物料、财务和经营指标等管理能力。

ERP 不负责设备实时监控，也不负责车间工序执行。SCADA 负责设备和点位，MES 负责生产执行，ERP 负责企业层面的资源、订单和财务闭环。

界面和用户可见文案中不使用“演示”“Demo”等字样。

## 2. ERP 与其他模块边界

### 2.1 ERP 纳入范围

以下能力属于制造企业 ERP 中基本无争议的常见功能：

- 经营总览。
- 客户管理。
- 销售订单。
- 产品与物料主数据。
- BOM。
- 供应商管理。
- 采购订单。
- 库存管理。
- 出入库流水。
- 物料需求计划。
- 应收账款。
- 应付账款。
- 发票与收付款。
- 成本与毛利分析。

### 2.2 当前 ERP 不下探的范围

以下能力不放在 ERP 首期页面中，避免和 SCADA、MES 混淆：

- 设备实时状态。
- 点位趋势。
- 设备报警。
- 自动控制规则。
- 工序执行。
- 生产报工。
- 质量检验明细。
- 批次工序追溯。
- 车间排产看板。
- 操作员现场作业状态。

### 2.3 可作为后续扩展的 ERP 能力

以下能力也常见，但首期可以暂缓：

- 合同管理。
- 报价管理。
- 发货与物流。
- 预算管理。
- 固定资产。
- 人力资源。
- 税务。
- 多组织、多币种、多仓高级规则。
- 审批流。

## 3. 首期功能范围

建议首期 ERP 页面包含以下入口：

```text
ERP
├── 总览
├── 客户
├── 销售订单
├── 物料
├── BOM
├── 供应商
├── 采购订单
├── 库存
├── 应收应付
├── 成本毛利
└── 智能
```

首期重点是把经营链条展示完整：

```text
客户需求 -> 销售订单 -> 物料需求 -> 采购订单 -> 库存变动 -> 应收应付 -> 毛利分析
```

这里的“物料需求”只在 ERP 内做计划层面的缺口计算，不生成 MES 工单，也不联动 SCADA。

## 4. 数据表设计

所有 ERP 表使用 `erp_` 前缀，避免和 SCADA、MES 表混淆。

### 4.1 客户表 `erp_customers`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 客户 ID |
| customer_code | text unique | 客户编号 |
| name | text | 客户名称 |
| industry | text | 行业 |
| region | text | 区域 |
| credit_level | text | 信用等级，A、B、C |
| payment_terms | text | 账期，例如 NET30 |
| contact_name | text | 联系人 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

### 4.2 供应商表 `erp_suppliers`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 供应商 ID |
| supplier_code | text unique | 供应商编号 |
| name | text | 供应商名称 |
| category | text | 供应品类 |
| region | text | 区域 |
| rating | text | 等级，A、B、C |
| lead_time_days | integer | 标准交期 |
| payment_terms | text | 账期 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

### 4.3 物料表 `erp_items`

表示 ERP 视角下的物料、半成品和成品。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 物料 ID |
| item_code | text unique | 物料编码 |
| name | text | 名称 |
| item_type | text | raw、semi、finished、tooling、consumable |
| specification | text | 规格 |
| unit | text | 单位 |
| standard_cost | real | 标准成本 |
| sale_price | real | 标准售价，成品使用 |
| safety_stock | integer | 安全库存 |
| reorder_point | integer | 再订货点 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

建议物料：

- 成品：铝合金阀体、不锈钢轴套、汽车支架、减速机端盖、液压阀块。
- 原材料：铝棒、不锈钢棒料、球铁毛坯、灰铁毛坯、42CrMo 锻件。
- 辅料/消耗品：冷却液、清洗剂、刀片、钻头、砂轮。

### 4.4 BOM 表头 `erp_boms`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | BOM ID |
| parent_item_id | integer | 父项物料 |
| bom_code | text unique | BOM 编号 |
| revision | text | 版本 |
| status | text | active、inactive |
| created_at | text | 创建时间 |

### 4.5 BOM 明细 `erp_bom_lines`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 明细 ID |
| bom_id | integer | BOM ID |
| component_item_id | integer | 子项物料 |
| qty_per | real | 单件用量 |
| scrap_rate | real | 损耗率 |

### 4.6 仓库表 `erp_warehouses`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 仓库 ID |
| warehouse_code | text unique | 仓库编号 |
| name | text | 仓库名称 |
| warehouse_type | text | raw、finished、consumable、wip |
| location | text | 位置 |
| status | text | active、inactive |

### 4.7 库存余额表 `erp_inventory_balances`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 库存余额 ID |
| item_id | integer | 物料 ID |
| warehouse_id | integer | 仓库 ID |
| qty_on_hand | real | 现有库存 |
| qty_reserved | real | 已预留 |
| qty_available | real | 可用库存 |
| updated_at | text | 更新时间 |

### 4.8 库存流水表 `erp_inventory_movements`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 流水 ID |
| movement_no | text unique | 流水编号 |
| item_id | integer | 物料 ID |
| warehouse_id | integer | 仓库 ID |
| movement_type | text | purchase_receipt、sales_shipment、adjustment_in、adjustment_out、production_issue、production_receipt |
| qty | real | 数量，入库为正、出库为负 |
| reference_type | text | 来源类型 |
| reference_no | text | 来源单号 |
| moved_at | text | 发生时间 |
| note | text | 备注 |

说明：

- `production_issue` 和 `production_receipt` 是 ERP 库存视角下的物料发出和成品入库，不表示 MES 工序执行。
- 当前不要求和 MES 工单联动。

### 4.9 销售订单表头 `erp_sales_orders`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 销售订单 ID |
| sales_order_no | text unique | 销售订单号 |
| customer_id | integer | 客户 ID |
| order_date | text | 下单日期 |
| required_date | text | 需求日期 |
| status | text | draft、confirmed、partially_shipped、shipped、closed、overdue、cancelled |
| currency | text | 币种 |
| total_amount | real | 订单总额 |
| paid_amount | real | 已收款金额 |
| created_at | text | 创建时间 |

### 4.10 销售订单明细 `erp_sales_order_lines`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 明细 ID |
| sales_order_id | integer | 销售订单 ID |
| item_id | integer | 成品物料 ID |
| qty_ordered | real | 订购数量 |
| qty_shipped | real | 已发数量 |
| unit_price | real | 单价 |
| line_amount | real | 行金额 |
| status | text | open、partially_shipped、shipped、closed |

### 4.11 采购订单表头 `erp_purchase_orders`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 采购订单 ID |
| purchase_order_no | text unique | 采购订单号 |
| supplier_id | integer | 供应商 ID |
| order_date | text | 下单日期 |
| expected_date | text | 预计到货日期 |
| status | text | draft、released、partially_received、received、closed、overdue、cancelled |
| currency | text | 币种 |
| total_amount | real | 采购总额 |
| paid_amount | real | 已付款金额 |
| created_at | text | 创建时间 |

### 4.12 采购订单明细 `erp_purchase_order_lines`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 明细 ID |
| purchase_order_id | integer | 采购订单 ID |
| item_id | integer | 采购物料 ID |
| qty_ordered | real | 采购数量 |
| qty_received | real | 已收数量 |
| unit_price | real | 单价 |
| line_amount | real | 行金额 |
| status | text | open、partially_received、received、closed |

### 4.13 物料需求计划表 `erp_mrp_runs`

表示一次物料需求计算。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 计划 ID |
| run_no | text unique | 运行编号 |
| run_at | text | 计算时间 |
| demand_horizon_days | integer | 需求展望天数 |
| status | text | completed、running |
| message | text | 说明 |

### 4.14 物料需求计划明细 `erp_mrp_suggestions`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 建议 ID |
| run_id | integer | 计划 ID |
| item_id | integer | 物料 ID |
| demand_qty | real | 需求数量 |
| on_hand_qty | real | 当前库存 |
| incoming_qty | real | 在途采购 |
| shortage_qty | real | 缺口 |
| suggested_order_qty | real | 建议采购或补货数量 |
| suggested_due_date | text | 建议到货日期 |
| suggestion_type | text | purchase、produce、none |

说明：

- MRP 在 ERP 中只生成计划建议。
- 首期不将 `produce` 建议自动转为 MES 工单。

### 4.15 应收账款表 `erp_ar_invoices`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 应收 ID |
| invoice_no | text unique | 发票号 |
| sales_order_id | integer | 销售订单 ID |
| customer_id | integer | 客户 ID |
| invoice_date | text | 开票日期 |
| due_date | text | 到期日期 |
| amount | real | 应收金额 |
| paid_amount | real | 已收金额 |
| status | text | open、partial、paid、overdue |
| created_at | text | 创建时间 |

### 4.16 应付账款表 `erp_ap_invoices`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 应付 ID |
| invoice_no | text unique | 发票号 |
| purchase_order_id | integer | 采购订单 ID |
| supplier_id | integer | 供应商 ID |
| invoice_date | text | 开票日期 |
| due_date | text | 到期日期 |
| amount | real | 应付金额 |
| paid_amount | real | 已付金额 |
| status | text | open、partial、paid、overdue |
| created_at | text | 创建时间 |

### 4.17 收付款流水 `erp_payments`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 流水 ID |
| payment_no | text unique | 收付款编号 |
| payment_type | text | receipt、payment |
| partner_type | text | customer、supplier |
| partner_id | integer | 客户或供应商 ID |
| invoice_no | text | 对应发票号 |
| amount | real | 金额 |
| paid_at | text | 收付款时间 |
| method | text | bank、cash、bill |
| note | text | 备注 |

### 4.18 成本与毛利快照 `erp_margin_snapshots`

用于经营总览和利润分析。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| id | integer pk | 快照 ID |
| sales_order_id | integer | 销售订单 ID |
| item_id | integer | 成品物料 ID |
| revenue | real | 收入 |
| standard_cost | real | 标准成本 |
| gross_margin | real | 毛利 |
| gross_margin_rate | real | 毛利率 |
| snapshot_at | text | 快照时间 |

## 5. 关键关系

```mermaid
erDiagram
  erp_customers ||--o{ erp_sales_orders : places
  erp_sales_orders ||--o{ erp_sales_order_lines : contains
  erp_items ||--o{ erp_sales_order_lines : sold_as
  erp_items ||--o{ erp_boms : parent
  erp_boms ||--o{ erp_bom_lines : contains
  erp_items ||--o{ erp_bom_lines : component
  erp_suppliers ||--o{ erp_purchase_orders : receives
  erp_purchase_orders ||--o{ erp_purchase_order_lines : contains
  erp_items ||--o{ erp_purchase_order_lines : purchased_as
  erp_warehouses ||--o{ erp_inventory_balances : stores
  erp_items ||--o{ erp_inventory_balances : stocked_as
  erp_items ||--o{ erp_inventory_movements : moves
  erp_mrp_runs ||--o{ erp_mrp_suggestions : generates
  erp_sales_orders ||--o{ erp_ar_invoices : bills
  erp_purchase_orders ||--o{ erp_ap_invoices : bills
  erp_sales_orders ||--o{ erp_margin_snapshots : analyzes
```

## 6. 初始模拟数据规模

建议首次初始化时生成：

| 数据类型 | 数量 |
| --- | --- |
| 客户 | 12 到 18 |
| 供应商 | 10 到 16 |
| 物料 | 20 到 35 |
| BOM | 5 到 8 |
| BOM 明细 | 20 到 45 |
| 仓库 | 4 到 6 |
| 库存余额 | 60 到 120 |
| 库存流水 | 300 到 800 |
| 销售订单 | 80 到 160 |
| 销售订单明细 | 120 到 300 |
| 采购订单 | 80 到 150 |
| 采购订单明细 | 120 到 260 |
| MRP 运行记录 | 10 到 20 |
| MRP 建议 | 80 到 200 |
| 应收发票 | 60 到 140 |
| 应付发票 | 60 到 140 |
| 收付款流水 | 120 到 300 |
| 成本毛利快照 | 120 到 300 |

数据时间范围建议覆盖最近 180 天，并包含：

- 已关闭订单。
- 正在执行订单。
- 逾期销售订单。
- 部分发货订单。
- 逾期采购订单。
- 部分到货采购订单。
- 库存低于安全库存的物料。
- 在途采购物料。
- 应收逾期发票。
- 应付待付款发票。
- 毛利率偏低订单。

## 7. 模拟数据生成逻辑

### 7.1 初始化流程

1. 创建客户和供应商。
2. 创建物料主数据。
3. 创建仓库。
4. 为成品创建 BOM。
5. 生成初始库存余额。
6. 生成最近 180 天销售订单和订单明细。
7. 根据销售订单生成部分库存发出流水。
8. 生成最近 180 天采购订单和采购明细。
9. 根据采购订单生成部分采购入库流水。
10. 根据出入库流水更新库存余额。
11. 根据销售订单生成应收发票和收款流水。
12. 根据采购订单生成应付发票和付款流水。
13. 根据销售订单和物料标准成本生成成本毛利快照。
14. 生成最近若干次 MRP 计算结果和建议。

### 7.2 时间仿真方式

ERP 不需要高频刷新。推荐采用“低频经营事件推进”：

- 每次访问 ERP API 时检查距离上次推进的时间。
- 如果超过 30 到 120 秒，则执行一次推进。
- 推进时生成或更新少量经营事件。
- 不按秒写流水。

需要新增仿真状态表：

```text
erp_simulation_state
├── key
├── value_json
└── updated_at
```

核心键值：

- `last_erp_tick_at`：上次 ERP 仿真推进时间。
- `business_speed_factor`：经营时间推进倍率，例如 4 到 12。
- `order_seed`：订单波动种子。

### 7.3 销售订单生成逻辑

销售订单按客户、成品和需求日期生成：

```text
order_qty = base_demand * customer_factor * product_factor * seasonal_factor * random_noise
line_amount = order_qty * sale_price
```

建议范围：

- 每次推进低概率生成 0 到 2 张新销售订单。
- 订单包含 1 到 3 个成品明细。
- 需求日期为未来 7 到 45 天。
- 状态分布：
  - confirmed：35%。
  - partially_shipped：25%。
  - shipped：25%。
  - overdue：10%。
  - closed：5%。

销售订单状态推进：

- 到达需求日期前，如果库存足够，生成销售出库流水。
- 部分库存不足时，订单状态为 `partially_shipped`。
- 超过需求日期仍未发完，订单状态为 `overdue`。
- 发完后进入 `shipped` 或 `closed`。

### 7.4 采购订单生成逻辑

采购订单主要由库存不足、MRP 建议和随机补货触发：

```text
purchase_qty = max(shortage_qty, reorder_point - qty_available) * lot_size_factor
expected_date = order_date + supplier.lead_time_days
```

状态推进：

- 到达预计到货日期时，按 70% 到 100% 比例生成采购入库。
- 未全部到货则为 `partially_received`。
- 超过预计到货日期仍未全部到货则为 `overdue`。
- 全部到货后为 `received` 或 `closed`。

### 7.5 库存生成与更新逻辑

库存余额由库存流水汇总得出：

```text
qty_on_hand = 初始库存 + 入库数量 - 出库数量
qty_reserved = 未发货销售订单占用数量
qty_available = qty_on_hand - qty_reserved
```

库存异常判断：

- `qty_available < safety_stock`：低库存。
- `qty_available < 0`：缺货。
- `qty_on_hand > safety_stock * 6`：可能积压。

库存流水来源：

- 采购到货：`purchase_receipt`。
- 销售发货：`sales_shipment`。
- 生产发料：`production_issue`。
- 成品入库：`production_receipt`。
- 调整入库：`adjustment_in`。
- 调整出库：`adjustment_out`。

### 7.6 MRP 计划生成逻辑

MRP 建议根据未来销售需求、BOM、库存和在途采购计算：

```text
gross_requirement = 未来销售订单需求 * qty_per * (1 + scrap_rate)
net_requirement = gross_requirement - qty_available - incoming_qty
shortage_qty = max(0, net_requirement)
suggested_order_qty = round_to_lot(shortage_qty)
```

建议类型：

- 原材料、辅料、刀具耗材：`purchase`。
- 成品或半成品：`produce`。
- 无缺口：`none`。

首期不把 `produce` 自动转为 MES 生产任务，只作为 ERP 计划建议展示。

### 7.7 应收生成逻辑

销售订单确认或发货后生成应收发票：

```text
invoice_amount = shipped_amount 或 order_amount
due_date = invoice_date + customer.payment_terms
```

状态推进：

- 未收款：`open`。
- 部分收款：`partial`。
- 全额收款：`paid`。
- 超过到期日仍未收齐：`overdue`。

收款模拟：

- 信用等级 A 客户按期收款概率较高。
- 信用等级 C 客户逾期概率较高。
- 每次推进随机对部分 open/partial 应收生成收款流水。

### 7.8 应付生成逻辑

采购订单到货或开票后生成应付发票：

```text
invoice_amount = received_amount 或 purchase_amount
due_date = invoice_date + supplier.payment_terms
```

状态推进：

- 未付款：`open`。
- 部分付款：`partial`。
- 全额付款：`paid`。
- 超过到期日仍未付清：`overdue`。

付款模拟：

- 按账期和现金流压力随机支付。
- 对 A 级供应商付款更及时。
- 对逾期应付生成经营风险提示。

### 7.9 成本与毛利生成逻辑

按销售订单明细生成毛利快照：

```text
revenue = qty_shipped * unit_price
standard_cost = qty_shipped * item.standard_cost
gross_margin = revenue - standard_cost
gross_margin_rate = gross_margin / revenue
```

毛利异常判断：

- `gross_margin_rate < 15%`：低毛利。
- `gross_margin_rate < 5%`：严重低毛利。
- `qty_shipped = 0`：不生成毛利快照。

### 7.10 经营事件推进逻辑

每次 ERP 仿真推进时：

1. 低概率生成新销售订单。
2. 检查销售订单是否到达需求日期并生成发货。
3. 检查采购订单是否到达预计到货日期并生成收货。
4. 更新库存余额。
5. 对低库存物料生成采购订单或 MRP 建议。
6. 对销售订单生成或更新应收发票。
7. 对采购订单生成或更新应付发票。
8. 随机生成部分收款和付款流水。
9. 更新应收应付状态。
10. 更新成本毛利快照。
11. 生成新的 MRP 运行结果。

## 8. 状态汇总规则

### 8.1 销售订单履约率

```text
fulfillment_rate =
  销售订单明细已发数量合计 / 销售订单明细订购数量合计
```

### 8.2 采购到货率

```text
receipt_rate =
  采购订单明细已收数量合计 / 采购订单明细订购数量合计
```

### 8.3 库存健康度

```text
inventory_health =
  100 - 低库存物料占比 * 40 - 缺货物料占比 * 60 - 积压物料占比 * 20
```

### 8.4 应收逾期金额

```text
overdue_ar_amount =
  SUM(amount - paid_amount)
  WHERE status = 'overdue'
```

### 8.5 应付待付金额

```text
open_ap_amount =
  SUM(amount - paid_amount)
  WHERE status IN ('open', 'partial', 'overdue')
```

### 8.6 毛利率

```text
gross_margin_rate =
  SUM(gross_margin) / SUM(revenue)
```

## 9. 页面与数据接口支撑

### 9.1 ERP 总览

需要数据：

- 本月销售额。
- 本月采购额。
- 当前销售订单数。
- 当前采购订单数。
- 库存健康度。
- 低库存物料数量。
- 应收余额。
- 应收逾期金额。
- 应付余额。
- 综合毛利率。
- 最近销售订单。
- 最近采购订单。
- 低库存清单。

主要表：

- `erp_sales_orders`
- `erp_purchase_orders`
- `erp_inventory_balances`
- `erp_ar_invoices`
- `erp_ap_invoices`
- `erp_margin_snapshots`

### 9.2 客户

需要数据：

- 客户列表。
- 信用等级。
- 区域分布。
- 销售订单金额。
- 应收余额。
- 逾期金额。

主要表：

- `erp_customers`
- `erp_sales_orders`
- `erp_ar_invoices`

### 9.3 销售订单

需要数据：

- 订单列表。
- 客户。
- 订单金额。
- 需求日期。
- 发货进度。
- 订单状态。

主要表：

- `erp_sales_orders`
- `erp_sales_order_lines`
- `erp_customers`
- `erp_items`

### 9.4 物料与 BOM

需要数据：

- 物料列表。
- 物料类型。
- 标准成本。
- 安全库存。
- BOM 父项和子项。

主要表：

- `erp_items`
- `erp_boms`
- `erp_bom_lines`

### 9.5 供应商与采购订单

需要数据：

- 供应商列表。
- 采购订单列表。
- 到货进度。
- 预计到货日期。
- 逾期采购。

主要表：

- `erp_suppliers`
- `erp_purchase_orders`
- `erp_purchase_order_lines`
- `erp_items`

### 9.6 库存

需要数据：

- 库存余额。
- 可用库存。
- 低库存、缺货、积压。
- 出入库流水。

主要表：

- `erp_inventory_balances`
- `erp_inventory_movements`
- `erp_items`
- `erp_warehouses`

### 9.7 应收应付

需要数据：

- 应收发票。
- 应付发票。
- 收付款流水。
- 逾期账款。
- 待收待付金额。

主要表：

- `erp_ar_invoices`
- `erp_ap_invoices`
- `erp_payments`

### 9.8 成本毛利

需要数据：

- 销售收入。
- 标准成本。
- 毛利。
- 毛利率。
- 低毛利订单。
- 产品毛利排行。

主要表：

- `erp_margin_snapshots`
- `erp_sales_orders`
- `erp_sales_order_lines`
- `erp_items`

### 9.9 智能

需要数据：

- 销售订单统计。
- 采购订单统计。
- 库存健康分析。
- 应收应付分析。
- 毛利分析。
- MRP 建议。

主要表：

- ERP 全部业务表。

## 10. 可支撑的查询和报表

当前数据结构可支撑以下 ERP 查询与统计：

- 本月销售额是多少？
- 哪些客户应收逾期金额最高？
- 最近 30 天销售订单履约率如何？
- 哪些销售订单已经逾期？
- 哪些采购订单还没有完全到货？
- 哪些供应商交付风险较高？
- 哪些物料低于安全库存？
- 哪些物料存在积压风险？
- 最近一次 MRP 计算建议采购哪些物料？
- 哪些产品毛利率最低？
- 本月应收余额和应付余额分别是多少？
- 最近 30 天采购金额按供应商如何分布？

需要注意：

- ERP 中的 MRP 建议是计划层数据，不等于 MES 工单。
- ERP 中的库存出入库是企业资源视角，不等于 MES 工序流转。
- ERP 中的成本和毛利使用标准成本，不做真实财务核算。

## 11. 实现建议

首期实现时建议：

1. 新增 `lib/erp-types.ts`。
2. 新增 `lib/erp-simulation.ts`，与 SCADA、MES 仿真逻辑分离。
3. 在现有 SQLite 初始化流程中增加 ERP schema 和种子数据。
4. 新增 `/api/erp/overview`，统一返回 ERP 首页所需数据。
5. 新增 `/api/erp/intelligence/query`，提供 ERP 专用 DeepSeek 工具。
6. 将 `/erp` 从占位页升级为多视图页面。

数据库仍使用 SQLite。ERP 数据主要是单据、余额、流水和快照，采用低频事件推进即可，避免大量无意义增长。
