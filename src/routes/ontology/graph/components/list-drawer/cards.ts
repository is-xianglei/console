// 列表抽屉的卡片明细，照参考 panels/ObjectList、LinkList、ActionList、FunctionList 的字段整理；组件只负责渲染。
// 类型名照参考显示原始值（string / number / create_object …）。

import type { FunctionType, OntologyProperty } from '@/interfaces/ontology/model'
import type { DefinitionKind, GraphStructure } from '../../model'
import { CARDINALITY_LABEL } from '../../types'

/** 对象卡片列出的属性数，超出的显示「…还有 N 个属性」（参考 ObjectList slice(0, 8)）。 */
export const CARD_PROPERTY_LIMIT = 8
/** 函数卡片列出的参数数，超出的显示「+N 更多…」（参考 FunctionList slice(0, 3)）。 */
export const CARD_PARAMETER_LIMIT = 3

export interface CardField {
  id: string
  label: string
  type: string
  required: boolean
}

interface CardBase {
  id: string
  title: string
  name: string
  description: string
}

export interface ObjectCard extends CardBase {
  kind: 'object'
  icon: string
  color?: string
  primaryKey: string
  propertyCount: number
  properties: CardField[]
  moreProperties: number
}

export interface LinkCard extends CardBase {
  kind: 'link'
  source: string
  target: string
  cardinality: string
  sourceRole: string
  targetRole: string
  properties: CardField[]
}

export interface ActionCardRule {
  id: string
  name: string
  type: string
  enabled: boolean
}

export interface ActionCard extends CardBase {
  kind: 'action'
  objectLabel: string
  parameters: CardField[]
  rules: ActionCardRule[]
}

export interface FunctionCard extends CardBase {
  kind: 'function'
  functionType: FunctionType
  target: string
  returnType: string
  parameters: CardField[]
  moreParameters: number
}

export type ElementCard = ObjectCard | LinkCard | ActionCard | FunctionCard

export const FUNCTION_TYPE_META: Record<FunctionType, { label: string; icon: string }> = {
  object: { label: '对象函数', icon: 'i-lucide-box' },
  object_set: { label: '集合函数', icon: 'i-lucide-layout-grid' },
  action_validation: { label: '校验函数', icon: 'i-lucide-shield-check' },
}

function propertyField(property: OntologyProperty): CardField {
  return { id: property.id, label: property.display_name || property.name, type: property.type, required: Boolean(property.required) }
}

export function buildCards(structure: GraphStructure, kind: DefinitionKind): ElementCard[] {
  const objectName = (id: string | undefined) => structure.objectTypes.find((item) => item.id === id)?.display_name || '未知对象'
  switch (kind) {
    case 'object':
      return structure.objectTypes.map((item) => ({
        kind: 'object',
        id: item.id,
        title: item.display_name || item.name,
        name: item.name,
        description: item.description ?? '',
        icon: item.icon || 'i-lucide-box',
        color: item.color,
        primaryKey: item.primary_key,
        propertyCount: item.properties.length,
        properties: item.properties.slice(0, CARD_PROPERTY_LIMIT).map(propertyField),
        moreProperties: Math.max(0, item.properties.length - CARD_PROPERTY_LIMIT),
      }))
    case 'link':
      return structure.linkTypes.map((item) => ({
        kind: 'link',
        id: item.id,
        title: item.display_name || item.name,
        name: item.name,
        description: item.description ?? '',
        source: objectName(item.source_object_type_id),
        target: objectName(item.target_object_type_id),
        cardinality: CARDINALITY_LABEL[item.cardinality] ?? item.cardinality,
        sourceRole: item.source_role ?? '',
        targetRole: item.target_role ?? '',
        properties: (item.properties ?? []).map(propertyField),
      }))
    case 'action':
      return structure.actions.map((item) => ({
        kind: 'action',
        id: item.id,
        title: item.display_name || item.name,
        name: item.name,
        description: item.description ?? '',
        objectLabel: objectName(item.object_type_id),
        parameters: item.parameters.map((parameter) => ({ id: parameter.id, label: parameter.name, type: parameter.type, required: Boolean(parameter.required) })),
        rules: item.rules.map((rule) => ({ id: rule.id, name: rule.name, type: rule.type, enabled: rule.enabled })),
      }))
    case 'function':
      return structure.functions.map((item) => {
        let target = '全局'
        if (item.function_type === 'object' || item.function_type === 'object_set') {
          target = structure.objectTypes.find((type) => type.id === item.target_object_type_id)?.display_name || '未绑定'
        } else if (item.function_type === 'action_validation') {
          target = structure.actions.find((action) => action.id === item.target_action_id)?.display_name || '未绑定'
        }
        return {
          kind: 'function',
          id: item.id,
          title: item.display_name || item.name,
          name: `${item.name}()`,
          description: item.description ?? '',
          functionType: item.function_type,
          target,
          returnType: item.return_type,
          parameters: item.parameters.slice(0, CARD_PARAMETER_LIMIT).map((parameter) => ({
            id: parameter.id,
            label: parameter.name,
            type: parameter.type,
            required: Boolean(parameter.required),
          })),
          moreParameters: Math.max(0, item.parameters.length - CARD_PARAMETER_LIMIT),
        }
      })
  }
}
