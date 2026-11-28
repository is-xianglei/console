// 业务语义层：版本业务文档（Markdown）与业务澄清沉淀的七类业务模型。

import type { BusinessCanvas, BusinessModelSnapshot, VersionSemanticLayer } from '@/interfaces/ontology/model'
import { daysAgo } from './random'

const EQUIPMENT_DOC_V3 = `# 设备运维本体业务说明

## 1. 业务背景

整车厂四条产线（冲压、焊装、涂装、总装）共有 36 台关键设备。过去设备异常依赖班组巡检发现，告警与工单分散在 SCADA、MES 与纸质派工单中，**平均响应时间超过 2 小时**。本本体把设备、测点、告警、工单、备件与班组统一建模，让哨兵替人盯住状态变化，并在需要时发起受控的处置动作。

### 1.1 建设目标

- 严重告警 30 分钟内必有工单，P1 工单 4 小时内完工
- 关键设备过温时，经人工确认后 5 分钟内完成停机
- 备件低于安全库存当天发起补货，杜绝「等件停机」

## 2. 核心对象

| 对象 | 主键 | 关键属性 | 数据来源 |
| --- | --- | --- | --- |
| 设备 | 设备编码 | 运行状态、累计运行小时、关键等级、健康分 | 设备台账（成品数据集） |
| 产线 | 产线编码 | 车间、小时产能、产线状态 | 产线主数据 |
| 传感器 | 传感器编码 | 测点类型、最新读数、上下限 | 传感器实时读数 |
| 告警 | 告警编号 | 级别、类型、处理状态、发生时间 | 告警事件 |
| 工单 | 工单号 | 类型、优先级、状态、要求完成时间 | 维修工单 |
| 备件 | 备件编号 | 库存数量、安全库存 | 备件库存 |
| 班组 | 班组编码 | 班次、班组长、人数 | 班组花名册（人工维护） |
| 维修记录 | 记录编号 | 故障描述、处理措施、停机时长、费用 | 维修记录 |

### 2.1 计算属性

- **健康分** = 100 − 累计运行小时 ÷ 800 − 状态扣分（维修 18 分、停机 25 分），取值 0~100。
- 健康分低于 60 视为「需要关注」，进入健康分哨兵的观察范围。

## 3. 对象关系

\`\`\`mermaid
flowchart LR
  产线 -- 包含设备 --> 设备
  设备 -- 装有传感器 --> 传感器
  传感器 -- 触发告警 --> 告警
  告警 -- 生成工单 --> 工单
  工单 -- 维修对象 --> 设备
  工单 -- 指派班组 --> 班组
  工单 -- 领用备件 --> 备件
  工单 -- 产出维修记录 --> 维修记录
\`\`\`

## 4. 业务流程

### 4.1 告警到工单

1. 传感器读数超过上限，告警事件写入资产湖并灌入本体。
2. 「严重告警未派单」哨兵每 5 分钟扫描一次，严重告警 30 分钟未处理时自动执行「创建维修工单」。
3. 班组长在工单上执行「派工」，工单进入处理中。
4. 完工后录入维修记录，告警执行「关闭告警」。

### 4.2 过温停机

温度测点超过上限时，「设备过温」哨兵为对应设备申请「紧急停机」。停机会中断产线，因此**必须人工审批**；A 类关键设备还需在参数中确认已与产线沟通。

## 5. 哨兵与动作

| 哨兵 | 绑定 | 判定条件 | 处置动作 | 运行状态 |
| --- | --- | --- | --- | --- |
| 设备过温 | 传感器 × 设备 | 最新读数 > 上限 | 紧急停机（需审批） | 在线 |
| 严重告警未派单 | 告警 | 严重且 30 分钟未处理 | 创建维修工单 | 在线 |
| 备件低于安全库存 | 备件 | 库存 < 安全库存 | 备件补货申请（需审批） | 在线 |
| 健康分低于 60 | 设备 × 工单 | 健康分 < 60 且有待派工工单 | 派工给夜班应急组 | 影子 |

## 6. 自治等级

- **L0 影子**：绑定的哨兵全部静默，只记录不执行（健康分派工目前处于此级）。
- **L1 人审**：每次执行都要人工批准（紧急停机、备件补货）。
- **L2 自动**：命中即执行（创建维修工单、派工、关闭告警）。

近 20 次批准率 ≥ 90% 的 L1 动作会被建议晋升为 L2。

## 7. 指标口径

| 指标 | 口径 |
| --- | --- |
| 告警响应时长 | 告警发生 → 关联工单创建 |
| 工单完工率 | 已完成 + 已关闭 ÷ 全部工单 |
| 设备可用率 | 运行中设备 ÷ 设备总数 |
`

const EQUIPMENT_DOC_V32 = `${EQUIPMENT_DOC_V3}
## 8. 本版变更（v3.2）

- 新增动作 **告警升级**：把告警级别置为严重并短信通知车间主任或设备部长。
- 备件增加 **采购周期（天）**，补货申请据此判断是否加急。
- 「设备过温」哨兵只认 10 分钟内的新鲜采样，避免离线测点误触发停机。
`

const EQUIPMENT_DOC_V2 = `# 设备运维本体业务说明（v2）

## 1. 范围

本版在首版五类对象基础上接入 **传感器** 与 **告警**，打通「测点超限 → 告警 → 工单」闭环。

| 对象 | 说明 |
| --- | --- |
| 传感器 | 温度、振动、电流测点 |
| 告警 | 由传感器超限产生 |

## 2. 新增哨兵

- 设备过温：温度读数超过上限时申请紧急停机（需审批）。
- 严重告警未派单：严重告警 30 分钟未处理时自动建单。

\`\`\`mermaid
flowchart LR
  传感器 --> 告警 --> 工单 --> 设备
\`\`\`
`

const QUALITY_DOC = `# 质量追溯本体业务说明

## 1. 目标

任何一个缺陷都能在 5 分钟内追溯到 **批次、产线、设备、班组与来料供应商**。

## 2. 对象

| 对象 | 主键 | 说明 |
| --- | --- | --- |
| 产品批次 | 批次号 | 合格率由函数计算 |
| 检验记录 | 检验单号 | 来料 / 过程 / 成品检验 |
| 缺陷 | 缺陷编号 | 按名称匹配映射 |
| 供应商 | 供应商编码 | 人工维护名录 |
| 设备 / 产线 / 班组 | — | 与设备运维本体同源 |

## 3. 追溯链路

\`\`\`mermaid
flowchart LR
  供应商 --> 产品批次 --> 检验记录 --> 缺陷
  检验记录 --> 设备
  检验记录 --> 班组
  产品批次 --> 产线
\`\`\`

## 4. 规则

- 批次合格率低于 95% 申请冻结，冻结需质量经理审批。
`

const SCHEDULING_DOC = `# 生产排程本体（草稿）

> 建模中，尚未接入数据。

## 1. 待确认问题

| 问题 | 负责人 |
| --- | --- |
| 订单交付日期以销售订单还是计划订单为准 | 计划科 |
| 设备换型时间是否计入工序标准工时 | 工艺科 |

\`\`\`mermaid
flowchart TD
  生产订单 --> 工序 --> 设备
  排程计划 --> 生产订单
\`\`\`
`

/** 版本 ID → 业务文档。没有条目的版本 semantic 为 null。 */
export function buildSemanticLayers(now: Date): Record<string, VersionSemanticLayer> {
  const layer = (title: string, md: string, revision: number, age: number): VersionSemanticLayer => ({
    documentTitle: title, documentMd: md, semanticRevision: revision, updatedAt: daysAgo(now, age),
  })
  return {
    'ver-equipment-v2': layer('设备运维本体业务说明（v2）', EQUIPMENT_DOC_V2, 2, 90),
    'ver-equipment-v2-1': layer('设备运维本体业务说明', EQUIPMENT_DOC_V3, 4, 24),
    'ver-equipment-v3': layer('设备运维本体业务说明', EQUIPMENT_DOC_V3, 4, 21),
    'ver-equipment-v3-1': layer('设备运维本体业务说明', EQUIPMENT_DOC_V3, 4, 21),
    'ver-equipment-v3-2': layer('设备运维本体业务说明', EQUIPMENT_DOC_V32, 5, 2),
    'ver-quality-v2': layer('质量追溯本体业务说明', QUALITY_DOC, 3, 40),
    'ver-quality-v2-1': layer('质量追溯本体业务说明', QUALITY_DOC, 3, 40),
    'ver-scheduling-v0': layer('生产排程本体（草稿）', SCHEDULING_DOC, 1, 8),
  }
}

const EQUIPMENT_CANVAS: BusinessCanvas = {
  objects: [
    {
      id: 'bm-obj-device', name: 'equipment', display_name: '设备', description: '产线上的生产设备',
      key_attribute: '设备编码',
      attributes: [
        { name: 'status', display_name: '运行状态', type_hint: '枚举' },
        { name: 'run_hours', display_name: '累计运行小时', type_hint: '数值' },
        { name: 'health_score', display_name: '健康分', type_hint: '派生数值' },
      ],
      relations: [{ name: 'has_sensor', display_name: '装有传感器', target: '传感器' }, { name: 'on_line', display_name: '所属产线', target: '产线' }],
    },
    {
      id: 'bm-obj-alarm', name: 'alarm', display_name: '告警', description: '测点超限产生的告警',
      key_attribute: '告警编号',
      attributes: [{ name: 'level', display_name: '告警级别', type_hint: '枚举' }, { name: 'status', display_name: '处理状态', type_hint: '枚举' }],
      relations: [{ name: 'creates_order', display_name: '生成工单', target: '工单' }],
    },
    {
      id: 'bm-obj-work-order', name: 'work_order', display_name: '工单', description: '维修、保养与点检工单',
      key_attribute: '工单号',
      attributes: [{ name: 'priority', display_name: '优先级', type_hint: '枚举' }, { name: 'due_at', display_name: '要求完成时间', type_hint: '时间' }],
      relations: [{ name: 'assigned_team', display_name: '指派班组', target: '班组' }, { name: 'uses_part', display_name: '领用备件', target: '备件' }],
    },
    {
      id: 'bm-obj-maintenance', name: 'maintenance_record', display_name: '维修记录', description: '工单完工后的维修过程记录',
      key_attribute: '记录编号',
      attributes: [{ name: 'downtime_minutes', display_name: '停机时长', type_hint: '数值' }, { name: 'cost', display_name: '维修费用', type_hint: '数值' }],
      relations: [{ name: 'from_order', display_name: '来源工单', target: '工单' }],
    },
    {
      id: 'bm-obj-spare-part', name: 'spare_part', display_name: '备件', description: '维修消耗的备品备件',
      key_attribute: '备件编号',
      attributes: [{ name: 'stock_qty', display_name: '库存数量', type_hint: '数值' }, { name: 'safety_stock', display_name: '安全库存', type_hint: '数值' }],
      relations: [],
    },
  ],
  actors: [
    { id: 'bm-actor-team-leader', name: 'team_leader', display_name: '维修班组长', kind: 'role', responsibilities: ['接收并派发工单', '确认完工'] },
    { id: 'bm-actor-equipment-manager', name: 'equipment_manager', display_name: '设备主管', kind: 'person', responsibilities: ['审批紧急停机', '复核 A 类设备异常'] },
    { id: 'bm-actor-buyer', name: 'buyer', display_name: '备件采购员', kind: 'role', responsibilities: ['审批补货申请', '跟踪到货'] },
    { id: 'bm-actor-mes', name: 'mes', display_name: 'MES 系统', kind: 'system', responsibilities: ['执行停机指令', '回传设备状态'] },
  ],
  behaviors: [
    { id: 'bm-beh-create-order', name: 'create_work_order', display_name: '创建维修工单', trigger: '严重告警 30 分钟未处理', actor: '哨兵', object: '告警', outcome: '生成 P1 工单并关联告警', constraints: ['一个告警只生成一张工单'], needs_approval: false },
    { id: 'bm-beh-stop', name: 'emergency_stop', display_name: '紧急停机', trigger: '温度读数超过上限', actor: '设备主管', object: '设备', outcome: '设备停机，产线降速', constraints: ['A 类设备需与产线确认', '停机原因必填'], needs_approval: true },
    { id: 'bm-beh-replenish', name: 'replenish', display_name: '备件补货', trigger: '库存低于安全库存', actor: '备件采购员', object: '备件', outcome: 'ERP 生成采购申请', constraints: ['申请量 = 2 × 安全库存 − 当前库存'], needs_approval: true },
    { id: 'bm-beh-close-alarm', name: 'close_alarm', display_name: '关闭告警', trigger: '工单完工', actor: '维修班组长', object: '告警', outcome: '告警状态置为已关闭', constraints: ['必须填写处理结论'], needs_approval: false },
    { id: 'bm-beh-escalate', name: 'escalate_alarm', display_name: '告警升级', trigger: '告警长时间未关闭', actor: '维修班组长', object: '告警', outcome: '级别升为严重并通知上级', constraints: [], needs_approval: false },
  ],
  events: [
    { id: 'bm-evt-overheat', name: 'overheat', display_name: '设备过温', source: '温度传感器', payload: ['传感器编码', '读数', '上限'], consequences: ['申请紧急停机'] },
    { id: 'bm-evt-alarm', name: 'critical_alarm', display_name: '严重告警产生', source: '告警事件', payload: ['告警编号', '告警类型'], consequences: ['30 分钟后检查是否派单'] },
    { id: 'bm-evt-shortage', name: 'stock_shortage', display_name: '库存跌破安全线', source: '备件库存', payload: ['备件编号', '库存数量'], consequences: ['发起补货申请'] },
  ],
  rules: [
    { id: 'bm-rule-p1', name: 'p1_sla', display_name: 'P1 工单时限', kind: 'constraint', applies_to: '工单', statement: 'P1 工单须在 4 小时内完工', error_message: 'P1 工单已超时' },
    { id: 'bm-rule-stop', name: 'stop_approval', display_name: '停机审批', kind: 'approval', applies_to: '设备', statement: '紧急停机必须经设备主管批准', error_message: '未经批准不得停机' },
    { id: 'bm-rule-health', name: 'health_score', display_name: '健康分口径', kind: 'derivation', applies_to: '设备', statement: '健康分 = 100 − 运行小时 / 800 − 状态扣分', error_message: '' },
    { id: 'bm-rule-overheat', name: 'overheat_alert', display_name: '过温判定', kind: 'alert', applies_to: '传感器', statement: '温度读数超过上限且采样在 10 分钟内', error_message: '' },
  ],
  processes: [
    {
      id: 'bm-proc-alarm-to-order', name: 'alarm_to_order', display_name: '告警到工单闭环', goal: '严重告警 30 分钟内有人处理', trigger: '严重告警产生',
      steps: [
        { seq: 1, name: '告警入湖', actor: 'MES 系统', behavior: null },
        { seq: 2, name: '自动建单', actor: '哨兵', behavior: '创建维修工单' },
        { seq: 3, name: '派工', actor: '维修班组长', behavior: '派工' },
        { seq: 4, name: '完工关闭', actor: '维修班组长', behavior: '关闭告警' },
      ],
      branches: [{ condition: '告警已在 30 分钟内被确认 → 不建单' }],
      metrics: [{ name: 'response_minutes', display_name: '告警响应时长' }, { name: 'close_rate', display_name: '工单完工率' }],
      expected_outcome: '严重告警全部在 30 分钟内进入工单流程',
    },
    {
      id: 'bm-proc-overheat-stop', name: 'overheat_stop', display_name: '过温停机', goal: '避免设备过热损坏', trigger: '温度超限',
      steps: [
        { seq: 1, name: '哨兵命中', actor: '哨兵', behavior: null },
        { seq: 2, name: '人工审批', actor: '设备主管', behavior: '紧急停机' },
        { seq: 3, name: 'MES 执行停机', actor: 'MES 系统', behavior: null },
      ],
      branches: [{ condition: '设备主管拒绝 → 记录决策，继续观察' }],
      metrics: [{ name: 'approval_minutes', display_name: '审批时长' }],
      expected_outcome: '过温设备 5 分钟内安全停机',
    },
  ],
  scenarios: [
    {
      id: 'bm-scn-night-overheat', name: 'night_overheat', display_name: '夜班焊接机器人过温', goal: '夜班无人值守时快速止损', process_ref: '过温停机',
      actors: ['设备主管', '夜班应急组'], objects: ['设备', '传感器', '工单'], behaviors: ['紧急停机', '创建维修工单'],
      steps: ['温度超限', '设备主管手机审批停机', '自动建 P1 工单', '夜班应急组处理'],
      branches: [{ condition: '设备主管 10 分钟未响应 → 升级给设备部长' }],
      expected_outcome: '15 分钟内完成停机与派工',
    },
    {
      id: 'bm-scn-part-shortage', name: 'part_shortage', display_name: '电极帽库存告急', goal: '避免焊装线等件停机', process_ref: '告警到工单闭环',
      actors: ['备件采购员'], objects: ['备件', '工单'], behaviors: ['备件补货'],
      steps: ['库存跌破安全线', '自动生成补货申请', '采购员审批', 'ERP 下单'],
      branches: [], expected_outcome: '补货申请当天提交',
    },
  ],
}

const QUALITY_CANVAS: BusinessCanvas = {
  objects: [
    { id: 'bm-q-obj-batch', name: 'production_batch', display_name: '产品批次', key_attribute: '批次号', attributes: [{ name: 'pass_rate', display_name: '合格率', type_hint: '派生数值' }], relations: [{ name: 'from_supplier', display_name: '来料供应商', target: '供应商' }] },
    { id: 'bm-q-obj-defect', name: 'defect', display_name: '缺陷', key_attribute: '缺陷编号', attributes: [{ name: 'severity', display_name: '严重度', type_hint: '枚举' }], relations: [] },
    { id: 'bm-q-obj-supplier', name: 'supplier', display_name: '供应商', key_attribute: '供应商编码', attributes: [{ name: 'rating', display_name: '评级', type_hint: '枚举' }], relations: [] },
  ],
  actors: [
    { id: 'bm-q-actor-qe', name: 'quality_engineer', display_name: '质量工程师', kind: 'role', responsibilities: ['复判冻结批次', '发起 8D'] },
    { id: 'bm-q-actor-qm', name: 'quality_manager', display_name: '质量经理', kind: 'person', responsibilities: ['审批批次冻结'] },
  ],
  behaviors: [
    { id: 'bm-q-beh-freeze', name: 'freeze_batch', display_name: '冻结批次', trigger: '合格率低于 95%', actor: '质量经理', object: '产品批次', outcome: '批次不可放行', constraints: [], needs_approval: true },
  ],
  events: [
    { id: 'bm-q-evt-defect', name: 'defect_found', display_name: '发现缺陷', source: '检验记录', payload: ['缺陷类型', '严重度'], consequences: ['重算批次合格率'] },
  ],
  rules: [
    { id: 'bm-q-rule-pass', name: 'pass_rate', display_name: '合格率口径', kind: 'derivation', applies_to: '产品批次', statement: '合格率 = 1 − 缺陷数量 / 抽检数量', error_message: '' },
  ],
  processes: [],
  scenarios: [],
}

const SCHEDULING_CANVAS: BusinessCanvas = {
  objects: [
    { id: 'bm-s-obj-order', name: 'production_order', display_name: '生产订单', key_attribute: '订单号', attributes: [{ name: 'due_date', display_name: '交付日期', type_hint: '日期' }], relations: [{ name: 'has_operation', display_name: '工艺工序', target: '工序' }] },
    { id: 'bm-s-obj-plan', name: 'schedule_plan', display_name: '排程计划', key_attribute: '计划编号', attributes: [], relations: [] },
  ],
  actors: [{ id: 'bm-s-actor-planner', name: 'planner', display_name: '计划员', kind: 'role', responsibilities: ['确认每日排程'] }],
  behaviors: [],
  events: [],
  rules: [],
  processes: [],
  scenarios: [],
}

/** 本体 ID → 最近一次业务澄清会话的画布；能源调度没有绑定会话。 */
export function buildBusinessModels(now: Date): Record<string, BusinessModelSnapshot> {
  return {
    'ont-equipment': { sessionId: 'bx-session-equipment-3', ontologyId: 'ont-equipment', version: 12, updatedAt: daysAgo(now, 3), canvas: structuredClone(EQUIPMENT_CANVAS) },
    'ont-quality': { sessionId: 'bx-session-quality-1', ontologyId: 'ont-quality', version: 5, updatedAt: daysAgo(now, 41), canvas: structuredClone(QUALITY_CANVAS) },
    'ont-scheduling': { sessionId: 'bx-session-scheduling-1', ontologyId: 'ont-scheduling', version: 2, updatedAt: daysAgo(now, 9), canvas: structuredClone(SCHEDULING_CANVAS) },
  }
}
