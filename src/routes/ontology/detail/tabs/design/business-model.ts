// 业务模型弹窗的目录与详情行（照 OpenOntology BusinessModelDialog 的 detailRows），纯函数。
import type { BusinessCanvas } from '@/interfaces/ontology/model'

export type BusinessModelKey = keyof BusinessCanvas

export interface BusinessModelSection {
  key: BusinessModelKey
  label: string
  icon: string
}

export const BUSINESS_MODEL_SECTIONS: BusinessModelSection[] = [
  { key: 'objects', label: '对象模型', icon: 'i-lucide-box' },
  { key: 'actors', label: '主体模型', icon: 'i-lucide-users' },
  { key: 'behaviors', label: '行为模型', icon: 'i-lucide-play' },
  { key: 'events', label: '事件模型', icon: 'i-lucide-zap' },
  { key: 'rules', label: '规则模型', icon: 'i-lucide-scale' },
  { key: 'processes', label: '流程模型', icon: 'i-lucide-git-branch' },
  { key: 'scenarios', label: '场景模型', icon: 'i-lucide-map' },
]

export type BusinessElement = BusinessCanvas[BusinessModelKey][number]

export interface BusinessCatalogGroup {
  section: BusinessModelSection
  elements: BusinessElement[]
}

/** 只列有内容的类别，顺序固定为七类的定义顺序。 */
export function businessCatalog(canvas: BusinessCanvas | null | undefined): BusinessCatalogGroup[] {
  if (!canvas) return []
  return BUSINESS_MODEL_SECTIONS
    .map((section) => ({ section, elements: (canvas[section.key] ?? []) as BusinessElement[] }))
    .filter((group) => group.elements.length > 0)
}

export function businessElementName(element: BusinessElement): string {
  return element.display_name || element.name
}

export interface BusinessDetailRow {
  label: string
  value: string
}

const ACTOR_KIND: Record<string, string> = { person: '人员', org: '组织', system: '系统', role: '角色' }
const RULE_KIND: Record<string, string> = { constraint: '约束', validation: '校验', derivation: '派生', approval: '审批', alert: '告警' }

/** 每类模型挑最有辨识度的字段；空值的行跳过。 */
export function businessDetailRows(canvas: BusinessCanvas, key: BusinessModelKey, id: string): BusinessDetailRow[] {
  const rows: BusinessDetailRow[] = []
  const push = (label: string, value: string | undefined | null) => {
    if (value && value.trim()) rows.push({ label, value })
  }
  switch (key) {
    case 'objects': {
      const element = canvas.objects.find((item) => item.id === id)
      if (!element) break
      push('主键', element.key_attribute)
      push('属性', element.attributes.map((item) => item.display_name || item.name).filter(Boolean).join('、'))
      push('关系', element.relations.map((item) => item.display_name || item.name || item.target).filter(Boolean).join('、'))
      break
    }
    case 'actors': {
      const element = canvas.actors.find((item) => item.id === id)
      if (!element) break
      push('主体类型', ACTOR_KIND[element.kind] ?? element.kind)
      push('职责', element.responsibilities.join('、'))
      push('主键', element.key_attribute)
      break
    }
    case 'behaviors': {
      const element = canvas.behaviors.find((item) => item.id === id)
      if (!element) break
      push('触发条件', element.trigger)
      push('执行主体', element.actor)
      push('作用对象', element.object)
      push('业务结果', element.outcome)
      push('执行约束', element.constraints.join('、'))
      push('审批要求', element.needs_approval ? '执行前需要审批' : '无需审批')
      break
    }
    case 'events': {
      const element = canvas.events.find((item) => item.id === id)
      if (!element) break
      push('事件来源', element.source)
      push('事件载荷', element.payload.join('、'))
      push('后续影响', element.consequences.join('、'))
      break
    }
    case 'rules': {
      const element = canvas.rules.find((item) => item.id === id)
      if (!element) break
      push('规则类型', RULE_KIND[element.kind] ?? element.kind)
      push('作用对象', element.applies_to)
      push('规则原文', element.statement)
      push('不满足时', element.error_message)
      break
    }
    case 'processes': {
      const element = canvas.processes.find((item) => item.id === id)
      if (!element) break
      push('业务目标', element.goal)
      push('触发条件', element.trigger)
      push('流程步骤', [...element.steps].sort((a, b) => a.seq - b.seq).map((step) => step.name).filter(Boolean).join(' → '))
      push('条件分支', element.branches.map((item) => item.condition).filter(Boolean).join('；'))
      push('产出度量', element.metrics.map((item) => item.display_name || item.name).filter(Boolean).join('、'))
      push('预期结果', element.expected_outcome)
      break
    }
    case 'scenarios': {
      const element = canvas.scenarios.find((item) => item.id === id)
      if (!element) break
      push('业务目标', element.goal)
      push('所属流程', element.process_ref)
      push('参与主体', element.actors.join('、'))
      push('涉及对象', element.objects.join('、'))
      push('包含行为', element.behaviors.join('、'))
      push('流程步骤', element.steps.join(' → '))
      push('条件分支', element.branches.map((item) => item.condition).filter(Boolean).join('；'))
      push('预期结果', element.expected_outcome)
      break
    }
  }
  return rows
}
