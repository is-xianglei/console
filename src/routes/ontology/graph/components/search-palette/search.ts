// 搜索面板的匹配规则，照参考 SearchPalette：名称或显示名包含关键字（不区分大小写）；
// 对象另外匹配属性名与属性显示名，命中属性时副标题显示「属性命中: 属性名」。最多 30 条。

import type { DefinitionKind, GraphStructure } from '../../model'

export const SEARCH_LIMIT = 30

export interface SearchHit {
  kind: DefinitionKind
  id: string
  label: string
  sub: string
  /** 对象自己的图标，其余类型由面板按种类给图标。 */
  icon?: string
}

export function searchDefinitions(structure: GraphStructure, query: string): SearchHit[] {
  const q = query.trim().toLowerCase()
  const includes = (value: string | undefined) => Boolean(value && value.toLowerCase().includes(q))
  const match = (...fields: Array<string | undefined>) => !q || fields.some(includes)
  const hits: SearchHit[] = []

  for (const item of structure.objectTypes) {
    const propertyHit = q ? item.properties.find((property) => includes(property.name) || includes(property.display_name)) : undefined
    if (match(item.name, item.display_name) || propertyHit) {
      hits.push({
        kind: 'object',
        id: item.id,
        label: item.display_name || item.name,
        sub: propertyHit ? `属性命中: ${propertyHit.name}` : item.name,
        icon: item.icon,
      })
    }
  }
  for (const item of structure.linkTypes) {
    if (match(item.name, item.display_name)) hits.push({ kind: 'link', id: item.id, label: item.display_name || item.name, sub: item.name })
  }
  for (const item of structure.actions) {
    if (match(item.name, item.display_name)) hits.push({ kind: 'action', id: item.id, label: item.display_name || item.name, sub: item.name })
  }
  for (const item of structure.functions) {
    if (match(item.name, item.display_name)) hits.push({ kind: 'function', id: item.id, label: item.display_name || item.name, sub: item.name })
  }
  return hits.slice(0, SEARCH_LIMIT)
}
