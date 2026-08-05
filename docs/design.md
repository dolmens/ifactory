# 工业数字化平台设计文档

## 1. 项目定位

本项目是一个工业数字化平台，当前重点建设 SCADA 模块，用于呈现工厂现场的实时监控、设备状态、工艺参数、异常报警和自动控制逻辑。

系统当前不接入真实 PLC、传感器或工业总线，而是通过内置仿真引擎生成实时数据和历史数据，使平台具备接近工业现场的视觉效果与交互体验。

界面和用户可见文案中不使用“演示”“Demo”“样例系统”等表述。系统应以正式平台的视觉和信息架构呈现。

## 2. 总体目标

第一阶段目标是完成一个可运行、可交互、可视化效果突出的 SCADA 系统。

核心要求：

- 具备工业数字化平台整体框架。
- 包含三个一级入口：SCADA、MES、ERP。
- 当前只重点实现 SCADA。
- MES 和 ERP 仅保留一级入口，不设计子菜单和业务联动。
- SCADA 能展示实时设备状态、工艺流程、参数趋势、报警和自动控制。
- 第一阶段不做登录认证，系统默认以操作员身份进入。
- 使用 SQLite 作为本地数据库，避免额外启动数据库服务。
- 通过仿真引擎持续生成设备数据、报警事件和控制动作。
- 数据增长可控，避免实时数据无限累积。
- 保留未来 AI 数据助手能力的架构空间，但第一阶段不实现 AI 功能。

## 3. 产品范围

### 3.1 当前实现范围

当前阶段实现：

- 工业数字化平台主框架。
- 一级导航：SCADA、MES、ERP。
- SCADA 总览。
- SCADA 工艺流程监控。
- SCADA 设备管理。
- SCADA 报警与事件。
- SCADA 自动控制规则。
- SCADA 趋势监控。
- 设备状态可视化。
- 实时仿真数据。
- SQLite 数据持久化。
- 自动控制规则联动。
- 控制动作和事件日志。

### 3.2 当前不实现范围

当前阶段不实现：

- 真实 PLC 接入。
- OPC UA、Modbus、MQTT 的真实通信。
- MES 业务流程。
- ERP 业务流程。
- MES、ERP、SCADA 之间的数据联动。
- AI 问答、AI 报表、AI 诊断。
- 登录、注册、用户认证。
- 生产级权限、安全审计和工业控制安全策略。
- 多租户。
- 高可用部署。

## 4. 信息架构

### 4.1 一级模块

平台包含三个一级模块：

```text
工业数字化平台
├── SCADA
├── MES
└── ERP
```

### 4.2 SCADA 二级导航

SCADA 当前规划以下页面：

```text
SCADA
├── 总览
├── 工艺流程
├── 设备
├── 报警
├── 控制规则
└── 趋势
```

### 4.3 路由规划

```text
/
/scada
/scada/process
/scada/devices
/scada/alarms
/scada/rules
/scada/trends
/mes
/erp
```

默认进入 `/scada`。

`/scada` 对应 SCADA 总览页面。进入系统后默认显示该页面。

MES 与 ERP 页面仅显示模块入口状态，不展开子功能。

## 5. 视觉与交互方向

### 5.1 整体风格

采用深色工业控制室风格，强调实时状态、运行反馈和异常感知。

建议风格：

- 深色背景。
- 高信息密度布局。
- 青色、绿色、橙色、红色作为状态色。
- 清晰的设备运行反馈。
- 适度发光、扫描、流动、闪烁等动效。
- 避免过度科幻装饰，保持工业系统可信度。

### 5.2 状态色建议

```text
正常运行：绿色
待机/停止：灰色
自动控制中：青色
注意：黄色
警告：橙色
严重报警：红色
维护：蓝色
离线：暗灰色
```

### 5.3 可视化效果要求

设备状态必须可视化表达，而不是只通过文字显示。

示例：

- 冷却液箱液位随数值升降。
- 冷却液液位低时变黄，过高时变红，正常时为蓝绿色。
- 冷却液泵或润滑泵运行时叶轮旋转，停止时静止。
- CNC 主轴、电机、风机运行时转动，停机时静止，故障时红色闪烁。
- 气动和液压管路有流动动画，流速随压力和阀门状态变化。
- 阀门打开为绿色，关闭为灰色，异常为红色。
- 主轴、刀具、热处理炉温度越高，设备或仪表颜色越偏橙红。
- 工件输送线或排屑机运行时物料移动，速度随设定值变化，堵塞时停止并触发报警。
- 加工设备运行时显示主轴负载、进给状态、刀具寿命和加工节拍。

## 6. 页面设计

### 6.1 SCADA 总览

目标：展示工厂当前运行状态。

核心区域：

- 顶部运行指标。
- 工厂健康度。
- 设备在线率。
- 当前报警数量。
- 关键设备运行状态。
- 关键工艺参数。
- 最近报警事件。
- 最近控制动作。
- 小型趋势曲线。

核心指标：

- 设备总数。
- 在线设备数。
- 运行设备数。
- 停止设备数。
- 报警数量。
- 严重报警数量。
- 自动控制动作次数。
- 当前车间负载。
- 当前能耗。

### 6.2 工艺流程

目标：作为 SCADA 的核心视觉页面，展示动态工艺链路。

建议布局：

- 中央为工艺流程图。
- 左侧为关键设备列表。
- 右侧为实时参数、报警和控制规则状态。
- 底部为最近控制动作和报警流。

首期建议构建一个金属件加工工艺车间：

```text
原料暂存 -> 自动上料 -> CNC 车削 -> CNC 铣削 -> 钻孔/攻丝 -> 去毛刺 -> 清洗/冷却 -> 热处理 -> 尺寸检测 -> 成品暂存
```

可视对象：

- 原料架。
- 上下料机械手。
- CNC 车床。
- CNC 加工中心。
- 钻孔/攻丝工位。
- 磨床或去毛刺设备。
- 清洗机。
- 热处理炉。
- 冷却液箱。
- 冷却液泵或润滑泵。
- 阀门。
- 气动和液压管路。
- 流量计、气压表、液压表。
- 压力表。
- 温度仪表。
- 电机。
- 风机。
- 工件输送线。
- 排屑机。
- 加工工位。
- 视觉检测相机。
- 三坐标检测机。
- 机器人。

### 6.3 设备

目标：管理和查看所有设备。

功能：

- 设备列表。
- 设备状态筛选。
- 设备类型筛选。
- 所属区域筛选。
- 设备详情抽屉或详情页。
- 手动启动、停止、切换模式。
- 对支持调速的设备进行手动速度设定。
- 查看设备实时点位。
- 查看设备最近报警。
- 查看设备最近控制动作。

设备详情字段：

- 设备编号。
- 设备名称。
- 设备类型。
- 所属区域。
- 所属工艺段。
- 当前模式。
- 指令状态。
- 实际状态。
- 在线状态。
- 联锁状态。
- 健康度。
- 当前速度。
- 目标速度。
- 当前运行时长。
- 最近维护时间。

工件输送线、排屑机、电机、风机等支持调速的设备，应在详情中提供速度控制组件。工件输送线第一版需要支持速度滑块或步进输入，范围建议为 `0-100%`。

工件输送线速度控制行为：

```text
用户将工件输送线目标速度设置为 70%
-> 写入 control_actions
-> 更新设备 target_speed_percent = 70
-> 仿真引擎让 current_speed_percent 平滑靠近 70
-> 工件输送线动画速度同步变化
-> 关联点位 speed、current、power、throughput 随速度变化
```

### 6.4 报警

目标：集中展示异常事件。

功能：

- 报警列表。
- 报警等级筛选。
- 报警状态筛选。
- 设备筛选。
- 时间范围筛选。
- 报警确认。
- 报警恢复记录。
- 报警详情。

报警状态：

```text
active
acknowledged
cleared
```

报警等级：

```text
info
warning
critical
emergency
```

### 6.5 控制规则

目标：展示自动控制逻辑，并体现规则触发后的动作。

功能：

- 规则列表。
- 规则启用/停用。
- 规则触发条件展示。
- 规则动作展示。
- 最近触发时间。
- 最近触发结果。
- 规则触发日志。

典型规则：

```text
冷却液液位 < 25% 且冷却液泵处于自动模式 -> 触发低液位报警并限制 CNC 启动
主轴温度 > 80°C -> 启动冷却风机并降低主轴负载
液压压力 < 4.5MPa -> 停止相关加工设备并触发报警
气压 > 0.75MPa -> 打开泄压阀
主轴振动 > 阈值且持续 30 秒 -> 触发刀具或主轴维护报警
排屑机堵转 -> 停止排屑机并触发严重报警
工件输送线负载过高且速度 > 80% -> 自动降速到 60%
热处理炉温度 > 设定值上限 -> 停止加热并启动排风
```

规则设计应包含：

- 启用状态。
- 条件表达式。
- 动作表达式。
- 优先级。
- 冷却时间。
- 迟滞区间。
- 是否需要设备处于自动模式。
- 最近触发时间。

### 6.6 趋势

目标：查看工艺参数变化。

功能：

- 选择设备。
- 选择点位。
- 选择时间范围。
- 多曲线对比。
- 阈值线显示。
- 最近 5 分钟、1 小时、24 小时切换。
- 曲线 tooltip。

点位类型：

- 温度。
- 压力。
- 料位/液位。
- 流量。
- 电流。
- 电压。
- 转速。
- 速度设定。
- 振动。
- 能耗。
- 产量。
- 主轴负载。
- 进给倍率。
- 刀具寿命。
- 加工节拍。
- 冷却液浓度。

## 7. 设备模型

### 7.1 设备类型

首期建议内置以下设备类型：

```text
raw_material_rack
loading_robot
cnc_lathe
cnc_machining_center
drilling_tapping_station
grinder
deburring_machine
washing_machine
heat_treatment_furnace
coolant_tank
coolant_pump
lubrication_pump
hydraulic_station
air_compressor
valve
motor
spindle
fan
conveyor
chip_conveyor
sensor
plc
robot
cmm
vision_inspection
```

### 7.2 设备状态模型

设备不要只使用单一开关状态，应分层建模。

字段建议：

```text
command_state: run | stop
actual_state: running | stopped | starting | stopping | faulted
mode: auto | manual | maintenance
online_status: online | offline
interlock_state: clear | blocked
health_score: 0-100
current_speed_percent: 0-100
target_speed_percent: 0-100
```

说明：

- `command_state` 表示管理端或控制规则下发的期望状态。
- `actual_state` 表示仿真现场的实际状态。
- `mode` 决定自动规则是否允许接管设备。
- `online_status` 表示设备是否在线。
- `interlock_state` 表示设备是否因安全或工况原因禁止启动。
- `current_speed_percent` 表示支持调速设备的当前实际速度。
- `target_speed_percent` 表示支持调速设备的目标速度设定。

### 7.3 手动控制行为

当用户在管理端关闭设备：

1. 写入控制动作日志。
2. 更新设备 `command_state = stop`。
3. 设备进入 `stopping`。
4. 一段时间后进入 `stopped`。
5. 设备关联点位逐渐下降或归零。
6. 上下游工艺状态随之变化。
7. 如果设备处于自动模式，缺料、过温、过压等规则可能尝试执行自动动作。

为了避免用户手动停机后被自动规则立即启动，建议默认：

```text
用户手动停止设备时，将 mode 切换为 manual。
自动规则只控制 mode = auto 的设备。
```

### 7.4 手动速度控制

工件输送线必须支持手动速度控制，排屑机建议支持手动速度控制。

控制原则：

- 只允许控制在线设备。
- 维护模式下禁止调速。
- 联锁阻止时禁止调速。
- 速度范围限制为 `0-100%`。
- 停止状态下设置速度只更新目标速度，不立即运行。
- 运行状态下设置速度后，实际速度应平滑变化。
- 所有速度设定写入控制动作日志。

手动速度控制不等同于启动命令。若工件输送线处于停止状态，用户应先启动设备，或在交互上明确提供“启动并设置速度”的操作。

## 8. 点位模型

### 8.1 点位类型

```text
temperature
pressure
level
flow
current
voltage
speed
speed_setpoint
vibration
power
energy
production_count
quality_rate
spindle_load
feed_override
tool_life
cycle_time
coolant_concentration
```

### 8.2 点位字段

每个点位应包含：

- 点位编号。
- 点位名称。
- 所属设备。
- 点位类型。
- 单位。
- 当前值。
- 最小值。
- 最大值。
- 报警下限。
- 报警上限。
- 严重报警下限。
- 严重报警上限。
- 采样周期。
- 是否启用。

## 9. 自动控制逻辑

### 9.1 控制原则

自动控制逻辑用于体现 SCADA 的联动能力，但不承担真实工业安全控制职责。

规则执行应遵循：

- 只控制在线设备。
- 只控制自动模式设备。
- 不控制维护模式设备。
- 不控制联锁阻止的设备。
- 使用冷却时间避免频繁启停。
- 使用迟滞区间避免阈值附近抖动。
- 所有动作写入日志。

### 9.2 冷却液与加工设备规则

示例：

```text
规则：冷却液低液位限制加工
条件：冷却液箱液位 < 25%
附加条件：CNC 设备 mode = auto，online_status = online
动作：触发报警，限制 CNC 从 stopped 进入 running
冷却时间：30 秒
```

```text
规则：冷却液严重低液位停机保护
条件：冷却液箱液位 < 12%
动作：停止 CNC 主轴和冷却液泵，生成严重报警
冷却时间：30 秒
```

### 9.3 温度与冷却规则

```text
条件：CNC 主轴温度 > 80°C
动作：启动冷却风机
报警：生成主轴温度过高报警
```

```text
条件：CNC 主轴温度 < 65°C
动作：停止冷却风机
```

```text
条件：热处理炉温度 > 工艺设定上限
动作：停止加热并启动排风
报警：生成炉温超限报警
```

### 9.4 压力与阀门规则

```text
条件：气动管路压力 > 0.75MPa
动作：打开泄压阀
报警：生成气压过高报警
```

```text
条件：气动管路压力 < 0.55MPa
动作：关闭泄压阀
```

```text
条件：液压站压力 < 4.5MPa
动作：停止相关加工设备
报警：生成液压压力不足报警
```

### 9.5 主轴与电机振动规则

```text
条件：主轴振动 > 7.5mm/s 且持续 30 秒
动作：生成主轴维护报警
```

```text
条件：电机电流 > 额定电流 120% 且持续 10 秒
动作：停止对应设备并生成过载报警
```

## 10. 仿真数据设计

### 10.1 数据生成目标

仿真数据不能是完全随机数，应具备工业规律。

模拟特征：

- 白班设备稼动率较高，夜班设备稼动率较低。
- CNC 启动后主轴温度、电流、振动和负载上升。
- 冷却液泵运行时流量和压力上升，冷却液液位缓慢变化。
- 液压站和空压机状态影响压力、阀门和夹具动作。
- 工件输送线运行时节拍上升，排屑机运行时堵塞风险下降。
- 设备停机后转速、电流、流量和主轴负载下降。
- 偶发报警。
- 设备运行时间越久，健康度缓慢下降。
- 维护后健康度恢复。

### 10.2 实时数据策略

实时数据分为两类：

- 当前状态：更新覆盖，不无限新增。
- 趋势读数：按时间插入，但有保留窗口。

建议：

```text
current_device_states：保存当前状态，持续 update
tag_readings：保存趋势数据，持续 insert
```

### 10.3 数据保留策略

为避免 SQLite 文件持续膨胀，需要自动清理。

建议默认策略：

```text
秒级数据：保留最近 1 小时
分钟级数据：保留最近 7 天
报警记录：保留最近 90 天
控制动作：保留最近 90 天
事件日志：保留最近 90 天
```

### 10.4 运行模式

系统可支持：

```text
live：实时运行并写入滚动数据
frozen：冻结数据，不继续写入
reset：重置数据库到初始状态
```

第一阶段默认使用 `live`。

## 11. 数据库设计

数据库使用 SQLite。

推荐 ORM：Drizzle ORM。

SQLite 适合当前项目，因为：

- 不需要独立数据库服务。
- 单文件便于复制和交付。
- 足以支撑当前规模的设备、点位、报警和趋势数据。
- 适合本地 seed 和仿真引擎。

### 11.1 表结构规划

#### factories

工厂。

```text
id
name
code
location
created_at
updated_at
```

#### areas

区域或车间。

```text
id
factory_id
name
code
type
created_at
updated_at
```

#### production_lines

产线。

```text
id
area_id
name
code
status
created_at
updated_at
```

#### devices

设备。

```text
id
line_id
name
code
device_type
mode
command_state
actual_state
online_status
interlock_state
health_score
runtime_seconds
current_speed_percent
target_speed_percent
last_maintenance_at
created_at
updated_at
```

#### tags

点位。

```text
id
device_id
name
code
tag_type
unit
current_value
min_value
max_value
warning_low
warning_high
critical_low
critical_high
sample_interval_ms
enabled
created_at
updated_at
```

#### tag_readings

点位历史读数。

```text
id
tag_id
value
quality
granularity
recorded_at
```

索引：

```text
tag_id + recorded_at
granularity + recorded_at
```

#### alarms

报警。

```text
id
device_id
tag_id
alarm_code
title
message
severity
status
value
threshold
triggered_at
acknowledged_at
cleared_at
created_at
updated_at
```

#### control_rules

控制规则。

```text
id
name
code
description
enabled
priority
condition_json
action_json
cooldown_seconds
hysteresis_json
last_triggered_at
created_at
updated_at
```

#### control_actions

控制动作。

```text
id
rule_id
device_id
source
action_type
from_state
to_state
setpoint_value
result
message
created_at
```

`source` 可选：

```text
manual
rule
system
```

#### event_logs

事件日志。

```text
id
event_type
entity_type
entity_id
severity
message
payload_json
created_at
```

#### simulation_state

仿真引擎状态。

```text
id
key
value_json
updated_at
```

## 12. API 设计

### 12.1 页面数据 API

```text
GET /api/scada/overview
GET /api/scada/process
GET /api/scada/devices
GET /api/scada/devices/:id
GET /api/scada/alarms
GET /api/scada/rules
GET /api/scada/trends
```

### 12.2 控制 API

```text
POST /api/scada/devices/:id/command
POST /api/scada/devices/:id/speed
POST /api/scada/alarms/:id/ack
POST /api/scada/rules/:id/toggle
```

速度控制请求示例：

```text
POST /api/scada/devices/:id/speed
body: { targetSpeedPercent: 70 }
```

### 12.3 实时 API

建议使用 Server-Sent Events。

```text
GET /api/scada/events
```

推送事件类型：

```text
device_state
tag_update
alarm_created
alarm_updated
control_action
overview_update
```

### 12.4 仿真 API

```text
POST /api/simulation/start
POST /api/simulation/stop
POST /api/simulation/reset
GET /api/simulation/status
```

第一阶段也可以不暴露全部仿真 API，只在开发脚本和后台任务中运行。

## 13. 前端组件规划

### 13.1 布局组件

```text
AppShell
TopNavigation
ModuleTabs
ScadaSidebar
StatusBar
```

### 13.2 SCADA 组件

```text
OverviewMetrics
ProcessDiagram
DeviceCard
DeviceStatusBadge
TankWidget
PumpWidget
ValveWidget
MotorWidget
FanWidget
ConveyorWidget
SpeedControl
GaugeWidget
TrendChart
AlarmTicker
AlarmTable
ControlRuleList
ControlActionFeed
```

### 13.3 图形实现建议

首期优先使用 React + SVG + CSS 动画实现设备可视化。

原因：

- 设备图形可控。
- 动画实现直接。
- 比 3D 更容易保证开发速度。
- 适合工艺流程图。
- 后续可扩展到 Canvas 或 Three.js。

## 14. 技术栈

### 14.1 推荐技术栈

```text
Next.js
React 19
TypeScript
Tailwind CSS v4
shadcn/ui
lucide-react
Apache ECharts
Framer Motion 或 CSS 动画
SQLite
Drizzle ORM
Server-Sent Events
```

### 14.2 选择理由

Next.js：

- 适合做全栈应用。
- 页面、API、数据访问可以在同一项目内完成。
- 便于本地运行和后续部署。

React 19：

- 当前主流前端 UI 框架。
- 组件化适合复杂监控页面。

Tailwind CSS v4 + shadcn/ui：

- 适合快速构建现代后台界面。
- 样式可控，不容易被组件库限制。

Apache ECharts：

- 工业监控、趋势图、仪表盘能力强。
- 适合多曲线、大屏、阈值线等场景。

SQLite：

- 不需要额外启动数据库。
- 单文件便于交付。
- 满足当前仿真规模。

Drizzle ORM：

- 轻量。
- TypeScript 体验好。
- 适合 SQLite。

Server-Sent Events：

- 比 WebSocket 更轻量。
- 适合服务器向前端推送实时状态。

## 15. 未来 AI 能力预留

未来 AI 能力将直接承担数据查询、分析和报表生成，不单独建设传统固定报表模块。

当前阶段只做架构预留，不实现 AI 页面和模型接入。

### 15.1 未来能力

```text
自然语言查询设备状态
自然语言查询报警记录
自然语言分析趋势数据
自动生成运行日报
自动生成班次报告
自动生成设备健康报告
异常原因解释
控制规则调整建议
```

### 15.2 当前需要预留的设计原则

- 数据表命名清晰。
- 字段语义明确。
- 点位类型和单位规范。
- 页面查询逻辑封装为服务函数。
- 报警、控制动作、事件日志完整记录。
- 避免页面直接拼接 SQL。

### 15.3 未来 AI 工具边界

AI 不应直接无限制访问数据库。

未来应通过受控工具访问数据：

```text
queryDevices
queryTagReadings
queryAlarms
queryControlActions
summarizeOverview
generateReport
```

如果未来允许 AI 生成 SQL，应限制为只读查询，并限制表范围、时间范围和返回行数。

## 16. 开发阶段拆分

### 16.1 阶段一：项目骨架

目标：

- 创建 Next.js 项目。
- 接入 Tailwind CSS。
- 建立平台布局。
- 建立 SCADA、MES、ERP 一级入口。
- 不建设登录页，默认进入 SCADA 总览。
- 建立 SQLite 和 Drizzle 基础结构。

### 16.2 阶段二：数据模型与种子数据

目标：

- 建立数据库 schema。
- 生成工厂、区域、产线、设备、点位。
- 生成历史趋势数据。
- 生成报警和控制动作样本。

### 16.3 阶段三：仿真引擎

目标：

- 实时更新设备状态。
- 实时生成点位读数。
- 执行自动控制规则。
- 生成报警和恢复事件。
- 清理过期趋势数据。

### 16.4 阶段四：SCADA 可视化页面

目标：

- 完成总览页面。
- 完成工艺流程图。
- 完成设备列表和详情。
- 完成报警页面。
- 完成控制规则页面。
- 完成趋势页面。

### 16.5 阶段五：交互与打磨

目标：

- 设备启停交互。
- 规则触发高亮。
- 报警确认。
- 动画优化。
- 响应式适配。
- 性能检查。

## 17. 第一版验收标准

第一版完成后，应满足：

- 启动应用不需要独立数据库服务。
- 进入系统后不需要登录，默认看到 SCADA 总览。
- 可切换到 MES 和 ERP 一级入口。
- SCADA 总览有实时变化的数据。
- 工艺流程图中设备状态会动态变化。
- 冷却液液位、主轴温度、气压/液压、电机、冷却液泵、阀门、工件输送线、排屑机有明确视觉反馈。
- 管理端可以手动启动或停止设备。
- 管理端可以手动调整工件输送线速度。
- 手动停止设备后，相关参数和上下游状态会变化。
- 调整工件输送线速度后，动画速度、实际速度点位、电流、功率和加工节拍变化应同步体现。
- 自动控制规则会根据条件触发。
- 报警会随异常工况生成、确认和恢复。
- 趋势图能查看历史参数变化。
- SQLite 数据不会无限增长。
- 代码结构保留未来 AI 数据助手扩展空间。

## 18. 推荐初始设备与点位规模

第一版建议规模：

```text
1 个工厂
3 个区域
3 条产线或工艺段
30-50 台设备
150-300 个点位
最近 24 小时分钟级历史数据
最近 1 小时秒级实时数据
50-200 条报警历史
50-200 条控制动作历史
```

该规模足以展示系统功能，同时不会给 SQLite 和前端渲染造成明显压力。

## 19. 命名规范

### 19.1 用户界面命名

允许使用：

```text
工业数字化平台
SCADA
MES
ERP
实时监控
设备状态
工艺流程
运行概览
控制规则
报警事件
数据趋势
```

避免使用：

```text
演示
Demo
样例
测试平台
模拟演示
```

### 19.2 代码命名

代码内部可以使用 `simulation` 表示仿真引擎，但用户界面中不出现对应中文描述。

## 20. 关键设计决策

### 20.1 使用 SQLite

当前系统选择 SQLite，而不是 PostgreSQL 或 TimescaleDB。

原因：

- 降低启动成本。
- 避免额外数据库服务。
- 方便本地运行和交付。
- 当前数据规模足够。

### 20.2 AI 后置

AI 查询、分析和报表能力作为下一阶段能力，不进入第一版。

原因：

- 第一版重点是 SCADA 视觉和实时联动。
- 过早引入 AI 会分散开发重点。
- 当前只需保证数据结构清晰，便于未来 AI 使用。

### 20.3 MES 和 ERP 仅保留入口

当前只需要让系统整体看起来是工业数字化平台，不展开 MES 和 ERP。

原因：

- 保持项目范围可控。
- 避免影响 SCADA 主功能质量。
- 后续可按需扩展。

### 20.4 可视化优先

第一版应优先保证工艺流程、设备动画、状态变化和报警联动的可视化效果。

原因：

- 这是系统当前最强展示价值。
- 视觉反馈比报表更能体现 SCADA 特征。
