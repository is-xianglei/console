import type { BusinessCanvas, CanvasElement, CanvasKind } from '@/interfaces/ontology/exploration'

export const MODEL_KINDS: CanvasKind[] = ['objects', 'actors', 'behaviors', 'events', 'rules', 'processes', 'scenarios']

export const MODEL_INFO: Record<CanvasKind, { label: string; icon: string; purpose: string; reading: string }> = {
  objects: { label: '对象模型', icon: 'i-lucide-box', purpose: '定义业务中需要被持续识别、记录和关联的实体。', reading: '先看主键如何识别对象，再看属性如何描述对象，最后看它与哪些对象发生关系。' },
  actors: { label: '主体模型', icon: 'i-lucide-users', purpose: '定义谁在业务中承担责任、作出决策或操作系统。', reading: '先确认主体身份，再确认职责边界，以及主体参与的业务行为。' },
  behaviors: { label: '行为模型', icon: 'i-lucide-play', purpose: '定义业务变化是如何被触发和执行的。', reading: '沿着触发条件、执行主体、作用对象和业务结果阅读。' },
  events: { label: '事件模型', icon: 'i-lucide-zap', purpose: '定义值得被记录、响应或继续驱动流程的业务事实。', reading: '先看事件来源，再看事实载荷及后续影响。' },
  rules: { label: '规则模型', icon: 'i-lucide-scale', purpose: '定义业务约束、判断、审批、派生或告警的执行口径。', reading: '先看规则作用于谁，再看判定表达与执行结果。' },
  processes: { label: '流程模型', icon: 'i-lucide-workflow', purpose: '定义业务的有序步骤、条件分支和产出度量。', reading: '沿步骤查看执行主体与行为，再核对分支和度量口径。' },
  scenarios: { label: '场景模型', icon: 'i-lucide-map', purpose: '定义特定业务情境中的目标、路径与预期结果。', reading: '从业务目标出发，顺着主流程和条件分支走到预期结果。' },
}

export interface ModelHit { kind: CanvasKind; element: CanvasElement }
export interface ModelReference { name: string; preferred?: CanvasKind }

const normalize = (value?: string | null) => value?.trim().toLowerCase() ?? ''
export const modelLabel = (element: CanvasElement) => element.display_name || element.name

export function resolveModel(canvas: BusinessCanvas, name: string, preferred?: CanvasKind): ModelHit | null {
  const key = normalize(name)
  if (!key) return null
  const hits = MODEL_KINDS.flatMap((kind) => canvas[kind]
    .filter((element) => [element.name, element.display_name].some((value) => normalize(value) === key))
    .map((element) => ({ kind, element })))
  const preferredHits = preferred ? hits.filter((hit) => hit.kind === preferred) : []
  const candidates = preferred ? preferredHits : hits
  return candidates.length === 1 ? candidates[0]! : null
}

export function relatedModels(kind: CanvasKind, item: CanvasElement, canvas: BusinessCanvas): ModelReference[] {
  const refs: ModelReference[] = []
  const add = (name?: string | null, preferred?: CanvasKind) => {
    if (!name?.trim() || [item.name, item.display_name].some((value) => normalize(value) === normalize(name))) return
    if (!refs.some((ref) => normalize(ref.name) === normalize(name) && ref.preferred === preferred)) refs.push({ name, preferred })
  }
  const matches = (value?: string) => [item.name, item.display_name].some((name) => normalize(name) === normalize(value) && normalize(value))
  if (kind === 'objects') {
    item.relations?.forEach((relation) => add(relation.target, 'objects'))
    canvas.behaviors.filter((behavior) => matches(behavior.object)).forEach((behavior) => add(behavior.name, 'behaviors'))
    canvas.rules.filter((rule) => matches(rule.applies_to)).forEach((rule) => add(rule.name, 'rules'))
  } else if (kind === 'actors') {
    canvas.behaviors.filter((behavior) => matches(behavior.actor)).forEach((behavior) => add(behavior.name, 'behaviors'))
  } else if (kind === 'behaviors') {
    add(item.actor, 'actors')
    add(item.object, 'objects')
    canvas.events.filter((event) => matches(event.source)).forEach((event) => add(event.name, 'events'))
  } else if (kind === 'events') add(item.source, 'behaviors')
  else if (kind === 'rules') add(item.applies_to)
  else if (kind === 'processes') {
    item.objects?.forEach((name) => add(name, 'objects'))
    item.steps?.forEach((step) => {
      if (typeof step !== 'object') return
      add(step.actor, 'actors')
      add(step.behavior, 'behaviors')
    })
    item.metrics?.forEach((metric) => {
      if (typeof metric === 'object') metric.source_objects?.forEach((name) => add(name, 'objects'))
    })
  } else {
    add(item.process_ref, 'processes')
    item.actors?.forEach((name) => add(name, 'actors'))
    item.objects?.forEach((name) => add(name, 'objects'))
    item.behaviors?.forEach((name) => add(name, 'behaviors'))
  }
  return refs
}

export function structureGaps(kind: CanvasKind, item: CanvasElement, canvas: BusinessCanvas): string[] {
  const gaps: string[] = []
  const missing = (value: unknown, text: string) => { if (!value) gaps.push(text) }
  if (kind === 'objects' || kind === 'actors' && ['person', 'org'].includes(item.kind ?? '')) {
    missing(item.key_attribute?.trim(), '缺少业务主键')
    missing(item.attributes?.length, '缺少属性定义')
    if (item.key_attribute && !item.attributes?.some((attribute) => attribute.name === item.key_attribute)) gaps.push('主键尚未在属性中定义')
  }
  if (kind === 'actors') missing(item.responsibilities?.length, '缺少职责定义')
  if (kind === 'behaviors') {
    missing(item.trigger?.trim(), '缺少触发条件')
    missing(item.actor?.trim(), '缺少执行主体')
    missing(item.object?.trim(), '缺少作用对象')
    missing(item.outcome?.trim(), '缺少业务结果')
  }
  if (kind === 'events') {
    missing(item.source?.trim(), '缺少事件来源')
    missing(item.consequences?.length, '缺少后续影响')
  }
  if (kind === 'rules') {
    missing(item.applies_to?.trim(), '缺少作用对象')
    missing(item.statement?.trim(), '缺少规则陈述')
  }
  if (kind === 'processes' || kind === 'scenarios') {
    missing(item.goal?.trim(), '缺少业务目标')
    missing(item.steps?.length, '缺少流程步骤')
    missing(item.expected_outcome?.trim(), '缺少预期结果')
  }
  if (item.relations?.some((relation) => !relation.cardinality?.trim())) gaps.push('部分关系缺少基数')
  if (item.relations?.some((relation) => !resolveModel(canvas, relation.target, 'objects'))) gaps.push('部分关系目标尚未明确')
  return gaps
}
