// 对象映射的稳定身份列（搬自 OpenOntology mapping/object-mapping-primary-key.ts）。
// console 的 fieldMapping 方向是「属性名 → 列名」，与 OpenOntology 的「列名 → 属性名」相反，这里按 console 改写。

import type { ObjectType, OntologyProperty } from '@/interfaces/ontology/model'

export type ObjectMappingPrimaryKeyIssue =
  | 'object_primary_key_missing'
  | 'primary_key_property_missing'
  | 'primary_key_edge_missing'

export type ObjectMappingPrimaryKeyResolution =
  | { ok: true; column: string; property: OntologyProperty; source: 'explicit' | 'edge' }
  | { ok: false; issue: ObjectMappingPrimaryKeyIssue; property?: OntologyProperty }

/**
 * 主键属性必须有连线，否则实例的正式主键属性是空的；
 * 已有映射里显式写过的 __primary_key__ 可能是刻意指定的（含复合主键），优先于连线推出的列。
 */
export function resolveObjectMappingPrimaryKey(
  object: Pick<ObjectType, 'primary_key' | 'properties'>,
  visibleFieldMapping: Record<string, string>,
  existingFieldMapping?: Record<string, unknown>,
): ObjectMappingPrimaryKeyResolution {
  const primaryKey = object.primary_key
  if (!primaryKey) return { ok: false, issue: 'object_primary_key_missing' }

  const property = object.properties.find((candidate) => candidate.id === primaryKey || candidate.name === primaryKey)
  if (!property) return { ok: false, issue: 'primary_key_property_missing' }

  const column = visibleFieldMapping[property.name] ?? visibleFieldMapping[property.id]
  if (!column) return { ok: false, issue: 'primary_key_edge_missing', property }

  const explicit = existingFieldMapping?.__primary_key__
  if (typeof explicit === 'string' && explicit.trim()) {
    return { ok: true, column: explicit, property, source: 'explicit' }
  }
  return { ok: true, column, property, source: 'edge' }
}
