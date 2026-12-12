// 对象映射落到哪个对象类型：照参考 mapping-data.ts mappingTargetId（target_object_type_id || resolved_object_type.id）。
// 名称匹配只在后端做（AgentOS ontology/gates.py resolve_mapping_target），前端不再各自匹配。

import type { ObjectType, OntologyMapping } from '@/interfaces/ontology/model'

/**
 * 本地绑定优先：映射工作台里改绑、解绑还没保存时立刻生效；绑定指向的类型不存在时，用后端解析结果
 * （后端此时已按 entity_class 退回名称匹配）。两者都落不到现存类型时为 null。
 */
export function mappingTargetId(
  mapping: Pick<OntologyMapping, 'target_object_type_id' | 'resolved_object_type'>,
  objectTypes: ReadonlyArray<Pick<ObjectType, 'id'>>,
): string | null {
  const exists = (id: string | null | undefined): id is string => Boolean(id) && objectTypes.some((item) => item.id === id)
  const target = mapping.target_object_type_id
  if (exists(target)) return target
  const resolved = mapping.resolved_object_type?.id
  return exists(resolved) ? resolved : null
}
