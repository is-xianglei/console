import { describe, expect, it } from 'vitest'
import type { LinkType, ObjectType, OntologyProperty, PropertyType } from '@/interfaces/ontology/model'
import {
  analyzeGraphSchema,
  buildCypherStatements,
  buildGraphSchema,
  buildSchemaExport,
  connectionCounts,
  exampleValue,
  filterGraphSchema,
  forceNodeRadius,
  isAdjacent,
  mapToNeo4jType,
  relationshipsOfNode,
  type GraphSchema,
} from './graph-database'

const NOW = '2026-01-01T00:00:00.000Z'

function prop(name: string, type: PropertyType, required = false): OntologyProperty {
  return { id: `p-${name}`, name, display_name: name, type, required }
}

function object(id: string, name: string, displayName: string, properties: OntologyProperty[], primaryKey = ''): ObjectType {
  return { id, name, display_name: displayName, primary_key: primaryKey, properties, created_at: NOW, updated_at: NOW }
}

function link(id: string, name: string, displayName: string, source: string, target: string, cardinality: LinkType['cardinality'] = 'one-to-many'): LinkType {
  return {
    id,
    name,
    display_name: displayName,
    source_object_type_id: source,
    target_object_type_id: target,
    cardinality,
    created_at: NOW,
    updated_at: NOW,
  }
}

const customer = object('o1', 'customer', '客户', [prop('customer_id', 'string', true), prop('name', 'string', true), prop('age', 'number')], 'customer_id')
const order = object('o2', 'order', '订单', [prop('order_id', 'string', true), prop('amount', 'number', true), prop('paid', 'boolean'), prop('placed_on', 'date'), prop('extra', 'object')], 'order_id')
const product = object('o3', 'product', '商品', [prop('sku', 'string')])
const store = object('o4', 'store', '门店', [])

const places = link('l1', 'places', '下单', 'o1', 'o2')
const contains = link('l2', 'contains', '包含', 'o2', 'o3', 'many-to-many')

function sampleSchema(): GraphSchema {
  return buildGraphSchema([customer, order, product], [places, contains])
}

describe('mapToNeo4jType / exampleValue', () => {
  it('按参考的类型表映射，未知类型按 STRING', () => {
    expect(mapToNeo4jType('string')).toBe('STRING')
    expect(mapToNeo4jType('number')).toBe('INTEGER')
    expect(mapToNeo4jType('boolean')).toBe('BOOLEAN')
    expect(mapToNeo4jType('date')).toBe('DATE')
    expect(mapToNeo4jType('datetime')).toBe('DATETIME')
    expect(mapToNeo4jType('array')).toBe('LIST')
    expect(mapToNeo4jType('object')).toBe('MAP')
    expect(mapToNeo4jType('reference')).toBe('STRING')
    expect(mapToNeo4jType('geo')).toBe('STRING')
    expect(mapToNeo4jType('toString')).toBe('STRING')
  })

  it('示例值按 Neo4j 类型取，未知类型用 "value"', () => {
    expect(exampleValue('STRING')).toBe('"example_value"')
    expect(exampleValue('DATE')).toBe('date("2025-01-01")')
    expect(exampleValue('MAP')).toBe('{key: "value"}')
    expect(exampleValue('POINT')).toBe('"value"')
  })
})

describe('buildGraphSchema', () => {
  it('节点标签为对象 name 大写，属性带 Neo4j 类型、必填和主键', () => {
    const schema = sampleSchema()
    expect(schema.nodeLabels.map((node) => node.label)).toEqual(['CUSTOMER', 'ORDER', 'PRODUCT'])
    expect(schema.nodeLabels[0]).toMatchObject({ id: 'o1', displayName: '客户' })
    expect(schema.nodeLabels[0]!.properties).toEqual([
      { name: 'customer_id', type: 'STRING', required: true, isKey: true },
      { name: 'name', type: 'STRING', required: true, isKey: false },
      { name: 'age', type: 'INTEGER', required: false, isKey: false },
    ])
  })

  it('主键名不在属性里时没有主键', () => {
    const schema = buildGraphSchema([object('o9', 'thing', '物', [prop('a', 'string')], 'missing')], [])
    expect(schema.nodeLabels[0]!.properties[0]!.isKey).toBe(false)
  })

  it('显示名为空时退回 name', () => {
    const schema = buildGraphSchema([object('o9', 'thing', '', [])], [link('l9', 'has', '', 'o9', 'o9')])
    expect(schema.nodeLabels[0]!.displayName).toBe('thing')
    expect(schema.relationships[0]!.displayName).toBe('has')
  })

  it('关系类型为关系 name 大写，端点找不到时记 UNKNOWN', () => {
    const schema = buildGraphSchema([customer, order], [places, link('l3', 'refers', '引用', 'o2', 'gone', 'many-to-one')])
    expect(schema.relationships).toEqual([
      { id: 'l1', type: 'PLACES', displayName: '下单', fromLabel: 'CUSTOMER', toLabel: 'ORDER', cardinality: 'one-to-many' },
      { id: 'l3', type: 'REFERS', displayName: '引用', fromLabel: 'ORDER', toLabel: 'UNKNOWN', cardinality: 'many-to-one' },
    ])
  })
})

describe('analyzeGraphSchema', () => {
  it('统计节点、关系、属性，平均属性数、密度、平均关系度', () => {
    const analytics = analyzeGraphSchema(sampleSchema())
    expect(analytics.totalNodes).toBe(3)
    expect(analytics.totalRelationships).toBe(2)
    expect(analytics.totalProperties).toBe(9)
    expect(analytics.avgPropsPerNode).toBe('3.0')
    // 2 / (3 × 2)
    expect(analytics.density).toBe('0.333')
    // 2 / 3 → 0.7
    expect(analytics.avgDegree).toBe(0.7)
  })

  it('连接度按关系数降序取前 5，同数保持出现顺序', () => {
    const objects = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((name, index) => object(`o${index}`, name, name, []))
    const links = [
      link('l1', 'r1', 'r1', 'o0', 'o1'),
      link('l2', 'r2', 'r2', 'o0', 'o2'),
      link('l3', 'r3', 'r3', 'o0', 'o3'),
      link('l4', 'r4', 'r4', 'o4', 'o5'),
      link('l5', 'r5', 'r5', 'o6', 'o1'),
    ]
    const analytics = analyzeGraphSchema(buildGraphSchema(objects, links))
    expect(analytics.topConnected).toEqual([['A', 3], ['B', 2], ['C', 1], ['D', 1], ['E', 1]])
  })

  it('基数分布四类都有，未知基数不计入', () => {
    const schema = sampleSchema()
    schema.relationships.push({ id: 'x', type: 'X', displayName: 'x', fromLabel: 'ORDER', toLabel: 'ORDER', cardinality: 'weird' })
    expect(analyzeGraphSchema(schema).cardinalityCount).toEqual({ 'one-to-one': 0, 'one-to-many': 1, 'many-to-one': 0, 'many-to-many': 1 })
  })

  it('没有节点时各项为 0', () => {
    const analytics = analyzeGraphSchema({ nodeLabels: [], relationships: [] })
    expect(analytics).toMatchObject({ totalNodes: 0, avgPropsPerNode: '0', density: '0', avgDegree: 0, topConnected: [] })
  })

  it('只有一个节点时密度为 0', () => {
    const analytics = analyzeGraphSchema(buildGraphSchema([customer], [link('l9', 'knows', '认识', 'o1', 'o1')]))
    expect(analytics.density).toBe('0')
    expect(analytics.avgDegree).toBe(1)
  })
})

describe('filterGraphSchema', () => {
  it('按标签或显示名搜索节点，按类型或显示名搜索关系，不区分大小写', () => {
    const schema = sampleSchema()
    expect(filterGraphSchema(schema, 'cust', 'all').nodeLabels.map((node) => node.label)).toEqual(['CUSTOMER'])
    expect(filterGraphSchema(schema, '订单', 'all').nodeLabels.map((node) => node.label)).toEqual(['ORDER'])
    expect(filterGraphSchema(schema, 'Places', 'all').relationships.map((item) => item.type)).toEqual(['PLACES'])
    expect(filterGraphSchema(schema, '包含', 'all').relationships.map((item) => item.type)).toEqual(['CONTAINS'])
  })

  it('只看节点或只看关系时另一侧为空', () => {
    const schema = sampleSchema()
    expect(filterGraphSchema(schema, '', 'nodes')).toMatchObject({ relationships: [] })
    expect(filterGraphSchema(schema, '', 'nodes').nodeLabels).toHaveLength(3)
    expect(filterGraphSchema(schema, '', 'relationships')).toMatchObject({ nodeLabels: [] })
    expect(filterGraphSchema(schema, '', 'relationships').relationships).toHaveLength(2)
  })
})

describe('buildCypherStatements', () => {
  it('约束、索引、建节点、建关系、常用和高级查询依次生成', () => {
    const statements = buildCypherStatements(sampleSchema())
    expect(statements.map((item) => [item.title, item.category])).toEqual([
      ['唯一性约束', 'schema'],
      ['索引创建', 'schema'],
      ['创建节点', 'crud'],
      ['创建关系', 'crud'],
      ['常用查询', 'query'],
      ['高级查询', 'advanced'],
    ])
  })

  it('唯一性约束只为有主键的节点生成', () => {
    const [constraints] = buildCypherStatements(sampleSchema())
    expect(constraints!.code).toBe([
      'CREATE CONSTRAINT customer_customer_id_unique IF NOT EXISTS',
      'FOR (n:CUSTOMER)',
      'REQUIRE n.customer_id IS UNIQUE;',
      '',
      'CREATE CONSTRAINT order_order_id_unique IF NOT EXISTS',
      'FOR (n:ORDER)',
      'REQUIRE n.order_id IS UNIQUE;',
    ].join('\n'))
  })

  it('索引覆盖非主键的必填属性', () => {
    const indexes = buildCypherStatements(sampleSchema())[1]!
    expect(indexes.code).toBe([
      'CREATE INDEX customer_idx IF NOT EXISTS',
      'FOR (n:CUSTOMER)',
      'ON (n.name);',
      '',
      'CREATE INDEX order_idx IF NOT EXISTS',
      'FOR (n:ORDER)',
      'ON (n.amount);',
    ].join('\n'))
  })

  it('建节点取前 3 个节点、每个前 4 个属性，按类型给示例值', () => {
    const statements = buildCypherStatements(buildGraphSchema([customer, order, product, store], []))
    const create = statements.find((item) => item.title === '创建节点')!
    expect(create.code).toBe([
      'CREATE (n:CUSTOMER {',
      '  customer_id: "example_value",',
      '  name: "example_value",',
      '  age: 123',
      '})',
      '',
      'CREATE (n:ORDER {',
      '  order_id: "example_value",',
      '  amount: 123,',
      '  paid: true,',
      '  placed_on: date("2025-01-01")',
      '})',
      '',
      'CREATE (n:PRODUCT {',
      '  sku: "example_value"',
      '})',
    ].join('\n'))
  })

  it('建关系按起止标签匹配后创建', () => {
    const create = buildCypherStatements(sampleSchema()).find((item) => item.title === '创建关系')!
    expect(create.code).toBe([
      'MATCH (a:CUSTOMER), (b:ORDER)',
      'WHERE a.id = $fromId AND b.id = $toId',
      'CREATE (a)-[:PLACES]->(b)',
      '',
      'MATCH (a:ORDER), (b:PRODUCT)',
      'WHERE a.id = $fromId AND b.id = $toId',
      'CREATE (a)-[:CONTAINS]->(b)',
    ].join('\n'))
  })

  it('常用查询用第一个节点和第一个关系', () => {
    const query = buildCypherStatements(sampleSchema()).find((item) => item.title === '常用查询')!
    expect(query.code).toBe([
      '// 分页查询 客户',
      'MATCH (n:CUSTOMER)',
      'RETURN n',
      'ORDER BY n.created_at DESC',
      'SKIP $skip LIMIT $limit',
      '',
      '// 查询 下单 关系图',
      'MATCH path = (a:CUSTOMER)-[r:PLACES]->(b:ORDER)',
      'RETURN path LIMIT 25',
      '',
      '// 聚合统计',
      'MATCH (n:CUSTOMER)',
      'RETURN count(n) as total,',
      '       date(max(n.created_at)) as lastCreated',
    ].join('\n'))
  })

  it('高级查询要至少 2 个节点和 2 个关系', () => {
    const advanced = buildCypherStatements(sampleSchema()).find((item) => item.category === 'advanced')!
    expect(advanced.code).toContain('MATCH path = (start)-[*1..3]-(end)')
    expect(advanced.code).toContain('RETURN labels(n)[0] as label, \n       count(DISTINCT n) as nodes,')
    const fewer = buildCypherStatements(buildGraphSchema([customer, order], [places]))
    expect(fewer.some((item) => item.category === 'advanced')).toBe(false)
  })

  it('没有主键、必填、关系时只剩建节点和常用查询；空结构只剩空的建节点', () => {
    const plain = buildCypherStatements(buildGraphSchema([product], []))
    expect(plain.map((item) => item.title)).toEqual(['创建节点', '常用查询'])
    expect(plain[1]!.code).not.toContain('关系图')
    const empty = buildCypherStatements({ nodeLabels: [], relationships: [] })
    expect(empty).toEqual([{ title: '创建节点', code: '', category: 'crud' }])
  })
})

describe('buildSchemaExport', () => {
  it('依次输出文件头、节点标签、关系、约束、索引', () => {
    const script = buildSchemaExport(sampleSchema(), new Date(NOW))
    expect(script).toBe([
      '// ========================================',
      '// Neo4j Graph Database Schema',
      '// Generated from Ontology Builder',
      `// Date: ${NOW}`,
      '// Nodes: 3',
      '// Relationships: 2',
      '// ========================================',
      '',
      '// ╔════════════════════════════════════╗',
      '// ║          NODE LABELS               ║',
      '// ╚════════════════════════════════════╝',
      '',
      '// ● 客户',
      '// Label: :CUSTOMER',
      '// Properties:',
      '//   customer_id: STRING [PRIMARY KEY, NOT NULL]',
      '//   name: STRING [NOT NULL]',
      '//   age: INTEGER',
      '',
      '// ● 订单',
      '// Label: :ORDER',
      '// Properties:',
      '//   order_id: STRING [PRIMARY KEY, NOT NULL]',
      '//   amount: INTEGER [NOT NULL]',
      '//   paid: BOOLEAN',
      '//   placed_on: DATE',
      '//   extra: MAP',
      '',
      '// ● 商品',
      '// Label: :PRODUCT',
      '// Properties:',
      '//   sku: STRING',
      '',
      '// ╔════════════════════════════════════╗',
      '// ║         RELATIONSHIPS              ║',
      '// ╚════════════════════════════════════╝',
      '',
      '// 下单',
      '// Pattern: (:CUSTOMER)-[:PLACES]->(:ORDER)',
      '// Cardinality: one-to-many',
      '',
      '// 包含',
      '// Pattern: (:ORDER)-[:CONTAINS]->(:PRODUCT)',
      '// Cardinality: many-to-many',
      '',
      '// ╔════════════════════════════════════╗',
      '// ║          CONSTRAINTS               ║',
      '// ╚════════════════════════════════════╝',
      '',
      'CREATE CONSTRAINT customer_customer_id_unique IF NOT EXISTS',
      'FOR (n:CUSTOMER)',
      'REQUIRE n.customer_id IS UNIQUE;',
      '',
      'CREATE CONSTRAINT order_order_id_unique IF NOT EXISTS',
      'FOR (n:ORDER)',
      'REQUIRE n.order_id IS UNIQUE;',
      '',
      '// ╔════════════════════════════════════╗',
      '// ║           INDEXES                  ║',
      '// ╚════════════════════════════════════╝',
      '',
      'CREATE INDEX customer_idx IF NOT EXISTS',
      'FOR (n:CUSTOMER)',
      'ON (n.name);',
      '',
      'CREATE INDEX order_idx IF NOT EXISTS',
      'FOR (n:ORDER)',
      'ON (n.amount);',
      '',
    ].join('\n'))
  })

  it('空结构只有文件头和四个分段标题', () => {
    const script = buildSchemaExport({ nodeLabels: [], relationships: [] }, new Date(NOW))
    expect(script.split('\n')).toHaveLength(24)
    expect(script).toContain('// Nodes: 0')
  })
})

describe('力导向图辅助', () => {
  it('节点半径 20 起，每条连接 +2，封顶 35', () => {
    expect(forceNodeRadius(0)).toBe(20)
    expect(forceNodeRadius(3)).toBe(26)
    expect(forceNodeRadius(20)).toBe(35)
  })

  it('连接数起点终点各记一次，自环记两次', () => {
    const schema = buildGraphSchema([customer, order], [places, link('l9', 'self', '自关联', 'o2', 'o2')])
    expect(Object.fromEntries(connectionCounts(schema.relationships))).toEqual({ CUSTOMER: 1, ORDER: 3 })
  })

  it('选中节点的关系区分出边和入边', () => {
    const schema = sampleSchema()
    expect(relationshipsOfNode(schema.relationships, 'ORDER').map((item) => [item.relationship.type, item.outgoing])).toEqual([
      ['PLACES', false],
      ['CONTAINS', true],
    ])
    expect(relationshipsOfNode(schema.relationships, 'STORE')).toEqual([])
  })

  it('相邻判断不分方向', () => {
    const { relationships } = sampleSchema()
    expect(isAdjacent(relationships, 'ORDER', 'CUSTOMER')).toBe(true)
    expect(isAdjacent(relationships, 'CUSTOMER', 'ORDER')).toBe(true)
    expect(isAdjacent(relationships, 'CUSTOMER', 'PRODUCT')).toBe(false)
  })
})
