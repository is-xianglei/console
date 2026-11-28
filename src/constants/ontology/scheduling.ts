// 生产排程本体：只有草稿 v0、从未发布，用来展示「未发布」空态与 current_release_missing。

import { linkType, objectType, parameters, rules, versionNode } from './builders'
import { daysAgo } from './random'
import { gridLayout } from './snapshot'
import type { MockSnapshot, MockVersion } from './types'

export const SCHEDULING_ID = 'ont-scheduling'
export const SCHEDULING_VERSION_IDS = { v0: 'ver-scheduling-v0' } as const

const OT = {
  order: 'ot-scheduling-order',
  operation: 'ot-scheduling-operation',
  device: 'ot-scheduling-device',
  line: 'ot-scheduling-line',
  team: 'ot-scheduling-team',
  plan: 'ot-scheduling-plan',
} as const

function draftSnapshot(now: Date): MockSnapshot {
  const at = daysAgo(now, 10)
  const objectTypes = [
    objectType({
      id: OT.order, name: 'production_order', displayName: '生产订单', description: '待排产的整车生产订单',
      icon: 'i-lucide-file-text', color: '#2563eb', primaryKey: 'order_no', at,
      properties: [
        ['order_no', '订单号', 'string', { required: true }],
        ['product_name', '车型', 'string', { required: true }],
        ['quantity', '数量', 'number', { required: true }],
        ['due_date', '交付日期', 'date', { required: true }],
        ['planned_finish', '计划完工', 'datetime'],
        ['delay_days', '预计延期（天）', 'number', { computed: 'fn-scheduling-delay-days' }],
        ['status', '订单状态', 'string', { enum: ['待排产', '已排产', '生产中', '已完工'] }],
      ],
    }),
    objectType({
      id: OT.operation, name: 'operation', displayName: '工序', description: '订单的工艺路线工序',
      icon: 'i-lucide-list-ordered', color: '#0891b2', primaryKey: 'op_code', at,
      properties: [
        ['op_code', '工序编码', 'string', { required: true }],
        ['op_name', '工序名称', 'string', { required: true }],
        ['std_minutes', '标准工时（分钟）', 'number'],
      ],
    }),
    objectType({
      id: OT.device, name: 'equipment', displayName: '设备', description: '工序占用的设备资源',
      icon: 'i-lucide-cog', color: '#475569', primaryKey: 'device_code', at,
      properties: [
        ['device_code', '设备编码', 'string', { required: true }],
        ['device_name', '设备名称', 'string', { required: true }],
        ['status', '运行状态', 'string'],
      ],
    }),
    objectType({
      id: OT.line, name: 'production_line', displayName: '产线', description: '排产的产线资源',
      icon: 'i-lucide-factory', color: '#0d9488', primaryKey: 'line_code', at,
      properties: [
        ['line_code', '产线编码', 'string', { required: true }],
        ['line_name', '产线名称', 'string', { required: true }],
      ],
    }),
    objectType({
      id: OT.team, name: 'shift_team', displayName: '班组', description: '排班班组',
      icon: 'i-lucide-users', color: '#059669', primaryKey: 'team_code', at,
      properties: [
        ['team_code', '班组编码', 'string', { required: true }],
        ['team_name', '班组名称', 'string', { required: true }],
        ['shift', '班次', 'string'],
      ],
    }),
    objectType({
      id: OT.plan, name: 'schedule_plan', displayName: '排程计划', description: '按日生成的排程计划',
      icon: 'i-lucide-calendar-range', color: '#9333ea', primaryKey: 'plan_no', at,
      properties: [
        ['plan_no', '计划编号', 'string', { required: true }],
        ['plan_date', '计划日期', 'date', { required: true }],
        ['status', '计划状态', 'string', { enum: ['草拟', '已确认', '执行中'] }],
      ],
    }),
  ]
  const linkTypes = [
    linkType({ id: 'lt-scheduling-order-operation', name: 'order_has_operation', displayName: '工艺工序', source: OT.order, target: OT.operation, cardinality: 'one-to-many', sourceRole: '订单', targetRole: '工序', at }),
    linkType({ id: 'lt-scheduling-operation-device', name: 'operation_uses_device', displayName: '占用设备', source: OT.operation, target: OT.device, cardinality: 'many-to-one', sourceRole: '工序', targetRole: '设备', at }),
    linkType({ id: 'lt-scheduling-plan-order', name: 'plan_includes_order', displayName: '包含订单', source: OT.plan, target: OT.order, cardinality: 'one-to-many', sourceRole: '排程计划', targetRole: '订单', at }),
    linkType({ id: 'lt-scheduling-line-device', name: 'line_has_device', displayName: '包含设备', source: OT.line, target: OT.device, cardinality: 'one-to-many', sourceRole: '产线', targetRole: '设备', at }),
    linkType({ id: 'lt-scheduling-plan-team', name: 'plan_assigned_team', displayName: '执行班组', source: OT.plan, target: OT.team, cardinality: 'many-to-one', sourceRole: '排程计划', targetRole: '班组', at }),
  ]
  const functions = [{
    id: 'fn-scheduling-delay-days', name: 'order_delay_days', displayName: '预计延期天数', description: '计划完工晚于交付日期的天数，未延期为 0',
    functionType: 'object' as const, language: 'expression' as const, targetObjectTypeId: OT.order, parameters: [], returnType: 'number' as const,
    body: 'max(0, ceil(days_between(due_date, planned_finish)))', cacheStrategy: 'none' as const, enabled: true, createdAt: at, updatedAt: at,
  }]
  const actions = [{
    id: 'act-scheduling-reschedule', name: 'reschedule_plan', displayName: '重排计划', description: '按最新订单与设备状态重排当日计划',
    objectTypeId: OT.plan, requiresApproval: true, createdAt: at, updatedAt: at,
    parameters: parameters('act-scheduling-reschedule', [['strategy', '排程策略', 'string', true, ['交期优先', '换型最少', '负荷均衡']]]),
    rules: rules('act-scheduling-reschedule', [
      ['计划置为草拟', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '草拟' }],
      ['调用 APS 重排', { type: 'webhook', url: 'https://aps.plant.internal/api/reschedule', method: 'POST', bodyTemplate: '{"plan":"{{plan_no}}","strategy":"{{strategy}}"}' }],
    ]),
  }]
  return { objectTypes, linkTypes, actions, functions, sentinels: [], mappings: [], linkMappings: [] }
}

export function buildSchedulingVersions(now: Date): MockVersion[] {
  const snapshot = draftSnapshot(now)
  return [{
    node: versionNode({
      id: SCHEDULING_VERSION_IDS.v0, number: 'v0', label: '排程建模', description: '梳理订单、工序、设备、班组与排程计划',
      parent: null, base: null, kind: 'draft', status: 'editing', revision: 7, createdAt: daysAgo(now, 10), createdBy: 'chen.jie',
    }),
    snapshot,
    canvasLayout: gridLayout(snapshot),
    semantic: null,
    semanticStale: false,
    seedTrialAt: daysAgo(now, 1.5),
  }]
}
