import type { MockOntology, MockSnapshot } from '@/constants/ontology'
import { instanceLabel } from '@/constants/ontology/runtime'
import type { NetworkDirection, NetworkGraphParams, NetworkImpactPayload, NetworkPathPayload } from '@/interfaces/ontology/api'
import type {
  LinkInstance,
  NetworkBridgeGroup,
  NetworkGraphData,
  NetworkGraphEdge,
  NetworkGraphNode,
  NetworkImpactResult,
  NetworkInstanceDetail,
  NetworkOntologySection,
  NetworkPathResult,
  ObjectInstance,
  ObjectType,
} from '@/interfaces/ontology/model'
import { ApiError } from '../index'
import { currentRelease, effectiveVersion, findOntology, requireCurrentRelease, respond, store } from './mock-store'

// 当前为 mock 实现（GET/POST /api/v2/ontology-network/*，camelCase）。后端就绪后改为 request<T>()，签名与返回值不变。
// 节点 ID 全局唯一：`<ontologyId>:type:<objectTypeId>`、`<ontologyId>:instance:<instanceId>`、`<ontologyId>:property:<instanceId>:<序号>`。

const NODE_BUDGET = 800
const EDGE_BUDGET = 2000
const DEFAULT_LIMIT_PER_TYPE = 20

const typeNodeId = (ontologyId: string, objectTypeId: string) => `${ontologyId}:type:${objectTypeId}`
const instanceNodeId = (ontologyId: string, instanceId: string) => `${ontologyId}:instance:${instanceId}`
const linkEdgeId = (ontologyId: string, linkId: string) => `${ontologyId}:link:${linkId}`

function sectionOf(ontology: MockOntology): NetworkOntologySection {
  const release = currentRelease(ontology)
  const snapshot = (release ?? effectiveVersion(ontology))?.snapshot
  return {
    id: ontology.info.id,
    name: ontology.info.name,
    domain: ontology.info.domain,
    published: Boolean(release),
    releaseId: release?.node.id ?? null,
    version: release?.node.version_number ?? null,
    typeCount: snapshot?.objectTypes.length ?? 0,
    linkTypeCount: snapshot?.linkTypes.length ?? 0,
    instanceCount: release ? ontology.runtime.instances.length : 0,
  }
}

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

function typeNode(ontology: MockOntology, objectType: ObjectType, count: number): NetworkGraphNode {
  return {
    id: typeNodeId(ontology.info.id, objectType.id),
    entityId: objectType.id,
    kind: 'object_type',
    label: objectType.displayName,
    technicalName: objectType.name,
    objectTypeId: objectType.id,
    count,
    color: objectType.color ?? null,
    description: objectType.description ?? null,
    ontologyId: ontology.info.id,
    ontologyName: ontology.info.name,
  }
}

function instanceNode(ontology: MockOntology, objectType: ObjectType | undefined, instance: ObjectInstance): NetworkGraphNode {
  return {
    id: instanceNodeId(ontology.info.id, instance.id),
    entityId: instance.id,
    kind: 'instance',
    label: instanceLabel(objectType, instance),
    secondaryLabel: objectType?.displayName,
    objectTypeId: instance.objectTypeId,
    objectTypeLabel: objectType?.displayName,
    color: objectType?.color ?? null,
    source: instance.source,
    externalId: instance.externalId,
    preview: (objectType?.properties ?? []).slice(0, 3).map((item) => ({ name: item.name, label: item.displayName, value: formatValue(instance.properties[item.name] ?? instance.computed[item.name]) })),
    updatedAt: instance.updatedAt,
    ontologyId: ontology.info.id,
    ontologyName: ontology.info.name,
  }
}

function relationEdge(ontology: MockOntology, snapshot: MockSnapshot, link: LinkInstance): NetworkGraphEdge {
  const linkType = snapshot.linkTypes.find((item) => item.id === link.linkTypeId)
  return {
    id: linkEdgeId(ontology.info.id, link.id),
    entityId: link.id,
    kind: 'relation',
    source: instanceNodeId(ontology.info.id, link.sourceObjectId),
    target: instanceNodeId(ontology.info.id, link.targetObjectId),
    label: linkType?.displayName ?? link.linkTypeId,
    linkTypeId: link.linkTypeId,
    cardinality: linkType?.cardinality,
    properties: link.properties,
    ontologyId: ontology.info.id,
    ontologyName: ontology.info.name,
  }
}

/** 本体网络总览（GET /api/v2/ontology-network/overview）：每个本体的发布状态与规模；未发布的本体读最新草稿结构，实例数为 0。 */
export async function getOverview(): Promise<NetworkOntologySection[]> {
  return respond(store().ontologies.map(sectionOf))
}

/**
 * 跨本体全局图（GET /api/v2/ontology-network/graph）。level=1 只有对象类型与 schema_relation；
 * level=2 每类最多 limit_per_type 个实例（contains / relation 边）；带 query 时只保留匹配的实例并展开属性节点（attribute 边）。
 * bridge_same_name（默认 true）把不同本体里同名的对象类型用 bridge 边相连；超过 800 节点 / 2000 边时截断并置 meta.truncated。
 */
export async function getGraph(params: NetworkGraphParams): Promise<NetworkGraphData> {
  const world = store()
  const limitPerType = Math.max(1, Math.min(200, params.limit_per_type ?? DEFAULT_LIMIT_PER_TYPE))
  const query = params.query?.trim().toLowerCase() || null
  const errors: NetworkGraphData['errors'] = []
  const selected: MockOntology[] = []
  for (const id of params.ontology_ids) {
    const ontology = world.ontologies.find((item) => item.info.id === id)
    if (ontology) selected.push(ontology)
    else errors.push({ ontologyId: id, message: '本体不存在或已删除' })
  }
  const nodes: NetworkGraphNode[] = []
  const edges: NetworkGraphEdge[] = []
  for (const ontology of selected) {
    const release = currentRelease(ontology)
    const snapshot = (release ?? effectiveVersion(ontology))?.snapshot
    if (!snapshot) continue
    const instances = release ? ontology.runtime.instances : []
    const counts = new Map<string, number>()
    for (const item of instances) counts.set(item.objectTypeId, (counts.get(item.objectTypeId) ?? 0) + 1)
    for (const objectType of snapshot.objectTypes) nodes.push(typeNode(ontology, objectType, counts.get(objectType.id) ?? 0))
    for (const linkType of snapshot.linkTypes) {
      edges.push({
        id: `${ontology.info.id}:schema:${linkType.id}`, entityId: linkType.id, kind: 'schema_relation',
        source: typeNodeId(ontology.info.id, linkType.sourceObjectTypeId), target: typeNodeId(ontology.info.id, linkType.targetObjectTypeId),
        label: linkType.displayName, linkTypeId: linkType.id, cardinality: linkType.cardinality,
        ontologyId: ontology.info.id, ontologyName: ontology.info.name,
      })
    }
    if (params.level !== 2) continue
    const visible = new Set<string>()
    for (const objectType of snapshot.objectTypes) {
      const pool = instances
        .filter((item) => item.objectTypeId === objectType.id)
        .filter((item) => !query || item.id.toLowerCase().includes(query) || instanceLabel(objectType, item).toLowerCase().includes(query))
        .slice(0, limitPerType)
      for (const instance of pool) {
        visible.add(instance.id)
        const node = instanceNode(ontology, objectType, instance)
        nodes.push(node)
        edges.push({ id: `${ontology.info.id}:contains:${instance.id}`, kind: 'contains', source: typeNodeId(ontology.info.id, objectType.id), target: node.id, label: '实例', ontologyId: ontology.info.id, ontologyName: ontology.info.name })
        if (!query) continue
        objectType.properties.slice(0, 6).forEach((property, index) => {
          const propertyId = `${ontology.info.id}:property:${instance.id}:${index}`
          nodes.push({
            id: propertyId, entityId: `${instance.id}:${property.name}`, kind: 'property', label: property.displayName,
            secondaryLabel: formatValue(instance.properties[property.name] ?? instance.computed[property.name]), objectTypeId: objectType.id,
            ontologyId: ontology.info.id, ontologyName: ontology.info.name,
          })
          edges.push({ id: `${ontology.info.id}:attribute:${instance.id}:${index}`, kind: 'attribute', source: node.id, target: propertyId, label: '属性', ontologyId: ontology.info.id, ontologyName: ontology.info.name })
        })
      }
    }
    for (const link of ontology.runtime.links) {
      if (release && visible.has(link.sourceObjectId) && visible.has(link.targetObjectId)) edges.push(relationEdge(ontology, snapshot, link))
    }
  }

  const groups: NetworkBridgeGroup[] = []
  const bridgeEnabled = params.bridge_same_name !== false
  if (bridgeEnabled) {
    const byLabel = new Map<string, NetworkGraphNode[]>()
    for (const node of nodes.filter((item) => item.kind === 'object_type')) {
      const list = byLabel.get(node.label) ?? []
      list.push(node)
      byLabel.set(node.label, list)
    }
    for (const [label, members] of byLabel) {
      if (new Set(members.map((item) => item.ontologyId)).size < 2) continue
      const key = `bridge:${label}`
      groups.push({ key, label, members: members.map((item) => ({ nodeId: item.id, entityId: item.entityId, ontologyId: item.ontologyId, ontologyName: item.ontologyName, label: item.label })) })
      for (let left = 0; left < members.length; left += 1) {
        for (let right = left + 1; right < members.length; right += 1) {
          const pair = [members[left].id, members[right].id].sort()
          edges.push({ id: `bridge:${pair[0]}::${pair[1]}`, kind: 'bridge', source: members[left].id, target: members[right].id, label: '同名', bridgeGroup: key, crossOntology: true })
        }
      }
    }
    groups.sort((a, b) => a.label.localeCompare(b.label))
  }

  const keptNodes = nodes.slice(0, NODE_BUDGET)
  const keptIds = new Set(keptNodes.map((item) => item.id))
  const validEdges = edges.filter((item) => keptIds.has(item.source) && keptIds.has(item.target))
  const keptEdges = validEdges.slice(0, EDGE_BUDGET)
  const droppedEdges = edges.length - keptEdges.length
  const sections = selected.map(sectionOf)
  return respond({
    level: params.level,
    query: params.query?.trim() || null,
    limitPerType,
    ontologies: sections,
    errors,
    nodes: keptNodes,
    edges: keptEdges,
    bridges: { enabled: bridgeEnabled, groups },
    meta: {
      nodeBudget: NODE_BUDGET,
      edgeBudget: EDGE_BUDGET,
      truncated: nodes.length > NODE_BUDGET || droppedEdges > 0,
      droppedEdges,
      nodeCount: keptNodes.length,
      edgeCount: keptEdges.length,
      selectedOntologies: selected.length,
      totalInstances: sections.reduce((sum, item) => sum + item.instanceCount, 0),
    },
  })
}

function runtimeContext(ontologyId: string) {
  const ontology = findOntology(ontologyId)
  const release = requireCurrentRelease(ontology)
  const byId = new Map(ontology.runtime.instances.map((item) => [item.id, item]))
  const typeOf = (instance: ObjectInstance) => release.snapshot.objectTypes.find((item) => item.id === instance.objectTypeId)
  const findInstance = (instanceId: string) => {
    const instance = byId.get(instanceId)
    if (!instance) throw new ApiError(`实例 ${instanceId} 不存在`, 'instance_not_found', 404)
    return instance
  }
  return { ontology, release, byId, typeOf, findInstance }
}

/** 实例详情（GET /api/v2/ontology-network/{ontologyId}/instances/{instanceId}），instanceId 为节点的 entityId。 */
export async function getInstanceDetail(ontologyId: string, instanceId: string): Promise<NetworkInstanceDetail> {
  const { findInstance, typeOf } = runtimeContext(ontologyId)
  const instance = findInstance(instanceId)
  const objectType = typeOf(instance)
  return respond({
    id: instance.id,
    label: instanceLabel(objectType, instance),
    objectType: {
      id: instance.objectTypeId,
      name: objectType?.name ?? instance.objectTypeId,
      displayName: objectType?.displayName ?? instance.objectTypeId,
      primaryKey: objectType?.primaryKey ?? null,
      properties: (objectType?.properties ?? []).map((item) => ({ name: item.name, displayName: item.displayName, type: item.type })),
    },
    properties: instance.properties,
    computed: instance.computed,
    source: instance.source,
    externalId: instance.externalId,
  })
}

interface Step { link: LinkInstance; next: string }

function neighbors(links: LinkInstance[], direction: NetworkDirection): Map<string, Step[]> {
  const map = new Map<string, Step[]>()
  const add = (from: string, step: Step) => {
    const list = map.get(from) ?? []
    list.push(step)
    map.set(from, list)
  }
  for (const link of links) {
    if (direction !== 'incoming') add(link.sourceObjectId, { link, next: link.targetObjectId })
    if (direction !== 'outgoing') add(link.targetObjectId, { link, next: link.sourceObjectId })
  }
  return map
}

/**
 * 路径查找（POST /api/v2/ontology-network/{ontologyId}/paths）：沿关系实例找两实例之间最多 maxPaths 条（默认 3）、
 * 不超过 maxDepth 跳（默认 5）的简单路径，按跳数升序。paths 里的 nodeIds / edgeIds 与 getGraph 的 ID 一致。
 */
export async function findPaths(ontologyId: string, body: NetworkPathPayload): Promise<NetworkPathResult> {
  const { ontology, release, typeOf, findInstance, byId } = runtimeContext(ontologyId)
  const source = findInstance(body.sourceInstanceId)
  const target = findInstance(body.targetInstanceId)
  const direction = body.direction ?? 'both'
  const maxDepth = Math.max(1, Math.min(8, body.maxDepth ?? 5))
  const maxPaths = Math.max(1, Math.min(10, body.maxPaths ?? 3))
  const graph = neighbors(ontology.runtime.links, direction)
  const found: Array<{ nodes: string[]; links: LinkInstance[] }> = []
  const queue: Array<{ nodes: string[]; links: LinkInstance[] }> = [{ nodes: [source.id], links: [] }]
  let expansions = 0
  let truncated = false
  while (queue.length && found.length < maxPaths) {
    const path = queue.shift()!
    const last = path.nodes[path.nodes.length - 1]
    if (last === target.id && path.links.length) {
      found.push(path)
      continue
    }
    if (path.links.length >= maxDepth) continue
    for (const step of graph.get(last) ?? []) {
      if (path.nodes.includes(step.next)) continue
      if (++expansions > 50000) {
        truncated = true
        break
      }
      queue.push({ nodes: [...path.nodes, step.next], links: [...path.links, step.link] })
    }
    if (truncated) break
  }
  const nodeIds = new Set(found.flatMap((item) => item.nodes))
  const linkIds = new Map(found.flatMap((item) => item.links).map((item) => [item.id, item]))
  return respond({
    kind: 'path',
    sourceInstanceId: source.id,
    targetInstanceId: target.id,
    sourceLabel: instanceLabel(typeOf(source), source),
    targetLabel: instanceLabel(typeOf(target), target),
    direction,
    maxDepth,
    paths: found.map((item) => ({
      nodeIds: item.nodes.map((id) => instanceNodeId(ontology.info.id, id)),
      edgeIds: item.links.map((link) => linkEdgeId(ontology.info.id, link.id)),
      hops: item.links.length,
    })),
    nodes: [...nodeIds].map((id) => byId.get(id)!).map((instance) => instanceNode(ontology, typeOf(instance), instance)),
    edges: [...linkIds.values()].map((link) => relationEdge(ontology, release.snapshot, link)),
    found: found.length > 0,
    truncated,
  })
}

/**
 * 变更影响分析（POST /api/v2/ontology-network/{ontologyId}/impact）：假设修改某实例的某属性，沿关系可达性列出受影响实例。
 * impacts 第一项为被修改实例本身（classification=changed, depth=0），其后 direct（1 跳）/ indirect（≥2 跳）；属性不存在时 422。
 */
export async function analyzeImpact(ontologyId: string, body: NetworkImpactPayload): Promise<NetworkImpactResult> {
  const { ontology, release, typeOf, findInstance, byId } = runtimeContext(ontologyId)
  const origin = findInstance(body.instanceId)
  const objectType = typeOf(origin)
  const property = objectType?.properties.find((item) => item.name === body.property)
  if (!property) throw new ApiError(`属性 ${body.property} 不属于该实例的对象类型`, 'validation_failed', 422)
  const direction = body.direction ?? 'both'
  const maxDepth = Math.max(1, Math.min(6, body.maxDepth ?? 3))
  const graph = neighbors(ontology.runtime.links, direction)
  const depthOf = new Map<string, number>([[origin.id, 0]])
  const usedLinks = new Map<string, LinkInstance>()
  let frontier = [origin.id]
  for (let depth = 1; depth <= maxDepth && frontier.length; depth += 1) {
    const next: string[] = []
    for (const id of frontier) {
      for (const step of graph.get(id) ?? []) {
        if (depthOf.has(step.next)) continue
        depthOf.set(step.next, depth)
        usedLinks.set(step.link.id, step.link)
        next.push(step.next)
      }
    }
    frontier = next
  }
  const LIMIT = 200
  const entries = [...depthOf.entries()].sort((a, b) => a[1] - b[1])
  const truncated = entries.length > LIMIT
  const impacts = entries.slice(0, LIMIT).map(([id, depth]) => {
    const instance = byId.get(id)!
    const type = typeOf(instance)
    return {
      instanceId: id,
      nodeId: instanceNodeId(ontology.info.id, id),
      label: instanceLabel(type, instance),
      objectType: type?.displayName ?? instance.objectTypeId,
      depth,
      classification: depth === 0 ? 'changed' as const : depth === 1 ? 'direct' as const : 'indirect' as const,
      certainty: depth <= 1 ? 'high' : depth === 2 ? 'medium' : 'low',
    }
  })
  const visibleIds = new Set(impacts.map((item) => item.instanceId))
  return respond({
    kind: 'impact',
    mode: 'reachability',
    change: {
      instanceId: origin.id,
      instanceLabel: instanceLabel(objectType, origin),
      objectType: objectType?.displayName ?? origin.objectTypeId,
      property: property.name,
      propertyLabel: property.displayName,
      currentValue: origin.properties[property.name] ?? origin.computed[property.name] ?? null,
      proposedValue: body.proposedValue,
    },
    direction,
    maxDepth,
    summary: {
      related: impacts.filter((item) => item.depth > 0).length,
      direct: impacts.filter((item) => item.depth === 1).length,
      indirect: impacts.filter((item) => item.depth > 1).length,
    },
    impacts,
    nodes: impacts.map((item) => instanceNode(ontology, typeOf(byId.get(item.instanceId)!), byId.get(item.instanceId)!)),
    edges: [...usedLinks.values()].filter((link) => visibleIds.has(link.sourceObjectId) && visibleIds.has(link.targetObjectId)).map((link) => relationEdge(ontology, release.snapshot, link)),
    truncated,
    disclaimer: '影响范围按关系可达性推断，不代表业务上一定受影响；请结合业务规则复核。',
  })
}
