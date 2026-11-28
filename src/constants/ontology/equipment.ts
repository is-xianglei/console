// 设备运维本体：最完整的样例。当前发布 v3，历史发布 v1、v2，草稿 v3.1（编辑中，门禁不通过）与 v3.2（试跑通过，可发布）。

import type { Sentinel } from '@/interfaces/ontology/model'
import { linkMapping, linkType, mapping, objectType, parameters, rules, sentinel, versionNode } from './builders'
import { daysAgo } from './random'
import { gridLayout, trimSnapshot } from './snapshot'
import type { MockSnapshot, MockVersion, MockWorldModelService } from './types'

export const EQUIPMENT_ID = 'ont-equipment'

export const EQUIPMENT_VERSION_IDS = {
  v1: 'ver-equipment-v1',
  v1_1: 'ver-equipment-v1-1',
  v2: 'ver-equipment-v2',
  v2_1: 'ver-equipment-v2-1',
  v3: 'ver-equipment-v3',
  v3_1: 'ver-equipment-v3-1',
  v3_2: 'ver-equipment-v3-2',
} as const

const OT = {
  device: 'ot-equipment-device',
  line: 'ot-equipment-line',
  workOrder: 'ot-equipment-work-order',
  sparePart: 'ot-equipment-spare-part',
  team: 'ot-equipment-team',
  sensor: 'ot-equipment-sensor',
  alarm: 'ot-equipment-alarm',
  maintenance: 'ot-equipment-maintenance',
  inspectionPlan: 'ot-equipment-inspection-plan',
} as const

const LT = {
  lineDevice: 'lt-equipment-line-device',
  deviceSensor: 'lt-equipment-device-sensor',
  sensorAlarm: 'lt-equipment-sensor-alarm',
  alarmWorkOrder: 'lt-equipment-alarm-work-order',
  workOrderDevice: 'lt-equipment-work-order-device',
  workOrderTeam: 'lt-equipment-work-order-team',
  workOrderPart: 'lt-equipment-work-order-part',
  workOrderMaintenance: 'lt-equipment-work-order-maintenance',
  planDevice: 'lt-equipment-plan-device',
} as const

const ACT = {
  createWorkOrder: 'act-equipment-create-work-order',
  dispatch: 'act-equipment-dispatch-work-order',
  stopDevice: 'act-equipment-stop-device',
  replenish: 'act-equipment-replenish-part',
  closeAlarm: 'act-equipment-close-alarm',
  escalate: 'act-equipment-escalate-alarm',
} as const

const FN = {
  health: 'fn-equipment-health-score',
  availability: 'fn-equipment-line-availability',
  stopValidation: 'fn-equipment-stop-validation',
} as const

const SEN = {
  overheat: 'sen-equipment-overheat',
  alarmUnhandled: 'sen-equipment-alarm-unhandled',
  partShortage: 'sen-equipment-part-shortage',
  healthDrop: 'sen-equipment-health-drop',
} as const

/** 当前发布 v3 的完整结构。 */
function releaseSnapshot(now: Date): MockSnapshot {
  const at1 = daysAgo(now, 160)
  const at2 = daysAgo(now, 95)
  const at3 = daysAgo(now, 25)

  const objectTypes = [
    objectType({
      id: OT.device, name: 'equipment', displayName: '设备', description: '产线上的生产设备，运维、告警与工单的核心对象',
      icon: 'i-lucide-cog', color: '#2563eb', primaryKey: 'device_code', at: at1,
      properties: [
        ['device_code', '设备编码', 'string', { required: true }],
        ['device_name', '设备名称', 'string', { required: true }],
        ['model', '型号', 'string'],
        ['status', '运行状态', 'string', { required: true, enum: ['运行', '待机', '维修', '停机'] }],
        ['install_date', '投产日期', 'date'],
        ['run_hours', '累计运行小时', 'number'],
        ['criticality', '关键等级', 'string', { enum: ['A', 'B', 'C'] }],
        ['last_maintained_at', '最近保养时间', 'datetime', { description: '来源系统尚未提供该字段' }],
        ['health_score', '健康分', 'number', { computed: FN.health }],
      ],
    }),
    objectType({
      id: OT.line, name: 'production_line', displayName: '产线', description: '冲压、焊装、涂装、总装四条整车产线',
      icon: 'i-lucide-factory', color: '#0891b2', primaryKey: 'line_code', at: at1,
      properties: [
        ['line_code', '产线编码', 'string', { required: true }],
        ['line_name', '产线名称', 'string', { required: true }],
        ['workshop', '所属车间', 'string'],
        ['capacity_per_hour', '小时产能', 'number'],
        ['status', '产线状态', 'string', { enum: ['运行', '降速', '停线'] }],
      ],
    }),
    objectType({
      id: OT.workOrder, name: 'work_order', displayName: '工单', description: '故障维修、预防保养与点检工单',
      icon: 'i-lucide-clipboard-list', color: '#d97706', primaryKey: 'order_no', at: at1,
      properties: [
        ['order_no', '工单号', 'string', { required: true }],
        ['title', '工单标题', 'string', { required: true }],
        ['order_type', '工单类型', 'string', { enum: ['故障维修', '预防保养', '点检'] }],
        ['priority', '优先级', 'string', { enum: ['P1', 'P2', 'P3'] }],
        ['status', '工单状态', 'string', { required: true, enum: ['待派工', '处理中', '已完成', '已关闭'] }],
        ['created_at', '创建时间', 'datetime'],
        ['due_at', '要求完成时间', 'datetime'],
        ['dispatched_at', '派工时间', 'datetime'],
      ],
    }),
    objectType({
      id: OT.sparePart, name: 'spare_part', displayName: '备件', description: '维修与保养消耗的备品备件',
      icon: 'i-lucide-package', color: '#7c3aed', primaryKey: 'part_no', at: at1,
      properties: [
        ['part_no', '备件编号', 'string', { required: true }],
        ['part_name', '备件名称', 'string', { required: true }],
        ['spec', '规格', 'string'],
        ['stock_qty', '库存数量', 'number', { required: true }],
        ['safety_stock', '安全库存', 'number', { required: true }],
        ['unit_price', '单价', 'number', { description: '库存数据集尚未提供单价列' }],
      ],
    }),
    objectType({
      id: OT.team, name: 'maintenance_team', displayName: '班组', description: '设备维修与保障班组',
      icon: 'i-lucide-users', color: '#059669', primaryKey: 'team_code', at: at1,
      properties: [
        ['team_code', '班组编码', 'string', { required: true }],
        ['team_name', '班组名称', 'string', { required: true }],
        ['shift', '班次', 'string', { enum: ['早班', '中班', '夜班'] }],
        ['leader', '班组长', 'string'],
        ['headcount', '人数', 'number'],
      ],
    }),
    objectType({
      id: OT.sensor, name: 'sensor', displayName: '传感器', description: '设备上的温度、振动、电流测点',
      icon: 'i-lucide-radio', color: '#0ea5e9', primaryKey: 'sensor_code', at: at2,
      properties: [
        ['sensor_code', '传感器编码', 'string', { required: true }],
        ['sensor_type', '测点类型', 'string', { required: true, enum: ['温度', '振动', '电流'] }],
        ['unit', '单位', 'string'],
        ['latest_value', '最新读数', 'number'],
        ['upper_limit', '上限', 'number'],
        ['lower_limit', '下限', 'number'],
        ['sampled_at', '采样时间', 'datetime'],
      ],
    }),
    objectType({
      id: OT.alarm, name: 'alarm', displayName: '告警', description: '由传感器超限产生的设备告警',
      icon: 'i-lucide-siren', color: '#dc2626', primaryKey: 'alarm_id', at: at2,
      properties: [
        ['alarm_id', '告警编号', 'string', { required: true }],
        ['level', '告警级别', 'string', { required: true, enum: ['提示', '一般', '严重'] }],
        ['alarm_type', '告警类型', 'string'],
        ['message', '告警内容', 'string'],
        ['status', '处理状态', 'string', { required: true, enum: ['未处理', '已确认', '已关闭'] }],
        ['occurred_at', '发生时间', 'datetime'],
      ],
    }),
    objectType({
      id: OT.maintenance, name: 'maintenance_record', displayName: '维修记录', description: '工单完工后沉淀的维修过程记录',
      icon: 'i-lucide-wrench', color: '#64748b', primaryKey: 'record_no', at: at3,
      properties: [
        ['record_no', '记录编号', 'string', { required: true }],
        ['fault_desc', '故障描述', 'string'],
        ['action_taken', '处理措施', 'string'],
        ['downtime_minutes', '停机时长（分钟）', 'number'],
        ['cost', '维修费用', 'number'],
        ['finished_at', '完成时间', 'datetime'],
        ['technician', '维修人', 'string'],
      ],
    }),
  ]

  const linkTypes = [
    linkType({ id: LT.lineDevice, name: 'line_has_device', displayName: '包含设备', source: OT.line, target: OT.device, cardinality: 'one-to-many', sourceRole: '所属产线', targetRole: '设备', at: at1 }),
    linkType({ id: LT.deviceSensor, name: 'device_has_sensor', displayName: '装有传感器', source: OT.device, target: OT.sensor, cardinality: 'one-to-many', sourceRole: '设备', targetRole: '测点', at: at2 }),
    linkType({ id: LT.sensorAlarm, name: 'sensor_raises_alarm', displayName: '触发告警', source: OT.sensor, target: OT.alarm, cardinality: 'one-to-many', sourceRole: '测点', targetRole: '告警', at: at2 }),
    linkType({ id: LT.alarmWorkOrder, name: 'alarm_creates_order', displayName: '生成工单', source: OT.alarm, target: OT.workOrder, cardinality: 'one-to-one', sourceRole: '来源告警', targetRole: '维修工单', at: at2 }),
    linkType({ id: LT.workOrderDevice, name: 'order_targets_device', displayName: '维修对象', source: OT.workOrder, target: OT.device, cardinality: 'many-to-one', sourceRole: '工单', targetRole: '设备', at: at1 }),
    linkType({
      id: LT.workOrderTeam, name: 'order_assigned_team', displayName: '指派班组', source: OT.workOrder, target: OT.team, cardinality: 'many-to-one', sourceRole: '工单', targetRole: '执行班组', at: at1,
      properties: [['assigned_at', '派工时间', 'datetime']],
    }),
    linkType({
      id: LT.workOrderPart, name: 'order_uses_part', displayName: '领用备件', source: OT.workOrder, target: OT.sparePart, cardinality: 'many-to-many', sourceRole: '工单', targetRole: '备件', at: at1,
      properties: [['quantity', '领用数量', 'number', { required: true }]],
    }),
    linkType({ id: LT.workOrderMaintenance, name: 'order_produces_record', displayName: '产出维修记录', source: OT.workOrder, target: OT.maintenance, cardinality: 'one-to-one', sourceRole: '工单', targetRole: '维修记录', at: at3 }),
  ]

  const functions = [
    {
      id: FN.health, name: 'device_health_score', displayName: '设备健康分', description: '按累计运行小时与当前状态折算 0~100 的健康分',
      functionType: 'object' as const, language: 'expression' as const, targetObjectTypeId: OT.device, parameters: [], returnType: 'number' as const,
      body: "clamp(round(100 - run_hours / 800 - (status == '维修' ? 18 : status == '停机' ? 25 : 0)), 0, 100)",
      cacheStrategy: 'materialized' as const, enabled: true, createdAt: at1, updatedAt: at2,
    },
    {
      id: FN.availability, name: 'line_availability', displayName: '设备可用率', description: '对象集合中处于「运行」状态的设备占比',
      functionType: 'object_set' as const, language: 'expression' as const, targetObjectTypeId: OT.device, parameters: [], returnType: 'number' as const,
      body: "round(count(objects, o => o.status == '运行') / count(objects), 3)",
      cacheStrategy: 'ttl' as const, cacheTTL: 300, enabled: true, createdAt: at2, updatedAt: at2,
    },
    {
      id: FN.stopValidation, name: 'emergency_stop_check', displayName: '停机前置校验', description: '停机原因必填；A 类关键设备需产线确认',
      functionType: 'action_validation' as const, language: 'typescript' as const, targetActionId: ACT.stopDevice,
      parameters: [
        { id: 'fparam-stop-reason', name: 'reason', displayName: '停机原因', type: 'string' as const, required: true },
        { id: 'fparam-stop-confirmed', name: 'confirmed', displayName: '已与产线确认', type: 'boolean' as const, required: false },
      ],
      returnType: 'validation_result' as const,
      body: [
        'export default function validate(object, params) {',
        '  const errors: string[] = []',
        "  if ((params.reason ?? '').trim().length < 4) errors.push('停机原因至少 4 个字')",
        "  if (object.criticality === 'A' && params.confirmed !== true) errors.push('A 类关键设备停机需勾选「已与产线确认」')",
        "  if (object.status === '停机') errors.push('设备已处于停机状态')",
        '  return { valid: errors.length === 0, errors }',
        '}',
      ].join('\n'),
      enabled: true, createdAt: at1, updatedAt: at1,
    },
  ]

  const actions = [
    {
      id: ACT.createWorkOrder, name: 'create_work_order', displayName: '创建维修工单', description: '由告警生成维修工单并关联来源告警',
      objectTypeId: OT.alarm, requiresApproval: false, createdAt: at2, updatedAt: at2,
      parameters: parameters(ACT.createWorkOrder, [
        ['order_type', '工单类型', 'string', true, ['故障维修', '预防保养', '点检']],
        ['priority', '优先级', 'string', true, ['P1', 'P2', 'P3']],
        ['title', '工单标题', 'string', false],
      ]),
      rules: rules(ACT.createWorkOrder, [
        ['创建工单', {
          type: 'create_object', targetObjectTypeId: OT.workOrder,
          propertyMappings: [
            { targetProperty: 'title', sourceType: 'parameter', sourceValue: 'title' },
            { targetProperty: 'order_type', sourceType: 'parameter', sourceValue: 'order_type' },
            { targetProperty: 'priority', sourceType: 'parameter', sourceValue: 'priority' },
            { targetProperty: 'status', sourceType: 'constant', sourceValue: '待派工' },
          ],
        }],
        ['关联来源告警', { type: 'create_link', linkTypeId: LT.alarmWorkOrder, targetSource: 'created_object', targetValue: '' }],
        ['告警置为已确认', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '已确认' }],
        ['通知值班班组', { type: 'notification', channel: 'in_app', recipientSource: 'constant', recipient: '设备维修值班群', messageTemplate: '新工单：{{title}}（{{priority}}）' }],
      ]),
    },
    {
      id: ACT.dispatch, name: 'dispatch_work_order', displayName: '派工', description: '把工单指派给维修班组',
      objectTypeId: OT.workOrder, requiresApproval: false, createdAt: at1, updatedAt: at1,
      parameters: parameters(ACT.dispatch, [['team_code', '执行班组', 'string', true, ['TM-01', 'TM-02', 'TM-03', 'TM-04', 'TM-05', 'TM-06']]]),
      rules: rules(ACT.dispatch, [
        ['关联执行班组', { type: 'create_link', linkTypeId: LT.workOrderTeam, targetSource: 'parameter', targetValue: 'team_code' }],
        ['工单置为处理中', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '处理中' }],
        ['记录派工时间', { type: 'update_property', targetProperty: 'dispatched_at', valueSource: 'expression', value: 'now()' }],
      ]),
    },
    {
      id: ACT.stopDevice, name: 'emergency_stop', displayName: '紧急停机', description: '下发 MES 停机指令并通知设备主管',
      objectTypeId: OT.device, requiresApproval: true, validationFunctionId: FN.stopValidation, createdAt: at1, updatedAt: at2,
      parameters: parameters(ACT.stopDevice, [['reason', '停机原因', 'string', true], ['confirmed', '已与产线确认', 'boolean', false]]),
      rules: rules(ACT.stopDevice, [
        ['停机前置校验', { type: 'validation', condition: 'validate(object, params).valid', errorMessage: '停机前置校验未通过', functionId: FN.stopValidation }],
        ['设备置为停机', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '停机' }],
        ['下发 MES 停机指令', { type: 'webhook', url: 'https://mes.plant.internal/api/equipment/stop', method: 'POST', bodyTemplate: '{"equipmentId":"{{device_code}}","reason":"{{reason}}"}' }],
        ['通知设备主管', { type: 'notification', channel: 'sms', recipientSource: 'constant', recipient: '设备主管', messageTemplate: '{{device_name}} 已紧急停机：{{reason}}' }],
      ]),
    },
    {
      id: ACT.replenish, name: 'replenish_spare_part', displayName: '备件补货申请', description: '向 ERP 提交备件采购申请',
      objectTypeId: OT.sparePart, requiresApproval: true, createdAt: at1, updatedAt: at1,
      parameters: parameters(ACT.replenish, [['quantity', '申请数量', 'number', true], ['urgency', '紧急程度', 'string', false, ['普通', '加急']]]),
      rules: rules(ACT.replenish, [
        ['提交 ERP 采购申请', { type: 'webhook', url: 'https://erp.plant.internal/api/purchase-requisitions', method: 'POST', bodyTemplate: '{"material":"{{part_no}}","qty":{{quantity}}}' }],
        ['通知采购员', { type: 'notification', channel: 'in_app', recipientSource: 'constant', recipient: '备件采购员', messageTemplate: '{{part_name}} 低于安全库存，申请补货 {{quantity}}' }],
      ]),
    },
    {
      id: ACT.closeAlarm, name: 'close_alarm', displayName: '关闭告警', description: '确认处理完毕后关闭告警',
      objectTypeId: OT.alarm, requiresApproval: false, createdAt: at3, updatedAt: at3,
      parameters: parameters(ACT.closeAlarm, [['resolution', '处理结论', 'string', true]]),
      rules: rules(ACT.closeAlarm, [
        ['告警置为已关闭', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '已关闭' }],
      ]),
    },
  ]

  const sentinels: Sentinel[] = [
    sentinel(EQUIPMENT_ID, {
      id: SEN.overheat, name: 'device_overheat', displayName: '设备过温', description: '温度测点读数超过上限时申请紧急停机',
      bindings: [{ alias: 's', objectTypeId: OT.sensor, filter: "s.sensor_type == '温度'" }, { alias: 'd', objectTypeId: OT.device }],
      links: [{ from: 'd', linkTypeId: LT.deviceSensor, to: 's' }],
      condition: 's.latest_value > s.upper_limit',
      conditionRows: [{ leftAlias: 's', leftProp: 'latest_value', op: '>', rightKind: 'property', rightAlias: 's', rightProp: 'upper_limit' }],
      conditionLogic: 'and', primaryAlias: 'd',
      actionIds: [ACT.stopDevice],
      actionParameters: { [ACT.stopDevice]: { reason: '{{s.sensor_code}} 温度 {{s.latest_value}}℃ 超过上限 {{s.upper_limit}}℃' } },
      createdAt: at2, updatedAt: at2,
    }),
    sentinel(EQUIPMENT_ID, {
      id: SEN.alarmUnhandled, name: 'critical_alarm_unassigned', displayName: '严重告警未派单', description: '严重告警 30 分钟内未处理时自动生成 P1 工单',
      bindings: [{ alias: 'a', objectTypeId: OT.alarm, filter: "a.level == '严重'" }],
      links: [],
      condition: "a.status == '未处理' && minutes_since(a.occurred_at) > 30",
      conditionRows: [{ leftAlias: 'a', leftProp: 'status', op: '==', rightKind: 'value', rightValue: '未处理' }],
      conditionLogic: 'and', primaryAlias: 'a',
      actionIds: [ACT.createWorkOrder],
      actionParameters: { [ACT.createWorkOrder]: { order_type: '故障维修', priority: 'P1', title: '{{a.alarm_type}}：{{a.message}}' } },
      onSchedule: true, scanIntervalSeconds: 300,
      createdAt: at2, updatedAt: at2,
    }),
    sentinel(EQUIPMENT_ID, {
      id: SEN.partShortage, name: 'spare_part_shortage', displayName: '备件低于安全库存', description: '库存低于安全库存时申请补货',
      bindings: [{ alias: 'p', objectTypeId: OT.sparePart }],
      links: [],
      condition: 'p.stock_qty < p.safety_stock',
      conditionRows: [{ leftAlias: 'p', leftProp: 'stock_qty', op: '<', rightKind: 'property', rightAlias: 'p', rightProp: 'safety_stock' }],
      conditionLogic: 'and', primaryAlias: 'p',
      actionIds: [ACT.replenish],
      actionParameters: { [ACT.replenish]: { quantity: '{{p.safety_stock * 2 - p.stock_qty}}', urgency: '普通' } },
      createdAt: at1, updatedAt: at1,
    }),
    sentinel(EQUIPMENT_ID, {
      id: SEN.healthDrop, name: 'health_score_drop', displayName: '健康分低于 60', description: '设备健康分跌破 60 且有待派工工单时自动派给夜班应急组（影子运行观察中）',
      bindings: [{ alias: 'd', objectTypeId: OT.device }, { alias: 'w', objectTypeId: OT.workOrder, filter: "w.status == '待派工'" }],
      links: [{ from: 'w', linkTypeId: LT.workOrderDevice, to: 'd' }],
      condition: 'd.health_score < 60',
      conditionRows: [{ leftAlias: 'd', leftProp: 'health_score', op: '<', rightKind: 'value', rightValue: 60 }],
      conditionLogic: 'and', primaryAlias: 'w',
      actionIds: [ACT.dispatch],
      actionParameters: { [ACT.dispatch]: { team_code: 'TM-06' } },
      muted: true,
      createdAt: at3, updatedAt: at3,
    }),
  ]

  const mappings = [
    mapping({
      id: 'map-equipment-device', datasetId: 'ds-curated-device-ledger', entityClass: 'equipment', target: OT.device, primaryKey: 'device_code',
      fields: { device_code: 'device_code', device_name: 'device_name', model: 'model_no', status: 'run_status', install_date: 'install_date', run_hours: 'run_hours', criticality: 'criticality_level' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-device-ledger-v5',
    }),
    mapping({
      id: 'map-equipment-line', datasetId: 'ds-curated-line-master', entityClass: 'production_line', target: OT.line, primaryKey: 'line_code',
      fields: { line_code: 'line_code', line_name: 'line_name', workshop: 'workshop', capacity_per_hour: 'capacity_per_hour', status: 'line_status' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-line-master-v3',
    }),
    mapping({
      id: 'map-equipment-work-order', datasetId: 'ds-curated-work-orders', entityClass: 'work_order', target: OT.workOrder, primaryKey: 'order_no',
      fields: { order_no: 'order_no', title: 'title', order_type: 'order_type', priority: 'priority', status: 'order_status', created_at: 'created_time', due_at: 'due_time', dispatched_at: 'dispatched_at' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-work-orders-v7',
    }),
    mapping({
      id: 'map-equipment-spare-part', datasetId: 'ds-curated-spare-parts', entityClass: 'spare_part', target: OT.sparePart, primaryKey: 'part_no',
      fields: { part_no: 'part_no', part_name: 'part_name', spec: 'spec', stock_qty: 'stock_qty', safety_stock: 'safety_stock' },
      appliedVersionId: 'ds-curated-spare-parts-v3',
    }),
    mapping({
      id: 'map-equipment-team', datasetId: 'ds-manual-team-roster', entityClass: 'maintenance_team', target: OT.team, primaryKey: 'team_code',
      fields: { team_code: 'team_code', team_name: 'team_name', shift: 'shift', leader: 'leader', headcount: 'headcount' },
      autoApplyOnVersion: true, appliedVersionId: 'ds-manual-team-roster-v2',
    }),
    mapping({
      id: 'map-equipment-sensor', datasetId: 'ds-curated-sensor-readings', entityClass: 'sensor', target: OT.sensor, primaryKey: 'sensor_code',
      fields: { sensor_code: 'sensor_code', sensor_type: 'sensor_type', unit: 'unit', latest_value: 'reading_value', upper_limit: 'upper_limit', lower_limit: 'lower_limit', sampled_at: 'sampled_at' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-sensor-readings-v6',
    }),
    mapping({
      id: 'map-equipment-alarm', datasetId: 'ds-curated-alarm-events', entityClass: 'alarm', target: OT.alarm, primaryKey: 'alarm_id',
      fields: { alarm_id: 'alarm_id', level: 'alarm_level', alarm_type: 'alarm_type', message: 'alarm_message', status: 'handle_status', occurred_at: 'occurred_at' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-alarm-events-v3',
    }),
    mapping({
      id: 'map-equipment-maintenance', datasetId: 'ds-curated-maintenance-records', entityClass: 'maintenance_record', target: OT.maintenance, primaryKey: 'record_no',
      fields: { record_no: 'record_no', fault_desc: 'fault_desc', action_taken: 'action_taken', downtime_minutes: 'downtime_minutes', cost: 'cost', finished_at: 'finished_at', technician: 'technician' },
      autoApplyOnReview: true, appliedVersionId: 'ds-curated-maintenance-records-v3',
    }),
  ]

  // 「产出维修记录」关系尚未配置映射。
  const linkMappings = [
    linkMapping({ id: 'lm-equipment-line-device', linkTypeId: LT.lineDevice, relationType: 'line_has_device', src: 'ds-curated-line-master', tgt: 'ds-curated-device-ledger', srcKey: 'line_code', tgtKey: 'line_code', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-equipment-device-sensor', linkTypeId: LT.deviceSensor, relationType: 'device_has_sensor', src: 'ds-curated-device-ledger', tgt: 'ds-curated-sensor-readings', srcKey: 'device_code', tgtKey: 'device_code', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-equipment-sensor-alarm', linkTypeId: LT.sensorAlarm, relationType: 'sensor_raises_alarm', src: 'ds-curated-sensor-readings', tgt: 'ds-curated-alarm-events', srcKey: 'sensor_code', tgtKey: 'sensor_code', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-equipment-alarm-work-order', linkTypeId: LT.alarmWorkOrder, relationType: 'alarm_creates_order', src: 'ds-curated-alarm-events', tgt: 'ds-curated-work-orders', srcKey: 'alarm_id', tgtKey: 'source_alarm_id' }),
    linkMapping({ id: 'lm-equipment-work-order-device', linkTypeId: LT.workOrderDevice, relationType: 'order_targets_device', src: 'ds-curated-work-orders', tgt: 'ds-curated-device-ledger', srcKey: 'device_code', tgtKey: 'device_code', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-equipment-work-order-team', linkTypeId: LT.workOrderTeam, relationType: 'order_assigned_team', src: 'ds-curated-work-orders', tgt: 'ds-manual-team-roster', srcKey: 'team_code', tgtKey: 'team_code', fields: { assigned_at: 'dispatched_at' } }),
    linkMapping({ id: 'lm-equipment-work-order-part', linkTypeId: LT.workOrderPart, relationType: 'order_uses_part', src: 'ds-curated-work-orders', tgt: 'ds-curated-spare-parts', edge: 'ds-manual-workorder-parts', srcKey: 'order_no', tgtKey: 'part_no', fields: { quantity: 'qty' }, autoApplyOnVersion: true }),
  ]

  return { objectTypes, linkTypes, actions, functions, sentinels, mappings, linkMappings }
}

function v2Snapshot(v3: MockSnapshot): MockSnapshot {
  return trimSnapshot(v3, {
    objectTypes: [OT.device, OT.line, OT.workOrder, OT.sparePart, OT.team, OT.sensor, OT.alarm],
    excludeActions: [ACT.closeAlarm],
    excludeSentinels: [SEN.healthDrop],
  })
}

function v1Snapshot(v3: MockSnapshot): MockSnapshot {
  return trimSnapshot(v3, {
    objectTypes: [OT.device, OT.line, OT.workOrder, OT.sparePart, OT.team],
    excludeFunctions: [FN.availability],
    excludeSentinels: [SEN.healthDrop],
  })
}

/** v3.1：新增点检计划与设备固定资产编号，但都没配映射 —— 试跑门禁不通过。 */
function v31Snapshot(v3: MockSnapshot, now: Date): MockSnapshot {
  const at = daysAgo(now, 5)
  const snapshot = structuredClone(v3)
  const device = snapshot.objectTypes.find((item) => item.id === OT.device)!
  device.properties.splice(2, 0, {
    id: 'prop-equipment-device-asset_no', name: 'asset_no', displayName: '固定资产编号', type: 'string', required: true, source: 'stored',
  })
  device.updatedAt = at
  snapshot.objectTypes.push(objectType({
    id: OT.inspectionPlan, name: 'inspection_plan', displayName: '点检计划', description: '按周期对设备执行的点检计划',
    icon: 'i-lucide-calendar-check', color: '#9333ea', primaryKey: 'plan_no', at,
    properties: [
      ['plan_no', '计划编号', 'string', { required: true }],
      ['plan_name', '计划名称', 'string', { required: true }],
      ['cycle_days', '点检周期（天）', 'number'],
      ['next_due_at', '下次点检时间', 'datetime'],
    ],
  }))
  snapshot.linkTypes.push(linkType({
    id: LT.planDevice, name: 'plan_covers_device', displayName: '点检设备', source: OT.inspectionPlan, target: OT.device,
    cardinality: 'many-to-one', sourceRole: '点检计划', targetRole: '设备', at,
  }))
  return snapshot
}

/** v3.2：新增告警升级动作；备件增加采购周期；过温哨兵要求采样新鲜。试跑已通过。 */
function v32Snapshot(v3: MockSnapshot, now: Date): MockSnapshot {
  const at = daysAgo(now, 2.5)
  const snapshot = structuredClone(v3)
  const part = snapshot.objectTypes.find((item) => item.id === OT.sparePart)!
  part.properties.push({ id: 'prop-equipment-spare-part-lead_time_days', name: 'lead_time_days', displayName: '采购周期（天）', type: 'number', required: false, source: 'stored' })
  part.updatedAt = at
  const partMapping = snapshot.mappings.find((item) => item.id === 'map-equipment-spare-part')!
  partMapping.fieldMapping.lead_time_days = 'lead_time_days'
  const overheat = snapshot.sentinels.find((item) => item.id === SEN.overheat)!
  overheat.condition = 's.latest_value > s.upper_limit && minutes_since(s.sampled_at) < 10'
  overheat.description = '温度测点读数超过上限且采样不超过 10 分钟时申请紧急停机'
  overheat.updatedAt = at
  snapshot.actions.push({
    id: ACT.escalate, name: 'escalate_alarm', displayName: '告警升级', description: '把告警升级为严重并通知上级',
    objectTypeId: OT.alarm, requiresApproval: false, createdAt: at, updatedAt: at,
    parameters: parameters(ACT.escalate, [['escalate_to', '升级对象', 'string', true, ['车间主任', '设备部长']]]),
    rules: rules(ACT.escalate, [
      ['级别置为严重', { type: 'update_property', targetProperty: 'level', valueSource: 'constant', value: '严重' }],
      ['通知升级对象', { type: 'notification', channel: 'sms', recipientSource: 'parameter', recipient: 'escalate_to', messageTemplate: '告警 {{alarm_id}} 已升级：{{message}}' }],
    ]),
  })
  return snapshot
}

export function buildEquipmentVersions(now: Date): MockVersion[] {
  const v3 = releaseSnapshot(now)
  const v2 = v2Snapshot(v3)
  const v1 = v1Snapshot(v3)
  const v31 = v31Snapshot(v3, now)
  const v32 = v32Snapshot(v3, now)
  const ids = EQUIPMENT_VERSION_IDS
  const make = (node: MockVersion['node'], snapshot: MockSnapshot, extra: Partial<MockVersion> = {}): MockVersion => ({
    node, snapshot, canvasLayout: gridLayout(snapshot), semantic: null, semanticStale: false, ...extra,
  })
  return [
    make(versionNode({
      id: ids.v1, number: 'v1', label: '首版发布', description: '设备、产线、工单、备件、班组五类核心对象上线',
      parent: null, base: ids.v1, kind: 'release', status: 'superseded', revision: 0, createdAt: daysAgo(now, 152), publishedAt: daysAgo(now, 150),
    }), v1),
    make(versionNode({
      id: ids.v1_1, number: 'v1.1', label: '接入传感器与告警', description: '新增传感器、告警对象，以及过温、严重告警未派单两个哨兵',
      parent: ids.v1, base: ids.v1, kind: 'draft', status: 'superseded', revision: 6, createdAt: daysAgo(now, 110),
    }), structuredClone(v2), { seedTrialAt: daysAgo(now, 92) }),
    make(versionNode({
      id: ids.v2, number: 'v2', label: '告警闭环', description: '新增传感器、告警对象，以及过温、严重告警未派单两个哨兵',
      parent: ids.v1, base: ids.v2, promotedFrom: ids.v1_1, kind: 'release', status: 'superseded', revision: 0, createdAt: daysAgo(now, 90), publishedAt: daysAgo(now, 90),
    }), v2),
    make(versionNode({
      id: ids.v2_1, number: 'v2.1', label: '维修记录与健康分监控', description: '新增维修记录、关闭告警动作与健康分哨兵（影子运行）',
      parent: ids.v2, base: ids.v2, kind: 'draft', status: 'superseded', revision: 9, createdAt: daysAgo(now, 40),
    }), structuredClone(v3), { seedTrialAt: daysAgo(now, 23) }),
    make(versionNode({
      id: ids.v3, number: 'v3', label: '维修闭环', description: '新增维修记录、关闭告警动作与健康分哨兵（影子运行）',
      parent: ids.v2, base: ids.v3, promotedFrom: ids.v2_1, kind: 'release', status: 'released', revision: 0, createdAt: daysAgo(now, 21), publishedAt: daysAgo(now, 21),
    }), v3),
    make(versionNode({
      id: ids.v3_1, number: 'v3.1', label: '点检计划', description: '引入点检计划对象并补充设备固定资产编号',
      parent: ids.v3, base: ids.v3, kind: 'draft', status: 'editing', revision: 4, createdAt: daysAgo(now, 6), createdBy: 'zhang.wei',
    }), v31, { semanticStale: true, seedTrialAt: daysAgo(now, 2) }),
    make(versionNode({
      id: ids.v3_2, number: 'v3.2', label: '告警升级与备件采购周期', description: '新增告警升级动作，备件增加采购周期，过温哨兵要求采样新鲜',
      parent: ids.v3, base: ids.v3, kind: 'draft', status: 'trial_ready', revision: 3, createdAt: daysAgo(now, 3), createdBy: 'li.na',
    }), v32, { seedTrialAt: daysAgo(now, 1) }),
  ]
}

export function buildEquipmentWorldModelServices(): MockWorldModelService[] {
  return [
    { serviceId: 'wm-equipment-failure', name: '设备故障推演', status: 'published', objectTypeIds: [OT.device, OT.sensor, OT.alarm] },
  ]
}
