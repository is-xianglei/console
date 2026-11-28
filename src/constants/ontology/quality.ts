// 质量追溯本体：当前发布 v2，历史发布 v1，草稿 v2.1 已试跑但存在运行态冲突与破坏性删除，发布被阻断。

import type { RuntimeStateConflict, Sentinel } from '@/interfaces/ontology/model'
import { linkMapping, linkType, mapping, objectType, parameters, rules, sentinel, versionNode } from './builders'
import { daysAgo } from './random'
import { gridLayout, trimSnapshot } from './snapshot'
import type { MockSnapshot, MockVersion, MockWorldModelService } from './types'

export const QUALITY_ID = 'ont-quality'

export const QUALITY_VERSION_IDS = {
  v1: 'ver-quality-v1',
  v2: 'ver-quality-v2',
  v2_1: 'ver-quality-v2-1',
} as const

const OT = {
  batch: 'ot-quality-batch',
  inspection: 'ot-quality-inspection',
  defect: 'ot-quality-defect',
  supplier: 'ot-quality-supplier',
  device: 'ot-quality-device',
  line: 'ot-quality-line',
  team: 'ot-quality-team',
} as const

const LT = {
  batchInspection: 'lt-quality-batch-inspection',
  inspectionDefect: 'lt-quality-inspection-defect',
  batchSupplier: 'lt-quality-batch-supplier',
  batchLine: 'lt-quality-batch-line',
  inspectionDevice: 'lt-quality-inspection-device',
  inspectionTeam: 'lt-quality-inspection-team',
} as const

const ACT = { freeze: 'act-quality-freeze-batch', open8d: 'act-quality-open-8d' } as const
const FN = { passRate: 'fn-quality-pass-rate' } as const

function releaseSnapshot(now: Date): MockSnapshot {
  const at1 = daysAgo(now, 125)
  const at2 = daysAgo(now, 45)
  const objectTypes = [
    objectType({
      id: OT.batch, name: 'production_batch', displayName: '产品批次', description: '冲焊涂总各工序产出的产品批次',
      icon: 'i-lucide-boxes', color: '#2563eb', primaryKey: 'batch_no', at: at1,
      properties: [
        ['batch_no', '批次号', 'string', { required: true }],
        ['product_name', '产品名称', 'string', { required: true }],
        ['quantity', '批量', 'number'],
        ['inspected_qty', '抽检数量', 'number'],
        ['defect_qty', '缺陷数量', 'number'],
        ['status', '批次状态', 'string', { required: true, enum: ['在制', '待检', '放行', '冻结'] }],
        ['produced_at', '生产时间', 'datetime'],
        ['pass_rate', '合格率（%）', 'number', { computed: FN.passRate }],
      ],
    }),
    objectType({
      id: OT.inspection, name: 'inspection', displayName: '检验记录', description: '来料、过程与成品检验',
      icon: 'i-lucide-microscope', color: '#0891b2', primaryKey: 'inspection_no', at: at1,
      properties: [
        ['inspection_no', '检验单号', 'string', { required: true }],
        ['inspect_type', '检验类型', 'string', { enum: ['来料检验', '过程检验', '成品检验'] }],
        ['result', '检验结论', 'string', { required: true, enum: ['合格', '不合格'] }],
        ['sample_size', '样本量', 'number'],
        ['defect_count', '缺陷数', 'number'],
        ['inspected_at', '检验时间', 'datetime'],
      ],
    }),
    objectType({
      id: OT.defect, name: 'defect', displayName: '缺陷', description: '检验发现的质量缺陷',
      icon: 'i-lucide-bug', color: '#dc2626', primaryKey: 'defect_no', at: at1,
      properties: [
        ['defect_no', '缺陷编号', 'string', { required: true }],
        ['defect_type', '缺陷类型', 'string'],
        ['severity', '严重度', 'string', { enum: ['轻微', '一般', '严重'] }],
        ['description', '缺陷描述', 'string'],
        ['found_at', '发现时间', 'datetime'],
      ],
    }),
    objectType({
      id: OT.supplier, name: 'supplier', displayName: '供应商', description: '原材料与零部件供应商',
      icon: 'i-lucide-truck', color: '#7c3aed', primaryKey: 'supplier_code', at: at1,
      properties: [
        ['supplier_code', '供应商编码', 'string', { required: true }],
        ['supplier_name', '供应商名称', 'string', { required: true }],
        ['category', '供货品类', 'string'],
        ['rating', '评级', 'string', { enum: ['A', 'B', 'C'] }],
      ],
    }),
    objectType({
      id: OT.line, name: 'production_line', displayName: '产线', description: '批次的生产产线',
      icon: 'i-lucide-factory', color: '#0d9488', primaryKey: 'line_code', at: at1,
      properties: [
        ['line_code', '产线编码', 'string', { required: true }],
        ['line_name', '产线名称', 'string', { required: true }],
        ['workshop', '所属车间', 'string'],
      ],
    }),
    objectType({
      id: OT.device, name: 'equipment', displayName: '设备', description: '执行检验或生产的设备',
      icon: 'i-lucide-cog', color: '#475569', primaryKey: 'device_code', at: at2,
      properties: [
        ['device_code', '设备编码', 'string', { required: true }],
        ['device_name', '设备名称', 'string', { required: true }],
        ['model', '型号', 'string'],
        ['status', '运行状态', 'string'],
      ],
    }),
    objectType({
      id: OT.team, name: 'inspection_team', displayName: '班组', description: '执行检验的班组',
      icon: 'i-lucide-users', color: '#059669', primaryKey: 'team_code', at: at2,
      properties: [
        ['team_code', '班组编码', 'string', { required: true }],
        ['team_name', '班组名称', 'string', { required: true }],
        ['shift', '班次', 'string'],
      ],
    }),
  ]
  const linkTypes = [
    linkType({ id: LT.batchInspection, name: 'batch_has_inspection', displayName: '检验记录', source: OT.batch, target: OT.inspection, cardinality: 'one-to-many', sourceRole: '批次', targetRole: '检验', at: at1 }),
    linkType({ id: LT.inspectionDefect, name: 'inspection_finds_defect', displayName: '发现缺陷', source: OT.inspection, target: OT.defect, cardinality: 'one-to-many', sourceRole: '检验', targetRole: '缺陷', at: at1 }),
    linkType({ id: LT.batchSupplier, name: 'batch_from_supplier', displayName: '来料供应商', source: OT.batch, target: OT.supplier, cardinality: 'many-to-one', sourceRole: '批次', targetRole: '供应商', at: at1 }),
    linkType({ id: LT.batchLine, name: 'batch_on_line', displayName: '生产产线', source: OT.batch, target: OT.line, cardinality: 'many-to-one', sourceRole: '批次', targetRole: '产线', at: at1 }),
    linkType({ id: LT.inspectionDevice, name: 'inspection_on_device', displayName: '检验设备', source: OT.inspection, target: OT.device, cardinality: 'many-to-one', sourceRole: '检验', targetRole: '设备', at: at2 }),
    linkType({ id: LT.inspectionTeam, name: 'inspection_by_team', displayName: '检验班组', source: OT.inspection, target: OT.team, cardinality: 'many-to-one', sourceRole: '检验', targetRole: '班组', at: at2 }),
  ]
  const functions = [{
    id: FN.passRate, name: 'batch_pass_rate', displayName: '批次合格率', description: '（1 - 缺陷数量 / 抽检数量）× 100，保留 1 位小数',
    functionType: 'object' as const, language: 'expression' as const, targetObjectTypeId: OT.batch, parameters: [], returnType: 'number' as const,
    body: 'inspected_qty > 0 ? round((1 - defect_qty / inspected_qty) * 100, 1) : null',
    cacheStrategy: 'materialized' as const, enabled: true, createdAt: at1, updatedAt: at1,
  }]
  const actions = [
    {
      id: ACT.freeze, name: 'freeze_batch', displayName: '冻结批次', description: '冻结批次并通知质量工程师复判',
      objectTypeId: OT.batch, requiresApproval: true, createdAt: at1, updatedAt: at1,
      parameters: parameters(ACT.freeze, [['reason', '冻结原因', 'string', true]]),
      rules: rules(ACT.freeze, [
        ['批次置为冻结', { type: 'update_property', targetProperty: 'status', valueSource: 'constant', value: '冻结' }],
        ['通知质量工程师', { type: 'notification', channel: 'in_app', recipientSource: 'constant', recipient: '质量工程师', messageTemplate: '批次 {{batch_no}} 已冻结：{{reason}}' }],
      ]),
    },
    {
      id: ACT.open8d, name: 'open_8d_report', displayName: '发起 8D 报告', description: '在 QMS 中为缺陷发起 8D 问题解决流程',
      objectTypeId: OT.defect, requiresApproval: false, createdAt: at2, updatedAt: at2,
      parameters: parameters(ACT.open8d, [['owner', '责任人', 'string', true]]),
      rules: rules(ACT.open8d, [
        ['创建 QMS 8D 单', { type: 'webhook', url: 'https://qms.plant.internal/api/8d', method: 'POST', bodyTemplate: '{"defect":"{{defect_no}}","owner":"{{owner}}"}' }],
      ]),
    },
  ]
  const sentinels: Sentinel[] = [
    sentinel(QUALITY_ID, {
      id: 'sen-quality-pass-rate', name: 'batch_pass_rate_low', displayName: '批次合格率低于 95%', description: '未冻结批次合格率低于 95% 时申请冻结',
      bindings: [{ alias: 'b', objectTypeId: OT.batch, filter: "b.status != '冻结'" }], links: [],
      condition: 'b.pass_rate < 95', primaryAlias: 'b',
      conditionRows: [{ leftAlias: 'b', leftProp: 'pass_rate', op: '<', rightKind: 'value', rightValue: 95 }],
      actionIds: [ACT.freeze], actionParameters: { [ACT.freeze]: { reason: '合格率 {{b.pass_rate}}% 低于 95%' } },
      createdAt: at1, updatedAt: at1,
    }),
    sentinel(QUALITY_ID, {
      id: 'sen-quality-supplier-incoming', name: 'supplier_incoming_issue', displayName: '来料缺陷集中', description: '同一供应商 7 天内出现 3 个以上缺陷批次（已停用，待阈值复核）',
      bindings: [{ alias: 'b', objectTypeId: OT.batch }, { alias: 's', objectTypeId: OT.supplier }],
      links: [{ from: 'b', linkTypeId: LT.batchSupplier, to: 's' }],
      condition: 'b.defect_qty > 5', primaryAlias: 'b', triggerMode: 'on_pattern',
      pattern: { stages: [{ alias: 'b', objectTypeId: OT.batch, filter: 'b.defect_qty > 5' }], within: 604800, aggregate: { property: 'defect_qty', function: 'count', window: 604800, threshold: 3, comparison: 'gte' } },
      actionIds: [ACT.freeze], enabled: false,
      createdAt: at2, updatedAt: at2,
    }),
  ]
  const mappings = [
    mapping({ id: 'map-quality-batch', datasetId: 'ds-curated-quality-batches', entityClass: 'production_batch', target: OT.batch, primaryKey: 'batch_no', autoApplyOnReview: true, appliedVersionId: 'ds-curated-quality-batches-v4',
      fields: { batch_no: 'batch_no', product_name: 'product_name', quantity: 'quantity', inspected_qty: 'inspected_qty', defect_qty: 'defect_qty', status: 'batch_status', produced_at: 'produced_at' } }),
    mapping({ id: 'map-quality-inspection', datasetId: 'ds-curated-quality-inspections', entityClass: 'inspection', target: OT.inspection, primaryKey: 'inspection_no', autoApplyOnReview: true, appliedVersionId: 'ds-curated-quality-inspections-v5',
      fields: { inspection_no: 'inspection_no', inspect_type: 'inspect_type', result: 'result', sample_size: 'sample_size', defect_count: 'defect_count', inspected_at: 'inspected_at' } }),
    // 未显式绑定：按 entityClass=defect 与对象类型 name 同名匹配。
    mapping({ id: 'map-quality-defect', datasetId: 'ds-curated-quality-defects', entityClass: 'defect', target: null, primaryKey: 'defect_no', confidence: 0.86, appliedVersionId: 'ds-curated-quality-defects-v3',
      fields: { defect_no: 'defect_no', defect_type: 'defect_type', severity: 'severity', description: 'description', found_at: 'found_at' } }),
    mapping({ id: 'map-quality-supplier', datasetId: 'ds-manual-suppliers', entityClass: 'supplier', target: OT.supplier, primaryKey: 'supplier_code', autoApplyOnVersion: true, appliedVersionId: 'ds-manual-suppliers-v2',
      fields: { supplier_code: 'supplier_code', supplier_name: 'supplier_name', category: 'category', rating: 'rating' } }),
    mapping({ id: 'map-quality-line', datasetId: 'ds-curated-line-master', entityClass: 'production_line', target: OT.line, primaryKey: 'line_code', appliedVersionId: 'ds-curated-line-master-v3',
      fields: { line_code: 'line_code', line_name: 'line_name', workshop: 'workshop' } }),
    mapping({ id: 'map-quality-device', datasetId: 'ds-curated-device-ledger', entityClass: 'equipment', target: OT.device, primaryKey: 'device_code', appliedVersionId: 'ds-curated-device-ledger-v5',
      fields: { device_code: 'device_code', device_name: 'device_name', model: 'model_no', status: 'run_status' } }),
    mapping({ id: 'map-quality-team', datasetId: 'ds-manual-team-roster', entityClass: 'inspection_team', target: OT.team, primaryKey: 'team_code', appliedVersionId: 'ds-manual-team-roster-v2',
      fields: { team_code: 'team_code', team_name: 'team_name', shift: 'shift' } }),
  ]
  const linkMappings = [
    linkMapping({ id: 'lm-quality-batch-inspection', linkTypeId: LT.batchInspection, relationType: 'batch_has_inspection', src: 'ds-curated-quality-batches', tgt: 'ds-curated-quality-inspections', srcKey: 'batch_no', tgtKey: 'batch_no', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-quality-inspection-defect', linkTypeId: LT.inspectionDefect, relationType: 'inspection_finds_defect', src: 'ds-curated-quality-inspections', tgt: 'ds-curated-quality-defects', srcKey: 'inspection_no', tgtKey: 'inspection_no' }),
    linkMapping({ id: 'lm-quality-batch-supplier', linkTypeId: LT.batchSupplier, relationType: 'batch_from_supplier', src: 'ds-curated-quality-batches', tgt: 'ds-manual-suppliers', srcKey: 'supplier_code', tgtKey: 'supplier_code' }),
    linkMapping({ id: 'lm-quality-batch-line', linkTypeId: LT.batchLine, relationType: 'batch_on_line', src: 'ds-curated-quality-batches', tgt: 'ds-curated-line-master', srcKey: 'line_code', tgtKey: 'line_code' }),
    linkMapping({ id: 'lm-quality-inspection-device', linkTypeId: LT.inspectionDevice, relationType: 'inspection_on_device', src: 'ds-curated-quality-inspections', tgt: 'ds-curated-device-ledger', srcKey: 'device_code', tgtKey: 'device_code' }),
    linkMapping({ id: 'lm-quality-inspection-team', linkTypeId: LT.inspectionTeam, relationType: 'inspection_by_team', src: 'ds-curated-quality-inspections', tgt: 'ds-manual-team-roster', srcKey: 'team_code', tgtKey: 'team_code' }),
  ]
  return { objectTypes, linkTypes, actions, functions, sentinels, mappings, linkMappings }
}

/** v2.1：删除「班组」对象类型（破坏性），把批次量改为必填。 */
function v21Snapshot(v2: MockSnapshot, now: Date): MockSnapshot {
  const snapshot = trimSnapshot(v2, { objectTypes: [OT.batch, OT.inspection, OT.defect, OT.supplier, OT.device, OT.line] })
  const batch = snapshot.objectTypes.find((item) => item.id === OT.batch)!
  batch.properties.find((item) => item.name === 'quantity')!.required = true
  batch.updatedAt = daysAgo(now, 4)
  return snapshot
}

export function buildQualityVersions(now: Date): MockVersion[] {
  const v2 = releaseSnapshot(now)
  const v1 = trimSnapshot(v2, { objectTypes: [OT.batch, OT.inspection, OT.defect, OT.supplier, OT.line], excludeActions: [ACT.open8d] })
  const v21 = v21Snapshot(v2, now)
  const ids = QUALITY_VERSION_IDS
  const make = (node: MockVersion['node'], snapshot: MockSnapshot, extra: Partial<MockVersion> = {}): MockVersion => ({
    node, snapshot, canvasLayout: gridLayout(snapshot), semantic: null, semanticStale: false, ...extra,
  })
  return [
    make(versionNode({
      id: ids.v1, number: 'v1', label: '批次追溯', description: '批次、检验、缺陷、供应商、产线',
      parent: null, base: ids.v1, kind: 'release', status: 'superseded', revision: 0, createdAt: daysAgo(now, 122), publishedAt: daysAgo(now, 120),
    }), v1),
    make(versionNode({
      id: ids.v2, number: 'v2', label: '人机料追溯', description: '接入设备与班组，追溯到人和机',
      parent: ids.v1, base: ids.v2, kind: 'release', status: 'released', revision: 0, createdAt: daysAgo(now, 40), publishedAt: daysAgo(now, 40),
    }), v2),
    make(versionNode({
      id: ids.v2_1, number: 'v2.1', label: '精简班组维度', description: '班组改由人员系统维护，本体中删除班组对象；批量改为必填',
      parent: ids.v2, base: ids.v2, kind: 'draft', status: 'trial_ready', revision: 2, createdAt: daysAgo(now, 5), createdBy: 'wang.lei',
    }), v21, { seedTrialAt: daysAgo(now, 2) }),
  ]
}

export function buildQualityWorldModelServices(): MockWorldModelService[] {
  return [{ serviceId: 'wm-quality-risk', name: '质量风险推演', status: 'published', objectTypeIds: [OT.batch, OT.inspection, OT.team] }]
}

/** v2.1 试跑候选值与当前运行态冲突：批次状态被动作改过，数据湖候选值会覆盖它。 */
export function buildQualityRuntimeConflicts(batchIds: string[]): Record<string, RuntimeStateConflict[]> {
  const [first, second] = batchIds
  return {
    [QUALITY_VERSION_IDS.v2_1]: [
      { resourceKind: 'objectProperty', objectId: first, objectTypeId: OT.batch, property: 'status', current: '冻结', currentPresent: true, candidate: '放行', candidatePresent: true, source: `action://${ACT.freeze}`, factId: `fact-quality-conflict-1` },
      { resourceKind: 'objectProperty', objectId: second, objectTypeId: OT.batch, property: 'status', current: '冻结', currentPresent: true, candidate: '待检', candidatePresent: true, source: 'user://zhao.min', factId: null },
    ],
  }
}
