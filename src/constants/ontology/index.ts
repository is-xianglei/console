// 模拟世界组装入口：4 个本体 + 数据资产 + 运行态。由 src/http/ontology/mock-store.ts 调用并深拷贝成内存库。

import type {
  ActionExecutionLog,
  DynamicSentinel,
  InstanceFact,
  LinkInstance,
  ObjectInstance,
  OntologyDomain,
} from '@/interfaces/ontology/model'
import { buildDatasets, buildPipelines } from './datasets'
import { buildBusinessModels, buildSemanticLayers } from './documents'
import { buildEnergyVersions, ENERGY_ID } from './energy'
import { buildEquipmentVersions, buildEquipmentWorldModelServices, EQUIPMENT_ID } from './equipment'
import { buildQualityRuntimeConflicts, buildQualityVersions, buildQualityWorldModelServices, QUALITY_ID } from './quality'
import { createRandom, daysAgo, fingerprint } from './random'
import { generateFacts, generateHistory, projectSnapshot, type PendingSeed, type ReleaseWindow } from './runtime'
import { buildSchedulingVersions, SCHEDULING_ID } from './scheduling'
import type { MockDataset, MockOntology, MockOntologyInfo, MockOntologyWorld, MockRuntime, MockVersion } from './types'

export { EQUIPMENT_ID, EQUIPMENT_VERSION_IDS } from './equipment'
export { QUALITY_ID, QUALITY_VERSION_IDS } from './quality'
export { ENERGY_ID, ENERGY_VERSION_IDS } from './energy'
export { SCHEDULING_ID, SCHEDULING_VERSION_IDS } from './scheduling'
export type * from './types'

const ONTOLOGY_KEY: Record<string, string> = {
  [EQUIPMENT_ID]: 'equipment',
  [QUALITY_ID]: 'quality',
  [ENERGY_ID]: 'energy',
  [SCHEDULING_ID]: 'scheduling',
}

export function ontologyKey(ontologyId: string): string {
  return ONTOLOGY_KEY[ontologyId] ?? ontologyId.replace(/^ont-/, '')
}

function buildDomains(now: Date): OntologyDomain[] {
  return [
    { id: 'dom-manufacturing', name: '制造', description: '设备、产线与生产运营', created_by: 'admin', created_at: daysAgo(now, 200), updated_at: daysAgo(now, 200) },
    { id: 'dom-quality', name: '质量', description: '检验、缺陷与质量追溯', created_by: 'admin', created_at: daysAgo(now, 200), updated_at: daysAgo(now, 130) },
    { id: 'dom-energy', name: '能源', description: '用能计量与峰谷调度', created_by: 'admin', created_at: daysAgo(now, 90), updated_at: daysAgo(now, 90) },
    // 导入包没有领域时落到这里（http/ontology/ontologies.ts 的兜底值），必须留在列表里才筛得到
    { id: 'dom-other', name: '其他', description: '', created_by: 'admin', created_at: daysAgo(now, 90), updated_at: daysAgo(now, 90) },
  ]
}

function finalizeVersions(versions: MockVersion[], semantic: Record<string, MockVersion['semantic']>): MockVersion[] {
  for (const version of versions) {
    version.semantic = semantic[version.node.id] ?? null
    version.node.snapshot_hash = fingerprint(version.snapshot)
    version.node.hasSemanticLayer = Boolean(version.semantic)
    version.node.semanticRevision = version.semantic?.semanticRevision ?? 0
  }
  return versions
}

function releaseWindows(versions: MockVersion[]): ReleaseWindow[] {
  return versions
    .filter((item) => item.node.node_kind === 'release' && item.node.published_at)
    .sort((a, b) => a.node.published_at!.localeCompare(b.node.published_at!))
    .map((item) => ({ id: item.node.id, number: item.node.version_number, publishedAt: item.node.published_at!, snapshot: item.snapshot }))
}

function decisionFacts(key: string, logs: ActionExecutionLog[]): InstanceFact[] {
  return logs
    .filter((log) => (log.status === 'approved' || log.status === 'rejected') && log.objectInstanceId && log.decidedAt)
    .map((log, index) => ({
      id: `fact-${key}-decision-${String(index + 1).padStart(5, '0')}`,
      instanceId: log.objectInstanceId!,
      propertyName: `decision:${log.actionId}`,
      value: log.status === 'approved' ? { decision: 'APPROVED' } : { decision: 'REJECTED', reason: log.decisionReason ?? undefined },
      present: true,
      kind: 'decision' as const,
      source: `user://${log.decidedBy ?? 'admin'}`,
      actorId: log.decidedBy ?? null,
      causedBy: log.id,
      recordedAt: log.decidedAt!,
    }))
}

interface RuntimeTweaks {
  approvalRates: Record<string, number>
  manualRunsPerDay: number
  adjust?: (instances: ObjectInstance[], links: LinkInstance[]) => void
  pending?: (instances: ObjectInstance[], links: LinkInstance[]) => PendingSeed[]
}

function buildRuntime(ontologyId: string, versions: MockVersion[], datasets: MockDataset[], now: Date, tweaks: RuntimeTweaks): MockRuntime {
  const windows = releaseWindows(versions)
  const current = windows[windows.length - 1]
  const empty: MockRuntime = { instances: [], links: [], facts: [], logs: [], firings: [], legacyInstances: [], legacyLinks: [], dynamicSentinels: [] }
  if (!current) return empty
  const key = ontologyKey(ontologyId)
  const { instances, links } = projectSnapshot(current.snapshot, datasets, { now, seed: key, since: windows[0].publishedAt })
  tweaks.adjust?.(instances, links)
  const { firings, logs } = generateHistory({
    ontologyKey: key,
    now,
    releases: windows,
    instances,
    approvalRates: tweaks.approvalRates,
    manualRunsPerDay: tweaks.manualRunsPerDay,
    pending: tweaks.pending?.(instances, links) ?? [],
  })
  const facts = [...generateFacts(key, current.snapshot, instances, links, now), ...decisionFacts(key, logs)]
  facts.sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))
  return { ...empty, instances, links, facts, logs, firings }
}

function equipmentDynamicSentinels(now: Date): DynamicSentinel[] {
  return [{
    id: 'dyn-equipment-night-vibration',
    ontologyId: EQUIPMENT_ID,
    name: 'night_vibration_watch',
    displayName: '夜班振动预警（助手创建）',
    description: '振动读数达到上限 90% 时提醒夜班应急组巡检',
    bindings: [{ alias: 's', objectTypeId: 'ot-equipment-sensor', filter: "s.sensor_type == '振动'" }],
    links: [],
    condition: 's.latest_value > s.upper_limit * 0.9',
    primaryAlias: 's',
    actionIds: [],
    onChange: true,
    onSchedule: false,
    scanIntervalSeconds: 300,
    triggerMode: 'on_enter',
    muted: true,
    enabled: true,
    status: 'shadow',
    origin: 'assistant_dynamic',
    boundReleaseId: 'ver-equipment-v3',
    createdBy: 'li.na',
    definitionRevision: 2,
    validationReport: { passed: true, errors: [], compatibility: 'compatible' },
    lastTrialAt: daysAgo(now, 1.2),
    lastTrialReport: { passed: true, releaseId: 'ver-equipment-v3', candidateCount: 24, matchCount: 3, plannedActionCount: 0 },
    trialCurrent: true,
    canEnable: true,
    createdAt: daysAgo(now, 4),
    updatedAt: daysAgo(now, 1.2),
  }]
}

function info(def: Omit<MockOntologyInfo, 'created_by'> & { created_by?: string }): MockOntologyInfo {
  return { created_by: 'admin', build_mode: 'manual', ...def }
}

export function buildOntologyWorld(now: Date): MockOntologyWorld {
  const datasets = buildDatasets(now)
  const semantic = buildSemanticLayers(now)
  const businessModels = buildBusinessModels(now)

  const equipmentVersions = finalizeVersions(buildEquipmentVersions(now), semantic)
  const qualityVersions = finalizeVersions(buildQualityVersions(now), semantic)
  const energyVersions = finalizeVersions(buildEnergyVersions(now), semantic)
  const schedulingVersions = finalizeVersions(buildSchedulingVersions(now), semantic)

  const equipmentRuntime = buildRuntime(EQUIPMENT_ID, equipmentVersions, datasets, now, {
    approvalRates: { 'act-equipment-replenish-part': 0.97, 'act-equipment-stop-device': 0.68 },
    manualRunsPerDay: 2,
    adjust: (instances) => {
      const random = createRandom('equipment-sources')
      // 少量工单由「创建维修工单」动作生成，少量设备为人工补录。
      instances.filter((item) => item.objectTypeId === 'ot-equipment-work-order').slice(0, 8).forEach((item) => { item.source = 'action' })
      instances.filter((item) => item.objectTypeId === 'ot-equipment-device' && random.chance(0.08)).forEach((item) => { item.source = 'manual' })
    },
    pending: (instances, links) => {
      const hotSensor = instances.find((item) =>
        item.objectTypeId === 'ot-equipment-sensor' && item.properties.sensor_type === '温度' && Number(item.properties.latest_value) > Number(item.properties.upper_limit))
      const deviceLink = hotSensor ? links.find((item) => item.linkTypeId === 'lt-equipment-device-sensor' && item.targetObjectId === hotSensor.id) : undefined
      const shortPart = instances.find((item) =>
        item.objectTypeId === 'ot-equipment-spare-part' && Number(item.properties.stock_qty) < Number(item.properties.safety_stock))
      const seeds: PendingSeed[] = []
      if (hotSensor && deviceLink) seeds.push({ sentinelId: 'sen-equipment-overheat', ageHours: 0.4, match: { s: hotSensor.id, d: deviceLink.sourceObjectId } })
      if (shortPart) seeds.push({ sentinelId: 'sen-equipment-part-shortage', ageHours: 2.1, match: { p: shortPart.id } })
      return seeds
    },
  })
  equipmentRuntime.dynamicSentinels = equipmentDynamicSentinels(now)

  const qualityRuntime = buildRuntime(QUALITY_ID, qualityVersions, datasets, now, {
    approvalRates: { 'act-quality-freeze-batch': 0.86 },
    manualRunsPerDay: 1,
  })
  // v2.1 的运行态冲突：当前运行态里这两个批次被冻结了，试跑候选会把它们放行。
  const frozen = qualityRuntime.instances.filter((item) => item.objectTypeId === 'ot-quality-batch').slice(0, 2)
  frozen.forEach((item) => { item.properties.status = '冻结' })
  const qualityConflicts = buildQualityRuntimeConflicts(frozen.map((item) => item.id))

  const energyRuntime = buildRuntime(ENERGY_ID, energyVersions, datasets, now, {
    approvalRates: {},
    manualRunsPerDay: 1,
  })
  // 发布指针建立之前灌入的历史用能记录，还没归属任何发布。
  const meters = energyRuntime.instances.filter((item) => item.objectTypeId === 'ot-energy-meter')
  energyRuntime.legacyInstances = Array.from({ length: 12 }, (_, index) => ({
    id: `ER-LEGACY-${String(index + 1).padStart(3, '0')}`,
    objectTypeId: 'ot-energy-reading',
    properties: { reading_id: `ER-LEGACY-${String(index + 1).padStart(3, '0')}`, period_start: daysAgo(now, 70 + index), kwh: 40 + index * 3.5, is_peak: index % 3 === 0 },
    computed: {},
    source: 'import',
    externalId: null,
    createdAt: daysAgo(now, 70 + index),
    updatedAt: daysAgo(now, 70 + index),
  }))
  energyRuntime.legacyLinks = energyRuntime.legacyInstances.slice(0, 5).map((item, index) => ({
    id: `lk-energy-legacy-${String(index + 1).padStart(3, '0')}`,
    linkTypeId: 'lt-energy-meter-reading',
    sourceObjectId: meters[index % meters.length].id,
    targetObjectId: item.id,
    properties: {},
    createdAt: item.createdAt,
  }))

  const emptyRuntime = buildRuntime(SCHEDULING_ID, schedulingVersions, datasets, now, { approvalRates: {}, manualRunsPerDay: 0 })

  const ontologies: MockOntology[] = [
    {
      info: info({
        id: EQUIPMENT_ID, name: '设备运维本体', domain: '制造', icon: 'i-lucide-wrench', status: 'published',
        description: '统一设备、测点、告警、工单与备件，让哨兵盯住设备状态并发起受控处置',
        version: 'v3', current_release_id: 'ver-equipment-v3', current_release_version: 'v3',
        created_at: daysAgo(now, 165), updated_at: daysAgo(now, 1),
      }),
      versions: equipmentVersions,
      runtime: equipmentRuntime,
      businessModel: businessModels[EQUIPMENT_ID] ?? null,
      worldModelServices: buildEquipmentWorldModelServices(),
      runtimeConflicts: {},
    },
    {
      info: info({
        id: QUALITY_ID, name: '质量追溯本体', domain: '质量', icon: 'i-lucide-shield-check', status: 'published',
        description: '缺陷 5 分钟内追溯到批次、产线、设备、班组与来料供应商',
        version: 'v2', current_release_id: 'ver-quality-v2', current_release_version: 'v2',
        created_at: daysAgo(now, 128), updated_at: daysAgo(now, 2), created_by: 'wang.lei',
      }),
      versions: qualityVersions,
      runtime: qualityRuntime,
      businessModel: businessModels[QUALITY_ID] ?? null,
      worldModelServices: buildQualityWorldModelServices(),
      runtimeConflicts: qualityConflicts,
    },
    {
      info: info({
        id: ENERGY_ID, name: '能源调度本体', domain: '能源', icon: 'i-lucide-zap', status: 'published',
        description: '设备级计量与峰谷电价联动，峰段超负荷时建议错峰',
        version: 'v1', current_release_id: 'ver-energy-v1', current_release_version: 'v1',
        created_at: daysAgo(now, 70), updated_at: daysAgo(now, 60),
      }),
      versions: energyVersions,
      runtime: energyRuntime,
      businessModel: null,
      worldModelServices: [],
      runtimeConflicts: {},
    },
    {
      info: info({
        id: SCHEDULING_ID, name: '生产排程本体', domain: '制造', icon: 'i-lucide-calendar-clock', status: 'draft',
        description: '订单、工序、设备与班组的排程建模（建模中，尚未发布）',
        version: 'v0', current_release_id: null, current_release_version: null,
        created_at: daysAgo(now, 10), updated_at: daysAgo(now, 1.5), created_by: 'chen.jie',
      }),
      versions: schedulingVersions,
      runtime: emptyRuntime,
      businessModel: businessModels[SCHEDULING_ID] ?? null,
      worldModelServices: [],
      runtimeConflicts: {},
    },
  ]

  return {
    now: now.toISOString(),
    domains: buildDomains(now),
    ontologies,
    datasets,
    pipelines: buildPipelines(now),
  }
}
