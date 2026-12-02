// 画布节点的渲染数据：只带渲染需要的字段，节点组件里不做任何查找与计算。

import type { PropertyType } from '@/interfaces/ontology/model'

/** 对象节点上最多列出的属性行数，超出的以「+N」收尾。 */
export const NODE_PROPERTY_LIMIT = 5

export type ObjectNodeRow = {
  id: string
  name: string
  label: string
  /** 原始类型名（string / number / …），节点卡按类型着色显示（照参考 ObjectTypeNode）。 */
  type: PropertyType
  required: boolean
  primary: boolean
  computed: boolean
}

export type ObjectNodeAction = {
  id: string
  label: string
  requiresApproval: boolean
}

export type ObjectNodeData = {
  title: string
  name: string
  icon?: string
  color?: string
  rows: ObjectNodeRow[]
  extraRows: number
  actions: ObjectNodeAction[]
}

export type LinkEdgeData = {
  label: string
  /** 平行边偏移，见 edges.ts。 */
  offset: number
}

/** 属性、动作参数的类型下拉文案（照参考 PropertyEditor / ParameterEditor）。 */
export const PROPERTY_TYPE_LABEL: Record<PropertyType, string> = {
  string: '字符串',
  number: '数字',
  boolean: '布尔值',
  date: '日期',
  datetime: '日期时间',
  array: '数组',
  object: '对象',
  reference: '引用',
}

/** 列表、边标签上的基数简写（照参考 LinkList）。 */
export const CARDINALITY_LABEL: Record<string, string> = {
  'one-to-one': '1:1',
  'one-to-many': '1:N',
  'many-to-one': 'N:1',
  'many-to-many': 'N:N',
}

/** 关系面板基数下拉（照参考 LinkTypePanel）。 */
export const CARDINALITY_OPTION_LABEL: Record<string, string> = {
  'one-to-one': '一对一',
  'one-to-many': '一对多',
  'many-to-one': '多对一',
  'many-to-many': '多对多',
}

export const NODE_WIDTH = 240

/**
 * 节点卡在测量前的近似高度：卡片头 + 属性行 + 溢出提示 + 动作条。
 * 布局算法必须先知道尺寸，否则首次打开会叠在一起；测量完成后画布按真实尺寸重算连线。
 */
export function estimateNodeSize(propertyCount: number, actionCount: number): { width: number; height: number } {
  const rows = Math.max(1, Math.min(propertyCount, NODE_PROPERTY_LIMIT)) * 20
  const overflow = propertyCount > NODE_PROPERTY_LIMIT ? 16 : 0
  const actions = actionCount > 0 ? 30 : 0
  return { width: NODE_WIDTH, height: 42 + 10 + rows + overflow + actions }
}
