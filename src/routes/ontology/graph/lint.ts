// 前端结构校验：保存前把建模问题暴露出来。搬自 OpenOntology utils/schemaLint.ts。
// 和参考的两处不同：多查「名称为空」（后端保存会拒）；主键只按属性名匹配（后端门禁只认属性名）。

import type { GraphStructure, ElementKind } from './model'

export type LintSeverity = 'error' | 'warning'

const VALID_CARDINALITIES = new Set(['one-to-one', 'one-to-many', 'many-to-one', 'many-to-many'])

export interface LintIssue {
  id: string
  severity: LintSeverity
  message: string
  targetKind: ElementKind
  targetId: string
  targetLabel: string
}

function duplicates<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const value = key(item).trim()
    if (!value) continue
    const group = groups.get(value)
    if (group) group.push(item)
    else groups.set(value, [item])
  }
  for (const [value, group] of groups) if (group.length < 2) groups.delete(value)
  return groups
}

export function lintStructure(structure: GraphStructure): LintIssue[] {
  const issues: LintIssue[] = []
  const push = (severity: LintSeverity, targetKind: ElementKind, targetId: string, targetLabel: string, message: string) => {
    issues.push({ id: `lint-${issues.length}`, severity, targetKind, targetId, targetLabel, message })
  }
  const objectIds = new Set(structure.objectTypes.map((item) => item.id))
  const linkIds = new Set(structure.linkTypes.map((item) => item.id))
  const actionIds = new Set(structure.actions.map((item) => item.id))
  const functions = new Map(structure.functions.map((item) => [item.id, item]))

  const named: Array<[ElementKind, Array<{ id: string; name: string; display_name: string }>, string]> = [
    ['object', structure.objectTypes, '对象'],
    ['link', structure.linkTypes, '关系'],
    ['action', structure.actions, '动作'],
    ['function', structure.functions, '函数'],
  ]
  for (const [kind, items, label] of named) {
    for (const item of items) {
      if (!item.name.trim()) push('error', kind, item.id, item.display_name || item.id, `${label}名称为空`)
    }
    for (const [name, group] of duplicates(items, (item) => item.name)) {
      for (const item of group) push('error', kind, item.id, item.display_name || name, `${label}名称 "${name}" 重复（共 ${group.length} 个）`)
    }
  }

  for (const item of structure.objectTypes) {
    const label = item.display_name || item.name
    if (!item.properties.length) push('warning', 'object', item.id, label, '没有任何属性')
    else if (!item.primary_key) push('warning', 'object', item.id, label, '未设置主键')
    else if (!item.properties.some((property) => property.name === item.primary_key)) {
      push('error', 'object', item.id, label, `主键 "${item.primary_key}" 不在属性列表中`)
    }
    for (const [name] of duplicates(item.properties, (property) => property.name)) {
      push('error', 'object', item.id, label, `属性名 "${name}" 重复`)
    }
    for (const property of item.properties) {
      if (property.source !== 'computed') continue
      if (!property.function_id) push('error', 'object', item.id, label, `计算属性 "${property.name}" 未绑定函数`)
      else if (!functions.has(property.function_id)) push('error', 'object', item.id, label, `计算属性 "${property.name}" 绑定的函数已不存在`)
      else if (!functions.get(property.function_id)?.enabled) {
        const fn = functions.get(property.function_id)
        push('warning', 'object', item.id, label, `计算属性 "${property.name}" 绑定的函数 "${fn?.display_name || fn?.name}" 已禁用`)
      }
    }
  }

  for (const item of structure.linkTypes) {
    const label = item.display_name || item.name
    if (!objectIds.has(item.source_object_type_id)) push('error', 'link', item.id, label, '源对象已不存在')
    if (!objectIds.has(item.target_object_type_id)) push('error', 'link', item.id, label, '目标对象已不存在')
    if (!VALID_CARDINALITIES.has(item.cardinality)) push('error', 'link', item.id, label, `基数 "${item.cardinality}" 非法`)
  }

  for (const item of structure.actions) {
    const label = item.display_name || item.name
    if (!objectIds.has(item.object_type_id)) push('error', 'action', item.id, label, '绑定的对象已不存在')
    if (item.validation_function_id && !functions.has(item.validation_function_id)) push('error', 'action', item.id, label, '绑定的校验函数已不存在')
    for (const rule of item.rules) {
      if (!rule.enabled) continue
      const config = rule.config as unknown as Record<string, unknown>
      const ruleName = rule.name || rule.type
      if (typeof config.target_object_type_id === 'string' && config.target_object_type_id && !objectIds.has(config.target_object_type_id)) {
        push('warning', 'action', item.id, label, `规则 "${ruleName}" 引用的对象已不存在`)
      }
      if (typeof config.link_type_id === 'string' && config.link_type_id && !linkIds.has(config.link_type_id)) {
        push('warning', 'action', item.id, label, `规则 "${ruleName}" 引用的关系已不存在`)
      }
      if (typeof config.function_id === 'string' && config.function_id && !functions.has(config.function_id)) {
        push('warning', 'action', item.id, label, `规则 "${ruleName}" 引用的函数已不存在`)
      }
    }
  }

  for (const item of structure.functions) {
    const label = item.display_name || item.name
    if (item.target_object_type_id && !objectIds.has(item.target_object_type_id)) {
      push('warning', 'function', item.id, label, '绑定的对象已不存在')
    }
    if (item.function_type === 'action_validation' && item.target_action_id && !actionIds.has(item.target_action_id)) {
      push('warning', 'function', item.id, label, '绑定的动作已不存在')
    }
    if (item.enabled && !item.body.trim()) push('warning', 'function', item.id, label, '函数体为空')
  }

  // 错误排在警告前面，同级保持发现顺序
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => (a.issue.severity === b.issue.severity ? a.index - b.index : a.issue.severity === 'error' ? -1 : 1))
    .map(({ issue }) => issue)
}
