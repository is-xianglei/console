// 字段行端口朝向（搬自 OpenOntology mapping/handle-sides.ts）。

export type HandleSide = 'left' | 'right'

/** 只用到节点的这几个字段，便于单测直接构造。 */
export interface SideNode {
  id: string
  type?: string
  position: { x: number; y: number }
  width?: number
  measured?: { width?: number; height?: number }
}

export interface SideEdge {
  source: string
  target: string
}

/** 还没量到尺寸时估算节点中心用的宽度，与画布节点的固定宽度一致。 */
export const FALLBACK_NODE_WIDTH = 240

function nodeCenterX(node: SideNode): number {
  const width = node.measured?.width ?? node.width ?? FALLBACK_NODE_WIDTH
  return node.position.x + width / 2
}

/**
 * 端口 id 就是映射语义（列名 / 属性名），保存时从连线反推 fieldMapping，所以端口身份不能随拖拽重选；
 * 这里只按连线对端的平均水平方向把整个节点的端口切到更近的一侧，拖到对面时连线仍走短边。
 * 没有连线或方向互相抵消时保持默认：数据集在右、对象 / 关系在左。
 */
export function computeHandleSides(nodes: SideNode[], edges: SideEdge[]): Map<string, HandleSide> {
  const nodeById = new Map(nodes.map((node) => [node.id, node]))
  const votes = new Map<string, number>()
  for (const edge of edges) {
    const source = nodeById.get(edge.source)
    const target = nodeById.get(edge.target)
    if (!source || !target) continue
    const dx = nodeCenterX(target) - nodeCenterX(source)
    if (dx === 0) continue
    votes.set(source.id, (votes.get(source.id) ?? 0) + dx)
    votes.set(target.id, (votes.get(target.id) ?? 0) - dx)
  }
  return new Map(nodes.map((node) => {
    const vote = votes.get(node.id)
    const fallback: HandleSide = node.type === 'dataset' ? 'right' : 'left'
    return [node.id, vote === undefined || vote === 0 ? fallback : vote > 0 ? 'right' : 'left']
  }))
}
