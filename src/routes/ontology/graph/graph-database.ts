/**
 * 图数据库视图（Neo4j）的纯逻辑，照参考 palantir-graph/components/panels/GraphDatabaseView.tsx：
 * 把对象 / 关系映射成节点标签 / 关系类型，再算统计与分析指标、生成 Cypher 语句和 schema.cypher 导出脚本。
 * 标识符规则照搬参考：节点标签 = 对象 name 大写，关系类型 = 关系 name 大写，端点对象找不到时记 UNKNOWN。
 */
import type { LinkCardinality, LinkType, ObjectType } from '@/interfaces/ontology/model'

export interface GraphPropertyInfo {
  name: string
  /** Neo4j 类型名（STRING / INTEGER / …）。 */
  type: string
  required: boolean
  isKey: boolean
}

export interface GraphNodeLabel {
  /** 对象 ID，只作渲染 key。 */
  id: string
  label: string
  displayName: string
  properties: GraphPropertyInfo[]
  color?: string
  icon?: string
}

export interface GraphRelationship {
  /** 关系 ID，只作渲染 key。 */
  id: string
  type: string
  displayName: string
  fromLabel: string
  toLabel: string
  cardinality: string
}

export interface GraphSchema {
  nodeLabels: GraphNodeLabel[]
  relationships: GraphRelationship[]
}

export type SchemaFilter = 'all' | 'nodes' | 'relationships'

export type CypherCategory = 'schema' | 'crud' | 'query' | 'advanced'

export type CypherFilter = 'all' | CypherCategory

export interface CypherStatement {
  title: string
  code: string
  category: CypherCategory
}

export interface GraphAnalytics {
  totalNodes: number
  totalRelationships: number
  totalProperties: number
  /** 保留 1 位小数的字符串，没有节点时为 '0'。 */
  avgPropsPerNode: string
  /** 连接最多的前 5 个节点标签：[标签, 关系数]。 */
  topConnected: Array<[string, number]>
  cardinalityCount: Record<LinkCardinality, number>
  /** 关系数 / (节点数 × (节点数 − 1))，保留 3 位小数；节点少于 2 个时为 '0'。 */
  density: string
  /** 关系数 / 节点数，四舍五入到 1 位小数（照参考，不乘 2）。 */
  avgDegree: number
}

export const UNKNOWN_LABEL = 'UNKNOWN'

export const CARDINALITIES: readonly LinkCardinality[] = ['one-to-one', 'one-to-many', 'many-to-one', 'many-to-many']

const NEO4J_TYPES = new Map<string, string>([
  ['string', 'STRING'],
  ['number', 'INTEGER'],
  ['boolean', 'BOOLEAN'],
  ['date', 'DATE'],
  ['datetime', 'DATETIME'],
  ['array', 'LIST'],
  ['object', 'MAP'],
  ['reference', 'STRING'],
])

const EXAMPLE_VALUES = new Map<string, string>([
  ['STRING', '"example_value"'],
  ['INTEGER', '123'],
  ['BOOLEAN', 'true'],
  ['DATE', 'date("2025-01-01")'],
  ['DATETIME', 'datetime()'],
  ['LIST', '["item1", "item2"]'],
  ['MAP', '{key: "value"}'],
])

/** 本体属性类型 → Neo4j 类型；未知类型按 STRING。 */
export function mapToNeo4jType(type: string): string {
  return NEO4J_TYPES.get(type) ?? 'STRING'
}

/** 「创建节点」示例语句里的属性示例值，按 Neo4j 类型取。 */
export function exampleValue(neo4jType: string): string {
  return EXAMPLE_VALUES.get(neo4jType) ?? '"value"'
}

export function buildGraphSchema(objectTypes: ObjectType[], linkTypes: LinkType[]): GraphSchema {
  const nodeLabels = objectTypes.map((objectType) => {
    // 主键按属性名匹配（我们的 primary_key 存属性名；参考存属性 ID，语义相同）。
    const keyName = objectType.properties.find((property) => property.name === objectType.primary_key)?.name
    return {
      id: objectType.id,
      label: objectType.name.toUpperCase(),
      displayName: objectType.display_name || objectType.name,
      properties: objectType.properties.map((property) => ({
        name: property.name,
        type: mapToNeo4jType(property.type),
        required: property.required,
        isKey: keyName !== undefined && keyName === property.name,
      })),
      color: objectType.color,
      icon: objectType.icon,
    }
  })

  const objectsById = new Map(objectTypes.map((objectType) => [objectType.id, objectType]))
  const relationships = linkTypes.map((linkType) => ({
    id: linkType.id,
    type: linkType.name.toUpperCase(),
    displayName: linkType.display_name || linkType.name,
    fromLabel: objectsById.get(linkType.source_object_type_id)?.name.toUpperCase() || UNKNOWN_LABEL,
    toLabel: objectsById.get(linkType.target_object_type_id)?.name.toUpperCase() || UNKNOWN_LABEL,
    cardinality: linkType.cardinality,
  }))

  return { nodeLabels, relationships }
}

/** 每个节点标签参与的关系数（起点、终点各记一次）。 */
export function connectionCounts(relationships: GraphRelationship[]): Map<string, number> {
  const counts = new Map<string, number>()
  for (const relationship of relationships) {
    counts.set(relationship.fromLabel, (counts.get(relationship.fromLabel) ?? 0) + 1)
    counts.set(relationship.toLabel, (counts.get(relationship.toLabel) ?? 0) + 1)
  }
  return counts
}

export function analyzeGraphSchema(schema: GraphSchema): GraphAnalytics {
  const totalNodes = schema.nodeLabels.length
  const totalRelationships = schema.relationships.length
  const totalProperties = schema.nodeLabels.reduce((sum, node) => sum + node.properties.length, 0)

  const topConnected = Array.from(connectionCounts(schema.relationships).entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)

  const cardinalityCount: Record<LinkCardinality, number> = { 'one-to-one': 0, 'one-to-many': 0, 'many-to-one': 0, 'many-to-many': 0 }
  for (const relationship of schema.relationships) {
    if ((CARDINALITIES as readonly string[]).includes(relationship.cardinality)) cardinalityCount[relationship.cardinality as LinkCardinality] += 1
  }

  return {
    totalNodes,
    totalRelationships,
    totalProperties,
    avgPropsPerNode: totalNodes > 0 ? (totalProperties / totalNodes).toFixed(1) : '0',
    topConnected,
    cardinalityCount,
    density: totalNodes > 1 ? (totalRelationships / (totalNodes * (totalNodes - 1))).toFixed(3) : '0',
    avgDegree: totalNodes > 0 ? Math.round((totalRelationships / totalNodes) * 10) / 10 : 0,
  }
}

/** Schema 搜索：节点按标签 / 显示名，关系按类型 / 显示名，不区分大小写；筛选掉的一侧返回空。 */
export function filterGraphSchema(schema: GraphSchema, searchTerm: string, filterType: SchemaFilter): GraphSchema {
  const term = searchTerm.toLowerCase()
  return {
    nodeLabels: schema.nodeLabels.filter((node) =>
      (filterType === 'all' || filterType === 'nodes')
      && (node.label.toLowerCase().includes(term) || node.displayName.toLowerCase().includes(term)),
    ),
    relationships: schema.relationships.filter((relationship) =>
      (filterType === 'all' || filterType === 'relationships')
      && (relationship.type.toLowerCase().includes(term) || relationship.displayName.toLowerCase().includes(term)),
    ),
  }
}

function keyProperty(node: GraphNodeLabel): GraphPropertyInfo | undefined {
  return node.properties.find((property) => property.isKey)
}

/** 非主键的必填属性建索引。 */
function indexableProperties(node: GraphNodeLabel): GraphPropertyInfo[] {
  return node.properties.filter((property) => !property.isKey && property.required)
}

function constraintLines(node: GraphNodeLabel, key: GraphPropertyInfo): string[] {
  return [
    `CREATE CONSTRAINT ${node.label.toLowerCase()}_${key.name}_unique IF NOT EXISTS`,
    `FOR (n:${node.label})`,
    `REQUIRE n.${key.name} IS UNIQUE;`,
  ]
}

function indexLines(node: GraphNodeLabel, properties: GraphPropertyInfo[]): string[] {
  return [
    `CREATE INDEX ${node.label.toLowerCase()}_idx IF NOT EXISTS`,
    `FOR (n:${node.label})`,
    `ON (${properties.map((property) => `n.${property.name}`).join(', ')});`,
  ]
}

export function buildCypherStatements(schema: GraphSchema): CypherStatement[] {
  const { nodeLabels, relationships } = schema
  const statements: CypherStatement[] = []

  const constraints = nodeLabels.flatMap((node) => {
    const key = keyProperty(node)
    return key ? [constraintLines(node, key).join('\n')] : []
  })
  if (constraints.length > 0) statements.push({ title: '唯一性约束', code: constraints.join('\n\n'), category: 'schema' })

  const indexes = nodeLabels.flatMap((node) => {
    const properties = indexableProperties(node)
    return properties.length > 0 ? [indexLines(node, properties).join('\n')] : []
  })
  if (indexes.length > 0) statements.push({ title: '索引创建', code: indexes.join('\n\n'), category: 'schema' })

  const createNodes = nodeLabels.slice(0, 3).map((node) => {
    const properties = node.properties.slice(0, 4).map((property) => `  ${property.name}: ${exampleValue(property.type)}`).join(',\n')
    return `CREATE (n:${node.label} {\n${properties}\n})`
  })
  statements.push({ title: '创建节点', code: createNodes.join('\n\n'), category: 'crud' })

  const createRelationships = relationships.slice(0, 3).map((relationship) => [
    `MATCH (a:${relationship.fromLabel}), (b:${relationship.toLabel})`,
    'WHERE a.id = $fromId AND b.id = $toId',
    `CREATE (a)-[:${relationship.type}]->(b)`,
  ].join('\n'))
  if (createRelationships.length > 0) statements.push({ title: '创建关系', code: createRelationships.join('\n\n'), category: 'crud' })

  const firstNode = nodeLabels[0]
  if (firstNode) {
    const queries = [
      [
        `// 分页查询 ${firstNode.displayName}`,
        `MATCH (n:${firstNode.label})`,
        'RETURN n',
        'ORDER BY n.created_at DESC',
        'SKIP $skip LIMIT $limit',
      ].join('\n'),
    ]
    const firstRelationship = relationships[0]
    if (firstRelationship) {
      queries.push([
        `// 查询 ${firstRelationship.displayName} 关系图`,
        `MATCH path = (a:${firstRelationship.fromLabel})-[r:${firstRelationship.type}]->(b:${firstRelationship.toLabel})`,
        'RETURN path LIMIT 25',
      ].join('\n'))
    }
    queries.push([
      '// 聚合统计',
      `MATCH (n:${firstNode.label})`,
      'RETURN count(n) as total,',
      '       date(max(n.created_at)) as lastCreated',
    ].join('\n'))
    statements.push({ title: '常用查询', code: queries.join('\n\n'), category: 'query' })
  }

  if (nodeLabels.length >= 2 && relationships.length >= 2) {
    const advanced = [
      [
        '// 多跳路径查询',
        'MATCH path = (start)-[*1..3]-(end)',
        'WHERE start.id = $startId',
        'RETURN path, length(path) as hops',
        'ORDER BY hops',
      ].join('\n'),
      [
        '// 聚合度数统计',
        'MATCH (n)-[r]-()',
        'RETURN labels(n)[0] as label, ',
        '       count(DISTINCT n) as nodes,',
        '       count(r) as relationships',
        'ORDER BY relationships DESC',
      ].join('\n'),
    ]
    statements.push({ title: '高级查询', code: advanced.join('\n\n'), category: 'advanced' })
  }

  return statements
}

function sectionBanner(title: string): string[] {
  return [
    '// ╔════════════════════════════════════╗',
    `// ║${title}║`,
    '// ╚════════════════════════════════════╝',
    '',
  ]
}

/** 完整的 schema.cypher 脚本：节点标签、关系、约束、索引四段。 */
export function buildSchemaExport(schema: GraphSchema, now: Date = new Date()): string {
  const { nodeLabels, relationships } = schema
  const lines: string[] = [
    '// ========================================',
    '// Neo4j Graph Database Schema',
    '// Generated from Ontology Builder',
    `// Date: ${now.toISOString()}`,
    `// Nodes: ${nodeLabels.length}`,
    `// Relationships: ${relationships.length}`,
    '// ========================================',
    '',
  ]

  lines.push(...sectionBanner('          NODE LABELS               '))
  for (const node of nodeLabels) {
    // 参考这里写对象图标（emoji）；我们的图标是 lucide 名称，写进脚本没有意义，统一用参考的兜底符号。
    lines.push(`// ● ${node.displayName}`)
    lines.push(`// Label: :${node.label}`)
    lines.push('// Properties:')
    for (const property of node.properties) {
      const markers: string[] = []
      if (property.isKey) markers.push('PRIMARY KEY')
      if (property.required) markers.push('NOT NULL')
      lines.push(`//   ${property.name}: ${property.type}${markers.length > 0 ? ` [${markers.join(', ')}]` : ''}`)
    }
    lines.push('')
  }

  lines.push(...sectionBanner('         RELATIONSHIPS              '))
  for (const relationship of relationships) {
    lines.push(`// ${relationship.displayName}`)
    lines.push(`// Pattern: (:${relationship.fromLabel})-[:${relationship.type}]->(:${relationship.toLabel})`)
    lines.push(`// Cardinality: ${relationship.cardinality}`)
    lines.push('')
  }

  lines.push(...sectionBanner('          CONSTRAINTS               '))
  for (const node of nodeLabels) {
    const key = keyProperty(node)
    if (!key) continue
    lines.push(...constraintLines(node, key), '')
  }

  lines.push(...sectionBanner('           INDEXES                  '))
  for (const node of nodeLabels) {
    const properties = indexableProperties(node)
    if (properties.length === 0) continue
    lines.push(...indexLines(node, properties), '')
  }

  return lines.join('\n')
}

// ---------- 力导向图 ----------

/** 节点半径：照参考 ForceGraph，基础 20，每条连接 +2，最多 +15。 */
export function forceNodeRadius(connections: number): number {
  return 20 + Math.min(connections * 2, 15)
}

export interface NodeRelationship {
  relationship: GraphRelationship
  /** true = 该节点是起点（→），false = 终点（←）。 */
  outgoing: boolean
}

/** 选中节点的关系：起点或终点是它的都算，自环记为出边。 */
export function relationshipsOfNode(relationships: GraphRelationship[], label: string): NodeRelationship[] {
  return relationships
    .filter((relationship) => relationship.fromLabel === label || relationship.toLabel === label)
    .map((relationship) => ({ relationship, outgoing: relationship.fromLabel === label }))
}

/** 两个节点之间是否有关系（不分方向）。 */
export function isAdjacent(relationships: GraphRelationship[], a: string, b: string): boolean {
  return relationships.some((relationship) =>
    (relationship.fromLabel === a && relationship.toLabel === b) || (relationship.toLabel === a && relationship.fromLabel === b),
  )
}
