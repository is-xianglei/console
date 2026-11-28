// 快照裁剪与画布布局：用同一份完整结构派生出历史版本与草稿版本。

import type { CanvasLayout } from '@/interfaces/ontology/model'
import type { MockSnapshot } from './types'

export interface TrimOptions {
  objectTypes: string[]
  excludeLinkTypes?: string[]
  excludeActions?: string[]
  excludeFunctions?: string[]
  excludeSentinels?: string[]
}

/** 只保留指定对象类型，并级联去掉引用了被删对象类型的关系、动作、函数、哨兵与映射。 */
export function trimSnapshot(base: MockSnapshot, options: TrimOptions): MockSnapshot {
  const snapshot = structuredClone(base)
  const objectIds = new Set(options.objectTypes)
  const objectTypes = snapshot.objectTypes.filter((item) => objectIds.has(item.id))
  const linkTypes = snapshot.linkTypes.filter((item) =>
    objectIds.has(item.sourceObjectTypeId)
    && objectIds.has(item.targetObjectTypeId)
    && !options.excludeLinkTypes?.includes(item.id))
  const linkIds = new Set(linkTypes.map((item) => item.id))
  const actions = snapshot.actions
    .filter((item) => objectIds.has(item.objectTypeId) && !options.excludeActions?.includes(item.id))
    .map((item) => ({
      ...item,
      rules: item.rules.filter((rule) => {
        const config = rule.config
        if (config.type === 'create_link' || config.type === 'delete_link') return linkIds.has(config.linkTypeId)
        if (config.type === 'create_object') return objectIds.has(config.targetObjectTypeId)
        return true
      }),
    }))
  const actionIds = new Set(actions.map((item) => item.id))
  const functions = snapshot.functions.filter((item) => {
    if (options.excludeFunctions?.includes(item.id)) return false
    if (item.targetObjectTypeId && !objectIds.has(item.targetObjectTypeId)) return false
    if (item.targetActionId && !actionIds.has(item.targetActionId)) return false
    return true
  })
  const functionIds = new Set(functions.map((item) => item.id))
  for (const action of actions) {
    if (action.validationFunctionId && !functionIds.has(action.validationFunctionId)) delete action.validationFunctionId
  }
  const sentinels = snapshot.sentinels
    .filter((item) => !options.excludeSentinels?.includes(item.id))
    .filter((item) => item.bindings.every((binding) => objectIds.has(binding.objectTypeId)))
    .filter((item) => item.links.every((link) => linkIds.has(link.linkTypeId)))
    .map((item) => ({ ...item, actionIds: item.actionIds.filter((id) => actionIds.has(id)) }))
  const mappings = snapshot.mappings.filter((item) => !item.targetObjectTypeId || objectIds.has(item.targetObjectTypeId))
  const linkMappings = snapshot.linkMappings.filter((item) => !item.linkTypeId || linkIds.has(item.linkTypeId))
  return { objectTypes, linkTypes, actions, functions, sentinels, mappings, linkMappings }
}

/** 对象类型按 4 列网格排布，键为 `l1:<objectTypeId>`。 */
export function gridLayout(snapshot: MockSnapshot): CanvasLayout {
  const layout: CanvasLayout = {}
  snapshot.objectTypes.forEach((item, index) => {
    layout[`l1:${item.id}`] = { x: 120 + (index % 4) * 280, y: 80 + Math.floor(index / 4) * 220 }
  })
  return layout
}
