// 画布与节点 / 连线组件之间的共享状态：端口朝向、聚焦压暗、悬停标签都在这里算一次，
// 节点和连线只读取，避免为了视觉效果反复重建 v-model 里的节点数组。

import { inject, type ComputedRef, type InjectionKey } from 'vue'
import type { HandleSide } from './handle-sides'

export interface MappingCanvasContext {
  editable: ComputedRef<boolean>
  handleSides: ComputedRef<Map<string, HandleSide>>
  /** 已有连线的端口：`<nodeId>:<handleId>`。 */
  connectedHandles: ComputedRef<Set<string>>
  /** 有聚焦（点节点 / 悬停或点连线）时为相关节点集合，否则为 null。 */
  activeNodeIds: ComputedRef<Set<string> | null>
  activeEdgeIds: ComputedRef<Set<string> | null>
  /** 显示「字段 → 属性」标签的那条连线。 */
  labelEdgeId: ComputedRef<string | null>
  edgeLabel: (edgeId: string) => string
  previewDatasetId: ComputedRef<number | null>
  preview: (datasetId: number) => void
}

export const MAPPING_CANVAS_KEY: InjectionKey<MappingCanvasContext> = Symbol('mapping-canvas')

export function useMappingCanvas(): MappingCanvasContext {
  const context = inject(MAPPING_CANVAS_KEY)
  if (!context) throw new Error('useMappingCanvas 只能在映射画布内使用')
  return context
}
