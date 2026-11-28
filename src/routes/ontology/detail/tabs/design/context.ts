import type { InjectionKey, Ref } from 'vue'
import type { StructureDecor } from './structure-graph'

/**
 * 画布给节点/边组件的共享状态。高亮与选中走 inject 而不是写进节点 data：
 * 节点数组由 v-model 托管（拖拽位置在里面），改高亮不必重建数组，也不会冲掉拖拽中的位置。
 */
export interface StructureCanvasContext {
  decor: Readonly<Ref<StructureDecor>>
  selectedNodes: Readonly<Ref<ReadonlySet<string>>>
  selectedEdges: Readonly<Ref<ReadonlySet<string>>>
}

export const STRUCTURE_CANVAS_KEY: InjectionKey<StructureCanvasContext> = Symbol('ontology-structure-canvas')
