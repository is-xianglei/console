// 前端结构校验：保存前把建模问题暴露出来。搬自 OpenOntology utils/schemaLint.ts。

import type { GraphStructure, ElementKind } from './model'

export type LintSeverity = 'error' | 'warning'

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

  const named: Array<[ElementKind, Array<{ id: string; name: string; displayName: string }>, string]> = [
    ['object', structure.objectTypes, '对象'],
    ['link', structure.linkTypes, '关系'],
    ['action', structure.actions, '动作'],
    ['function', structure.functions, '函数'],
  ]
  for (const [kind, items, label] of named) {
    for (const item of items) {
      if (!item.name.trim()) push('error', kind, item.id, item.displayName || item.id, `${label}名称为空`)
    }
    for (const [name, group] of duplicates(items, (item) => item.name)) {
      for (const item of group) push('error', kind, item.id, item.displayName || name, `${label}名称「${name}」重复`)
    }
  }

  for (const item of structure.objectTypes) {
    const label = item.displayName || item.name
    if (!item.properties.length) push('warning', 'object', item.id, label, '没有任何属性')
    else if (!item.primaryKey) push('error', 'object', item.id, label, '未设置主键')
    else if (!item.properties.some((property) => property.name === item.primaryKey)) {
      push('error', 'object', item.id, label, `主键「${item.primaryKey}」不在属性列表中`)
    }
    for (const [name] of duplicates(item.properties, (property) => property.name)) {
      push('error', 'object', item.id, label, `属性名「${name}」重复`)
    }
    for (const property of item.properties) {
      if (property.source !== 'computed') continue
      if (!property.functionId) push('error', 'object', item.id, label, `计算属性「${property.name}」未绑定函数`)
      else if (!functions.has(property.functionId)) push('error', 'object', item.id, label, `计算属性「${property.name}」绑定的函数不存在`)
      else if (!functions.get(property.functionId)?.enabled) push('warning', 'object', item.id, label, `计算属性「${property.name}」绑定的函数已停用`)
    }
  }

  for (const item of structure.linkTypes) {
    const label = item.displayName || item.name
    if (!objectIds.has(item.sourceObjectTypeId)) push('error', 'link', item.id, label, '源对象不存在')
    if (!objectIds.has(item.targetObjectTypeId)) push('error', 'link', item.id, label, '目标对象不存在')
  }

  for (const item of structure.actions) {
    const label = item.displayName || item.name
    if (!objectIds.has(item.objectTypeId)) push('error', 'action', item.id, label, '绑定的对象不存在')
    if (item.validationFunctionId && !functions.has(item.validationFunctionId)) push('error', 'action', item.id, label, '校验函数不存在')
    for (const [name] of duplicates(item.parameters, (parameter) => parameter.name)) {
      push('error', 'action', item.id, label, `参数名「${name}」重复`)
    }
    for (const rule of item.rules) {
      if (!rule.enabled) continue
      const config = rule.config as unknown as Record<string, unknown>
      const ruleName = rule.name || rule.type
      if (typeof config.targetObjectTypeId === 'string' && config.targetObjectTypeId && !objectIds.has(config.targetObjectTypeId)) {
        push('warning', 'action', item.id, label, `规则「${ruleName}」引用的对象不存在`)
      }
      if (typeof config.linkTypeId === 'string' && config.linkTypeId && !linkIds.has(config.linkTypeId)) {
        push('warning', 'action', item.id, label, `规则「${ruleName}」引用的关系不存在`)
      }
      if (typeof config.functionId === 'string' && config.functionId && !functions.has(config.functionId)) {
        push('warning', 'action', item.id, label, `规则「${ruleName}」引用的函数不存在`)
      }
    }
  }

  for (const item of structure.functions) {
    const label = item.displayName || item.name
    if (item.functionType !== 'action_validation' && item.targetObjectTypeId && !objectIds.has(item.targetObjectTypeId)) {
      push('warning', 'function', item.id, label, '绑定的对象不存在')
    }
    if (item.functionType === 'action_validation' && item.targetActionId && !actionIds.has(item.targetActionId)) {
      push('warning', 'function', item.id, label, '绑定的动作不存在')
    }
    if (item.enabled && !item.body.trim()) push('warning', 'function', item.id, label, '函数体为空')
  }

  // 错误排在警告前面，同级保持发现顺序
  return issues
    .map((issue, index) => ({ issue, index }))
    .sort((a, b) => (a.issue.severity === b.issue.severity ? a.index - b.index : a.issue.severity === 'error' ? -1 : 1))
    .map(({ issue }) => issue)
}
