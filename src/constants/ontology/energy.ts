// 能源调度本体：只有一个发布 v1；含一条自建类型（auto_create）映射与一批待归属的历史实例。

import type { Sentinel } from '@/interfaces/ontology/model'
import { linkMapping, linkType, mapping, objectType, parameters, rules, sentinel, versionNode } from './builders'
import { daysAgo } from './random'
import { gridLayout } from './snapshot'
import type { MockSnapshot, MockVersion } from './types'

export const ENERGY_ID = 'ont-energy'
export const ENERGY_VERSION_IDS = { v1: 'ver-energy-v1' } as const

const OT = {
  meter: 'ot-energy-meter',
  device: 'ot-energy-device',
  line: 'ot-energy-line',
  reading: 'ot-energy-reading',
  tariff: 'ot-energy-tariff',
} as const

const LT = {
  meterDevice: 'lt-energy-meter-device',
  lineDevice: 'lt-energy-line-device',
  meterReading: 'lt-energy-meter-reading',
  readingTariff: 'lt-energy-reading-tariff',
} as const

const ACT = { shiftLoad: 'act-energy-shift-load', limitLoad: 'act-energy-limit-load' } as const

function releaseSnapshot(now: Date): MockSnapshot {
  const at = daysAgo(now, 68)
  const objectTypes = [
    objectType({
      id: OT.meter, name: 'energy_meter', displayName: '能源计量表', description: '设备级电、压缩空气计量表',
      icon: 'i-lucide-gauge', color: '#ea580c', primaryKey: 'meter_code', at,
      properties: [
        ['meter_code', '表计编码', 'string', { required: true }],
        ['meter_name', '表计名称', 'string', { required: true }],
        ['energy_type', '能源介质', 'string', { enum: ['电', '压缩空气', '天然气'] }],
        ['install_location', '安装位置', 'string'],
        ['rated_power', '额定功率（kW）', 'number'],
      ],
    }),
    objectType({
      id: OT.device, name: 'equipment', displayName: '设备', description: '用能设备',
      icon: 'i-lucide-cog', color: '#2563eb', primaryKey: 'device_code', at,
      properties: [
        ['device_code', '设备编码', 'string', { required: true }],
        ['device_name', '设备名称', 'string', { required: true }],
        ['status', '运行状态', 'string'],
      ],
    }),
    objectType({
      id: OT.line, name: 'production_line', displayName: '产线', description: '用能统计的产线维度',
      icon: 'i-lucide-factory', color: '#0891b2', primaryKey: 'line_code', at,
      properties: [
        ['line_code', '产线编码', 'string', { required: true }],
        ['line_name', '产线名称', 'string', { required: true }],
        ['workshop', '所属车间', 'string'],
      ],
    }),
    objectType({
      id: OT.reading, name: 'energy_consumption', displayName: '用能记录', description: '计量表的小时用量',
      icon: 'i-lucide-zap', color: '#ca8a04', primaryKey: 'reading_id', at,
      properties: [
        ['reading_id', '记录编号', 'string', { required: true }],
        ['period_start', '时段开始', 'datetime', { required: true }],
        ['kwh', '用量（kWh）', 'number', { required: true }],
        ['is_peak', '是否峰段', 'boolean'],
      ],
    }),
    objectType({
      id: OT.tariff, name: 'tariff_period', displayName: '电价时段', description: '峰谷分时电价',
      icon: 'i-lucide-clock', color: '#16a34a', primaryKey: 'tariff_code', at,
      properties: [
        ['tariff_code', '时段编码', 'string', { required: true }],
        ['period_name', '时段名称', 'string', { required: true }],
        ['start_hour', '开始小时', 'number'],
        ['end_hour', '结束小时', 'number'],
        ['price', '电价（元/kWh）', 'number'],
      ],
    }),
  ]
  const linkTypes = [
    linkType({ id: LT.meterDevice, name: 'meter_measures_device', displayName: '计量设备', source: OT.meter, target: OT.device, cardinality: 'many-to-one', sourceRole: '表计', targetRole: '设备', at }),
    linkType({ id: LT.lineDevice, name: 'line_has_device', displayName: '包含设备', source: OT.line, target: OT.device, cardinality: 'one-to-many', sourceRole: '产线', targetRole: '设备', at }),
    linkType({ id: LT.meterReading, name: 'meter_records', displayName: '用能明细', source: OT.meter, target: OT.reading, cardinality: 'one-to-many', sourceRole: '表计', targetRole: '用能记录', at }),
    linkType({ id: LT.readingTariff, name: 'reading_in_tariff', displayName: '所属电价时段', source: OT.reading, target: OT.tariff, cardinality: 'many-to-one', sourceRole: '用能记录', targetRole: '电价时段', at }),
  ]
  const functions = [{
    id: 'fn-energy-peak-share', name: 'peak_share', displayName: '峰段用能占比', description: '对象集合中峰段（含尖峰）用量占总用量的比例',
    functionType: 'object_set' as const, language: 'expression' as const, targetObjectTypeId: OT.reading, parameters: [], returnType: 'number' as const,
    body: 'round(sum(objects.filter(o => o.is_peak), o => o.kwh) / sum(objects, o => o.kwh), 3)',
    cacheStrategy: 'ttl' as const, cacheTTL: 900, enabled: true, createdAt: at, updatedAt: at,
  }]
  const actions = [
    {
      id: ACT.shiftLoad, name: 'shift_load', displayName: '错峰调度', description: '把可延后工序挪到低谷时段并通知产线',
      objectTypeId: OT.device, requiresApproval: false, createdAt: at, updatedAt: at,
      parameters: parameters(ACT.shiftLoad, [['target_period', '目标时段', 'string', true, ['平段', '低谷']]]),
      rules: rules(ACT.shiftLoad, [
        ['通知产线调度员', { type: 'notification', channel: 'in_app', recipientSource: 'constant', recipient: '产线调度员', messageTemplate: '{{device_name}} 建议挪至{{target_period}}运行' }],
      ]),
    },
    {
      id: ACT.limitLoad, name: 'limit_line_load', displayName: '负荷限电', description: '向能源管理系统下发产线限电指令',
      objectTypeId: OT.line, requiresApproval: true, createdAt: at, updatedAt: at,
      parameters: parameters(ACT.limitLoad, [['limit_kw', '限电功率（kW）', 'number', true]]),
      rules: rules(ACT.limitLoad, [
        ['下发 EMS 限电', { type: 'webhook', url: 'https://ems.plant.internal/api/load-limit', method: 'POST', bodyTemplate: '{"line":"{{line_code}}","limitKw":{{limit_kw}}}' }],
      ]),
    },
  ]
  const sentinels: Sentinel[] = [
    sentinel(ENERGY_ID, {
      id: 'sen-energy-peak-overload', name: 'peak_overload', displayName: '峰时段超负荷', description: '峰段小时用量超过额定功率 85% 时建议错峰',
      bindings: [
        { alias: 'r', objectTypeId: OT.reading, filter: 'r.is_peak == true' },
        { alias: 'm', objectTypeId: OT.meter },
        { alias: 'd', objectTypeId: OT.device },
      ],
      links: [{ from: 'm', linkTypeId: LT.meterReading, to: 'r' }, { from: 'm', linkTypeId: LT.meterDevice, to: 'd' }],
      condition: 'r.kwh > m.rated_power * 0.85', primaryAlias: 'd',
      actionIds: [ACT.shiftLoad], actionParameters: { [ACT.shiftLoad]: { target_period: '低谷' } },
      createdAt: at, updatedAt: at,
    }),
  ]
  const mappings = [
    mapping({ id: 'map-energy-meter', datasetId: 'ds-curated-energy-meters', entityClass: 'energy_meter', target: OT.meter, primaryKey: 'meter_code', appliedVersionId: 'ds-curated-energy-meters-v2',
      fields: { meter_code: 'meter_code', meter_name: 'meter_name', energy_type: 'energy_type', install_location: 'install_location', rated_power: 'rated_power' } }),
    mapping({ id: 'map-energy-device', datasetId: 'ds-curated-device-ledger', entityClass: 'equipment', target: OT.device, primaryKey: 'device_code', appliedVersionId: 'ds-curated-device-ledger-v5',
      fields: { device_code: 'device_code', device_name: 'device_name', status: 'run_status' } }),
    mapping({ id: 'map-energy-line', datasetId: 'ds-curated-line-master', entityClass: 'production_line', target: OT.line, primaryKey: 'line_code', appliedVersionId: 'ds-curated-line-master-v3',
      fields: { line_code: 'line_code', line_name: 'line_name', workshop: 'workshop' } }),
    mapping({ id: 'map-energy-reading', datasetId: 'ds-curated-energy-readings', entityClass: 'energy_consumption', target: OT.reading, primaryKey: 'reading_id', autoApplyOnReview: true, appliedVersionId: 'ds-curated-energy-readings-v9',
      fields: { reading_id: 'reading_id', period_start: 'period_start', kwh: 'kwh', is_peak: 'peak_flag' } }),
    mapping({ id: 'map-energy-tariff', datasetId: 'ds-manual-tariff-periods', entityClass: 'tariff_period', target: OT.tariff, primaryKey: 'tariff_code', autoApplyOnVersion: true, appliedVersionId: 'ds-manual-tariff-periods-v2',
      fields: { tariff_code: 'tariff_code', period_name: 'period_name', start_hour: 'start_hour', end_hour: 'end_hour', price: 'price' } }),
    // 未绑定对象类型、也没有同名类型：灌入时将由数据自建类型（auto_create）。
    mapping({ id: 'map-energy-carbon', datasetId: 'ds-curated-carbon-factors', entityClass: 'carbon_factor', target: null, primaryKey: 'factor_code', confidence: 0.42,
      fields: { factor_code: 'factor_code', energy_type: 'energy_type', factor: 'factor', unit: 'unit' } }),
  ]
  const linkMappings = [
    linkMapping({ id: 'lm-energy-meter-device', linkTypeId: LT.meterDevice, relationType: 'meter_measures_device', src: 'ds-curated-energy-meters', tgt: 'ds-curated-device-ledger', srcKey: 'device_code', tgtKey: 'device_code' }),
    linkMapping({ id: 'lm-energy-line-device', linkTypeId: LT.lineDevice, relationType: 'line_has_device', src: 'ds-curated-line-master', tgt: 'ds-curated-device-ledger', srcKey: 'line_code', tgtKey: 'line_code' }),
    linkMapping({ id: 'lm-energy-meter-reading', linkTypeId: LT.meterReading, relationType: 'meter_records', src: 'ds-curated-energy-meters', tgt: 'ds-curated-energy-readings', srcKey: 'meter_code', tgtKey: 'meter_code', autoApplyOnReview: true }),
    linkMapping({ id: 'lm-energy-reading-tariff', linkTypeId: LT.readingTariff, relationType: 'reading_in_tariff', src: 'ds-curated-energy-readings', tgt: 'ds-manual-tariff-periods', srcKey: 'tariff_code', tgtKey: 'tariff_code' }),
  ]
  return { objectTypes, linkTypes, actions, functions, sentinels, mappings, linkMappings }
}

export function buildEnergyVersions(now: Date): MockVersion[] {
  const snapshot = releaseSnapshot(now)
  return [{
    node: versionNode({
      id: ENERGY_VERSION_IDS.v1, number: 'v1', label: '峰谷用能', description: '计量表、用能记录与分时电价上线',
      parent: null, base: ENERGY_VERSION_IDS.v1, kind: 'release', status: 'released', revision: 0, createdAt: daysAgo(now, 62), publishedAt: daysAgo(now, 60),
    }),
    snapshot,
    canvasLayout: gridLayout(snapshot),
    semantic: null,
    semanticStale: false,
  }]
}
