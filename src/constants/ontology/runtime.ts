// 运行态生成：数据集行 → 映射投影 → 对象/关系实例 → 事实流；以及按天生成的哨兵触发与动作执行历史。
// 这里只放纯函数，http/ontology 的写操作（试跑、执行动作、重新灌入）也复用它们。

import type {
  ActionEffect,
  ActionExecutionLog,
  InstanceFact,
  LinkInstance,
  LinkType,
  ObjectInstance,
  ObjectType,
  OntologyAction,
  OntologyMapping,
  Sentinel,
  SentinelFiring,
  SentinelParameterBinding,
} from '@/interfaces/ontology/model'
import { FUNCTION_IMPLS } from './functions'
import { addHours, createRandom, daysAgo, isBefore, type Random } from './random'
import type { MockDataset, MockSnapshot } from './types'

const pad = (value: number, length: number) => String(value).padStart(length, '0')

export function isHiddenMappingKey(key: string): boolean {
  return key.startsWith('__')
}

/** 映射的目标对象类型：显式绑定 → 名称匹配 → 无（auto_create）。 */
export function resolveMappingTarget(mapping: OntologyMapping, objectTypes: ObjectType[]): ObjectType | null {
  if (mapping.targetObjectTypeId) return objectTypes.find((item) => item.id === mapping.targetObjectTypeId) ?? null
  return objectTypes.find((item) => item.name === mapping.entityClass) ?? null
}

export function mappingBindingMode(mapping: OntologyMapping, objectTypes: ObjectType[]): 'bound' | 'name_match' | 'auto_create' {
  if (mapping.targetObjectTypeId) return 'bound'
  return resolveMappingTarget(mapping, objectTypes) ? 'name_match' : 'auto_create'
}

/** 计算属性：按属性绑定的 object 函数求值，失败记为 null。 */
export function computeDerived(objectType: ObjectType, properties: Record<string, unknown>): Record<string, unknown> {
  const computed: Record<string, unknown> = {}
  for (const property of objectType.properties) {
    if (property.source !== 'computed' || !property.functionId) continue
    const impl = FUNCTION_IMPLS[property.functionId]
    try {
      computed[property.name] = impl ? impl({ object: properties, params: {} }) : null
    } catch {
      computed[property.name] = null
    }
  }
  return computed
}

const LABEL_KEYS = /(_name|^title|^name)$/

/** 实例的可读标签：优先「xx_name / title」属性，否则用主键值。 */
export function instanceLabel(objectType: ObjectType | undefined, instance: Pick<ObjectInstance, 'id' | 'properties'>): string {
  if (!objectType) return instance.id
  const property = objectType.properties.find((item) => item.name !== objectType.primaryKey && LABEL_KEYS.test(item.name))
  const value = property ? instance.properties[property.name] : null
  return typeof value === 'string' && value ? value : instance.id
}

interface ProjectOptions {
  now: Date
  seed: string
  /** 实例时间戳的最早时间（首个发布时间）。 */
  since: string
}

/** 把快照里的映射作用到数据集行上，得到对象实例与关系实例。 */
export function projectSnapshot(snapshot: MockSnapshot, datasets: MockDataset[], options: ProjectOptions): { instances: ObjectInstance[]; links: LinkInstance[] } {
  const random = createRandom(`${options.seed}-projection`)
  const datasetById = new Map(datasets.map((item) => [item.id, item]))
  const spanDays = Math.max(1, (options.now.getTime() - new Date(options.since).getTime()) / 86400000)
  const instances: ObjectInstance[] = []
  const seen = new Set<string>()

  for (const mapping of snapshot.mappings) {
    const objectType = resolveMappingTarget(mapping, snapshot.objectTypes)
    const dataset = mapping.curatedDatasetId ? datasetById.get(mapping.curatedDatasetId) : undefined
    if (!objectType || !dataset) continue
    const pkColumn = String(mapping.fieldMapping.__primary_key__ ?? objectType.primaryKey)
    for (const row of dataset.rows) {
      const id = String(row[pkColumn] ?? '')
      if (!id || seen.has(`${objectType.id}:${id}`)) continue
      seen.add(`${objectType.id}:${id}`)
      const properties: Record<string, unknown> = {}
      for (const [property, column] of Object.entries(mapping.fieldMapping)) {
        if (isHiddenMappingKey(property) || typeof column !== 'string') continue
        properties[property] = row[column] ?? null
      }
      // 首批数据随首个发布一次性灌入，其余在之后陆续新增。
      const createdAge = random.chance(0.45) ? spanDays - random.float(0, 1, 3) : random.float(0.2, Math.min(spanDays, 60), 3)
      const createdAt = daysAgo(options.now, createdAge)
      const updatedAt = random.chance(0.55) ? daysAgo(options.now, random.float(0.05, createdAge, 3)) : createdAt
      instances.push({
        id,
        objectTypeId: objectType.id,
        properties,
        computed: computeDerived(objectType, properties),
        source: dataset.kind === 'manual' ? 'import' : 'pipeline',
        externalId: `${dataset.rawName}:${id}`,
        createdAt,
        updatedAt,
      })
    }
  }

  const instanceKeys = new Set(instances.map((item) => `${item.objectTypeId}:${item.id}`))
  const instanceById = new Map(instances.map((item) => [`${item.objectTypeId}:${item.id}`, item]))
  const links: LinkInstance[] = []
  const pkColumnFor = (datasetId: string | null, objectTypeId: string): string | null => {
    if (!datasetId) return null
    const mapping = snapshot.mappings.find((item) =>
      item.curatedDatasetId === datasetId && resolveMappingTarget(item, snapshot.objectTypes)?.id === objectTypeId)
    return mapping ? String(mapping.fieldMapping.__primary_key__) : null
  }

  for (const linkMapping of snapshot.linkMappings) {
    const linkType = snapshot.linkTypes.find((item) => item.id === linkMapping.linkTypeId)
    if (!linkType) continue
    const pairs: Array<{ source: string; target: string; row: Record<string, unknown> }> = []
    if (linkMapping.edgeDatasetId) {
      for (const row of datasetById.get(linkMapping.edgeDatasetId)?.rows ?? []) {
        pairs.push({ source: String(row[linkMapping.srcKey] ?? ''), target: String(row[linkMapping.tgtKey] ?? ''), row })
      }
    } else {
      const srcRows = linkMapping.srcDatasetId ? datasetById.get(linkMapping.srcDatasetId)?.rows ?? [] : []
      const tgtRows = linkMapping.tgtDatasetId ? datasetById.get(linkMapping.tgtDatasetId)?.rows ?? [] : []
      const srcPk = pkColumnFor(linkMapping.srcDatasetId, linkType.sourceObjectTypeId)
      const tgtPk = pkColumnFor(linkMapping.tgtDatasetId, linkType.targetObjectTypeId)
      if (!srcPk || !tgtPk) continue
      const tgtIndex = new Map<string, Record<string, unknown>[]>()
      for (const row of tgtRows) {
        const key = row[linkMapping.tgtKey]
        if (key === null || key === undefined) continue
        const list = tgtIndex.get(String(key)) ?? []
        list.push(row)
        tgtIndex.set(String(key), list)
      }
      for (const row of srcRows) {
        const key = row[linkMapping.srcKey]
        if (key === null || key === undefined) continue
        for (const target of tgtIndex.get(String(key)) ?? []) {
          pairs.push({ source: String(row[srcPk]), target: String(target[tgtPk]), row: { ...target, ...row } })
        }
      }
    }
    for (const pair of pairs) {
      if (!instanceKeys.has(`${linkType.sourceObjectTypeId}:${pair.source}`) || !instanceKeys.has(`${linkType.targetObjectTypeId}:${pair.target}`)) continue
      const properties: Record<string, unknown> = {}
      for (const [property, column] of Object.entries(linkMapping.fieldMapping)) {
        if (isHiddenMappingKey(property) || typeof column !== 'string') continue
        properties[property] = pair.row[column] ?? null
      }
      const source = instanceById.get(`${linkType.sourceObjectTypeId}:${pair.source}`)!
      const target = instanceById.get(`${linkType.targetObjectTypeId}:${pair.target}`)!
      links.push({
        id: `${linkType.id.replace(/^lt-/, 'lk-')}-${pad(links.filter((item) => item.linkTypeId === linkType.id).length + 1, 4)}`,
        linkTypeId: linkType.id,
        sourceObjectId: pair.source,
        targetObjectId: pair.target,
        properties,
        createdAt: isBefore(source.createdAt, target.createdAt) ? target.createdAt : source.createdAt,
      })
    }
  }
  return { instances, links }
}

// ---------- 动作参数与效果 ----------

/** 极简四则运算求值（只支持数字与 + - * / 括号），用于 `{{p.safety_stock * 2 - p.stock_qty}}` 这类模板。 */
function evaluateArithmetic(expression: string): number | null {
  const tokens = expression.match(/\d+(?:\.\d+)?|[-+*/()]/g)
  if (!tokens || tokens.join('') !== expression.replace(/\s+/g, '')) return null
  let index = 0
  const parseExpression = (): number => {
    let value = parseTerm()
    while (tokens[index] === '+' || tokens[index] === '-') {
      const op = tokens[index++]
      const right = parseTerm()
      value = op === '+' ? value + right : value - right
    }
    return value
  }
  const parseTerm = (): number => {
    let value = parseFactor()
    while (tokens[index] === '*' || tokens[index] === '/') {
      const op = tokens[index++]
      const right = parseFactor()
      value = op === '*' ? value * right : value / right
    }
    return value
  }
  const parseFactor = (): number => {
    const token = tokens[index++]
    if (token === '(') {
      const value = parseExpression()
      index += 1
      return value
    }
    if (token === '-') return -parseFactor()
    return Number(token)
  }
  const result = parseExpression()
  return Number.isFinite(result) ? result : null
}

/** 渲染哨兵动作参数：`{{alias.prop}}` 取命中实例的属性（含计算属性）。 */
export function renderActionParameters(
  bindings: Record<string, SentinelParameterBinding> | undefined,
  match: Record<string, string>,
  lookup: (instanceId: string) => ObjectInstance | undefined,
): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  const valueOf = (alias: string, prop: string): unknown => {
    const instance = match[alias] ? lookup(match[alias]) : undefined
    if (!instance) return null
    return instance.properties[prop] ?? instance.computed[prop] ?? null
  }
  for (const [name, binding] of Object.entries(bindings ?? {})) {
    if (typeof binding !== 'string') {
      result[name] = binding
      continue
    }
    const whole = binding.match(/^\{\{(.+)\}\}$/)
    if (whole && !whole[1].includes('}}')) {
      const substituted = whole[1].replace(/([a-z]\w*)\.([a-z_]\w*)/gi, (_, alias: string, prop: string) => String(valueOf(alias, prop) ?? 0))
      const numeric = evaluateArithmetic(substituted.trim())
      result[name] = numeric ?? substituted
      continue
    }
    result[name] = binding.replace(/\{\{\s*([a-z]\w*)\.([a-z_]\w*)\s*\}\}/gi, (_, alias: string, prop: string) => String(valueOf(alias, prop) ?? ''))
  }
  return result
}

/** 动作规则 → 预期效果（真实执行与试跑计划共用）。 */
export function actionEffects(
  action: OntologyAction,
  target: ObjectInstance | undefined,
  parameters: Record<string, unknown>,
  snapshot: Pick<MockSnapshot, 'objectTypes' | 'linkTypes'>,
): ActionEffect[] {
  const effects: ActionEffect[] = []
  const render = (template: string) => template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, key: string) =>
    String(parameters[key] ?? target?.properties[key] ?? target?.computed[key] ?? ''))
  for (const rule of action.rules) {
    if (!rule.enabled) continue
    const config = rule.config
    switch (config.type) {
      case 'update_property': {
        const newValue = config.valueSource === 'parameter'
          ? parameters[config.value] ?? null
          : config.valueSource === 'expression' && config.value === 'now()' ? new Date().toISOString() : config.value
        effects.push({
          type: 'update_property', description: `${config.targetProperty} → ${String(newValue)}`,
          targetObjectTypeId: action.objectTypeId, targetInstanceId: target?.id, property: config.targetProperty,
          oldValue: target?.properties[config.targetProperty] ?? null, newValue,
        })
        break
      }
      case 'create_object': {
        const objectType = snapshot.objectTypes.find((item) => item.id === config.targetObjectTypeId)
        effects.push({ type: 'create_object', description: `创建${objectType?.displayName ?? '对象'}`, targetObjectTypeId: config.targetObjectTypeId })
        break
      }
      case 'create_link':
      case 'delete_link': {
        const linkType: LinkType | undefined = snapshot.linkTypes.find((item) => item.id === config.linkTypeId)
        effects.push({ type: config.type, description: `${config.type === 'create_link' ? '建立' : '解除'}关系「${linkType?.displayName ?? config.linkTypeId}」`, linkTypeId: config.linkTypeId, targetInstanceId: target?.id })
        break
      }
      case 'webhook':
        effects.push({ type: 'webhook', description: `调用 ${config.method} ${config.url}` })
        break
      case 'notification':
        effects.push({ type: 'notification', description: `通知 ${config.recipientSource === 'parameter' ? String(parameters[config.recipient] ?? config.recipient) : config.recipient}：${render(config.messageTemplate)}` })
        break
      default:
        break
    }
  }
  return effects
}

/** 命中里与动作对象类型一致的别名对应的实例。 */
export function actionTargetId(sentinel: Sentinel, action: OntologyAction, match: Record<string, string>): string | undefined {
  const binding = sentinel.bindings.find((item) => item.objectTypeId === action.objectTypeId)
  return binding ? match[binding.alias] : undefined
}

// ---------- 事实流 ----------

function factSourceOf(instance: ObjectInstance): string {
  if (instance.source === 'pipeline') return 'pipeline'
  if (instance.source === 'action') return 'action://manual'
  return 'user://data.admin'
}

export function generateFacts(ontologyKey: string, snapshot: MockSnapshot, instances: ObjectInstance[], links: LinkInstance[], now: Date): InstanceFact[] {
  const random = createRandom(`${ontologyKey}-facts`)
  const facts: InstanceFact[] = []
  let seq = 0
  const nextId = () => `fact-${ontologyKey}-${pad(++seq, 6)}`
  const typeById = new Map(snapshot.objectTypes.map((item) => [item.id, item]))
  for (const instance of instances) {
    const objectType = typeById.get(instance.objectTypeId)
    if (!objectType) continue
    const source = factSourceOf(instance)
    facts.push({ id: nextId(), instanceId: instance.id, propertyName: '__exists__', value: true, present: true, kind: 'object', source, recordedAt: instance.createdAt })
    const initial = new Map<string, string>()
    for (const property of objectType.properties) {
      if (property.source === 'computed' || !(property.name in instance.properties)) continue
      const options = property.validation?.enum
      const changed = instance.updatedAt !== instance.createdAt && options && options.length > 1 && random.chance(0.7)
      const value = changed ? random.pick(options.filter((item) => item !== instance.properties[property.name])) : instance.properties[property.name]
      const id = nextId()
      initial.set(property.name, id)
      facts.push({ id, instanceId: instance.id, propertyName: property.name, value, present: value !== null, kind: 'property', source, recordedAt: instance.createdAt })
      if (changed) {
        facts.push({
          id: nextId(), instanceId: instance.id, propertyName: property.name, value: instance.properties[property.name], present: true,
          kind: 'property', source, supersedesId: id, recordedAt: instance.updatedAt,
        })
      }
    }
    for (const property of objectType.properties) {
      if (property.source !== 'computed' || !property.functionId) continue
      facts.push({
        id: nextId(), instanceId: instance.id, propertyName: property.name, value: instance.computed[property.name] ?? null, present: true,
        kind: 'derived', source: `fn:${property.functionId}`, derivedFrom: [...initial.values()].slice(0, 3), recordedAt: instance.updatedAt,
      })
    }
  }
  const linkTypeById = new Map(snapshot.linkTypes.map((item) => [item.id, item]))
  for (const link of links) {
    facts.push({
      id: nextId(), instanceId: link.sourceObjectId, propertyName: `link:${linkTypeById.get(link.linkTypeId)?.name ?? link.linkTypeId}`,
      value: { linkId: link.id, targetObjectId: link.targetObjectId }, present: true, kind: 'link', source: 'pipeline', recordedAt: link.createdAt,
    })
  }
  for (const item of snapshot.sentinels.slice(0, 2)) {
    for (let index = 0; index < 3; index += 1) {
      facts.push({
        id: nextId(), instanceId: `sentinel:${item.id}`, propertyName: 'matches', value: { empty: index % 2 === 0 }, present: true,
        kind: 'absence', source: `sentinel://${item.id}`, recordedAt: daysAgo(now, random.float(0.1, 6, 3)),
      })
    }
  }
  return facts
}

// ---------- 哨兵触发与动作执行历史 ----------

export interface ReleaseWindow {
  id: string
  number: string
  publishedAt: string
  snapshot: MockSnapshot
}

export interface PendingSeed {
  sentinelId: string
  ageHours: number
  match: Record<string, string>
}

interface HistoryOptions {
  ontologyKey: string
  now: Date
  releases: ReleaseWindow[]
  instances: ObjectInstance[]
  /** 各动作的人工批准率。 */
  approvalRates: Record<string, number>
  /** 每天的人工手动执行（L2 动作）次数上限。 */
  manualRunsPerDay: number
  pending: PendingSeed[]
}

const APPROVERS = ['admin', 'zhang.wei', 'li.na', 'wang.lei']
const REJECT_REASONS = ['产线正在换型，暂缓执行', '已人工处理，无需重复', '读数抖动，复核后不属实', '库存在途，本周到货']
const FAILURE_MESSAGES = ['MES 接口返回 503，指令未下发', '目标实例已被其他动作修改（版本冲突）', '通知渠道限流，稍后重试']

/** 按天生成近 92 天的哨兵触发与动作日志；最后追加种子声明的待审批。 */
export function generateHistory(options: HistoryOptions): { firings: SentinelFiring[]; logs: ActionExecutionLog[] } {
  const random = createRandom(`${options.ontologyKey}-history`)
  const firings: SentinelFiring[] = []
  const logs: ActionExecutionLog[] = []
  const byType = new Map<string, ObjectInstance[]>()
  for (const instance of options.instances) {
    const list = byType.get(instance.objectTypeId) ?? []
    list.push(instance)
    byType.set(instance.objectTypeId, list)
  }
  const byId = new Map(options.instances.map((item) => [item.id, item]))
  let firingSeq = 0
  let logSeq = 0
  const nextFiringId = () => `firing-${options.ontologyKey}-${pad(++firingSeq, 5)}`
  const nextLogId = () => `log-${options.ontologyKey}-${pad(++logSeq, 5)}`
  const nowIso = options.now.toISOString()

  const releaseAt = (iso: string) => [...options.releases].reverse().find((release) => !isBefore(iso, release.publishedAt))

  const randomMatch = (sentinel: Sentinel, rng: Random): Record<string, string> | null => {
    const match: Record<string, string> = {}
    for (const binding of sentinel.bindings) {
      const pool = byType.get(binding.objectTypeId)
      if (!pool?.length) return null
      match[binding.alias] = rng.pick(pool).id
    }
    return match
  }

  const runAction = (
    release: ReleaseWindow, sentinel: Sentinel, action: OntologyAction, match: Record<string, string>, at: string, forcePending: boolean,
  ): { logId: string; status: string } => {
    const targetId = actionTargetId(sentinel, action, match)
    const target = targetId ? byId.get(targetId) : undefined
    const parameters = renderActionParameters(sentinel.actionParameters?.[action.id], match, (id) => byId.get(id))
    const base: ActionExecutionLog = {
      id: nextLogId(),
      actionId: action.id,
      actionName: action.displayName,
      objectTypeId: action.objectTypeId,
      objectInstanceId: targetId,
      parameters,
      status: 'pending',
      executedAt: at,
      durationMs: random.int(40, 900),
      triggerSource: `sentinel:${sentinel.id}`,
      actorId: null,
      ontologyVersion: release.number,
      ontologyReleaseId: release.id,
      effects: actionEffects(action, target, parameters, release.snapshot),
    }
    if (!action.requiresApproval) {
      const failed = random.chance(0.06)
      logs.push({ ...base, status: failed ? 'failed' : 'success', errorMessage: failed ? random.pick(FAILURE_MESSAGES) : undefined })
      return { logId: base.id, status: failed ? 'failed' : 'success' }
    }
    if (forcePending) {
      logs.push({ ...base, pendingApproval: true })
      return { logId: base.id, status: 'pending' }
    }
    const decidedAt = addHours(at, random.float(0.2, 8, 2))
    const approved = random.chance(options.approvalRates[action.id] ?? 0.8)
    const decision: ActionExecutionLog = {
      ...base,
      status: approved ? 'approved' : 'rejected',
      pendingApproval: false,
      decidedBy: random.pick(APPROVERS),
      decidedAt: isBefore(decidedAt, nowIso) ? decidedAt : nowIso,
      decisionReason: approved ? null : random.pick(REJECT_REASONS),
    }
    logs.push(decision)
    if (approved) {
      const failed = random.chance(0.05)
      const execution: ActionExecutionLog = {
        ...base,
        id: nextLogId(),
        status: failed ? 'failed' : 'success',
        executedAt: decision.decidedAt!,
        actorId: decision.decidedBy,
        relatedLogId: decision.id,
        errorMessage: failed ? random.pick(FAILURE_MESSAGES) : undefined,
      }
      decision.relatedLogId = execution.id
      logs.push(execution)
    }
    return { logId: base.id, status: decision.status }
  }

  for (let day = 91; day >= 0; day -= 1) {
    const dayStart = new Date(Date.UTC(options.now.getUTCFullYear(), options.now.getUTCMonth(), options.now.getUTCDate() - day))
    const maxHours = day === 0 ? Math.max(0.5, (options.now.getTime() - dayStart.getTime()) / 3600000 - 0.5) : 23.9
    const pickTime = () => new Date(dayStart.getTime() + random.float(0, maxHours, 3) * 3600000).toISOString()
    const probe = pickTime()
    const release = releaseAt(probe)
    if (!release) continue
    for (const sentinel of release.snapshot.sentinels) {
      if (!sentinel.enabled) continue
      if (random.chance(0.4)) {
        firings.push({
          id: nextFiringId(), sentinelId: sentinel.id, sentinelName: sentinel.displayName, triggerSource: sentinel.onSchedule ? 'schedule' : 'on_change',
          status: random.chance(0.5) ? 'no_match' : 'no_change', matchCount: 0, matches: [], entered: [], left: [], actionResults: [],
          durationMs: random.int(8, 120), ontologyVersion: release.number, ontologyReleaseId: release.id, createdAt: pickTime(),
        })
      }
      const events = random.int(0, 2)
      for (let index = 0; index < events; index += 1) {
        const at = pickTime()
        const match = randomMatch(sentinel, random)
        if (!match) continue
        const primary = match[sentinel.primaryAlias ?? sentinel.bindings[0].alias]
        const firing: SentinelFiring = {
          id: nextFiringId(), sentinelId: sentinel.id, sentinelName: sentinel.displayName, triggerSource: sentinel.onSchedule ? 'schedule' : 'on_change',
          status: 'fired', matchCount: 1, matches: [match], entered: [primary], left: [], actionResults: [],
          durationMs: random.int(15, 400), ontologyVersion: release.number, ontologyReleaseId: release.id, createdAt: at,
        }
        if (sentinel.muted) {
          firing.status = 'muted'
        } else if (random.chance(0.04)) {
          firing.status = 'error'
          firing.error = `条件求值失败：${sentinel.condition ?? ''} 中的属性缺失`
        } else {
          for (const actionId of sentinel.actionIds) {
            const action = release.snapshot.actions.find((item) => item.id === actionId)
            if (!action) continue
            const result = runAction(release, sentinel, action, match, at, false)
            firing.actionResults.push({ actionId, logId: result.logId, status: result.status })
            if (action.requiresApproval) firing.status = 'pending'
          }
        }
        firings.push(firing)
      }
    }
    // 人工在页面上手动执行的 L2 动作。
    const manualActions = release.snapshot.actions.filter((item) => !item.requiresApproval)
    for (let index = 0; index < random.int(0, options.manualRunsPerDay); index += 1) {
      if (!manualActions.length) break
      const action = random.pick(manualActions)
      const target = byType.get(action.objectTypeId)?.length ? random.pick(byType.get(action.objectTypeId)!) : undefined
      const parameters = Object.fromEntries(action.parameters.map((item) => [item.name, typeof item.options?.[0] === 'string' ? item.options[0] : item.type === 'number' ? 1 : '已现场处理']))
      const failed = random.chance(0.05)
      logs.push({
        id: nextLogId(), actionId: action.id, actionName: action.displayName, objectTypeId: action.objectTypeId, objectInstanceId: target?.id,
        parameters, status: failed ? 'failed' : 'success', executedAt: pickTime(), durationMs: random.int(30, 600),
        triggerSource: 'manual', actorId: random.pick(APPROVERS), ontologyVersion: release.number, ontologyReleaseId: release.id,
        effects: actionEffects(action, target, parameters, release.snapshot), errorMessage: failed ? random.pick(FAILURE_MESSAGES) : undefined,
      })
    }
  }

  const current = options.releases[options.releases.length - 1]
  for (const seed of options.pending) {
    const sentinel = current?.snapshot.sentinels.find((item) => item.id === seed.sentinelId)
    if (!current || !sentinel) continue
    const at = addHours(nowIso, -seed.ageHours)
    const primary = seed.match[sentinel.primaryAlias ?? sentinel.bindings[0].alias]
    const firing: SentinelFiring = {
      id: nextFiringId(), sentinelId: sentinel.id, sentinelName: sentinel.displayName, triggerSource: sentinel.onSchedule ? 'schedule' : 'on_change',
      status: 'pending', matchCount: 1, matches: [seed.match], entered: [primary], left: [], actionResults: [],
      durationMs: random.int(15, 400), ontologyVersion: current.number, ontologyReleaseId: current.id, createdAt: at,
    }
    for (const actionId of sentinel.actionIds) {
      const action = current.snapshot.actions.find((item) => item.id === actionId)
      if (!action) continue
      const result = runAction(current, sentinel, action, seed.match, at, true)
      firing.actionResults.push({ actionId, logId: result.logId, status: result.status })
    }
    firings.push(firing)
  }

  const byTimeDesc = <T extends { createdAt?: string; executedAt?: string }>(a: T, b: T) =>
    String(b.createdAt ?? b.executedAt).localeCompare(String(a.createdAt ?? a.executedAt))
  firings.sort(byTimeDesc)
  logs.sort(byTimeDesc)
  return { firings, logs }
}
