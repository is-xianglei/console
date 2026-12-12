import { describe, expect, it } from 'vitest'
import type { SemanticOverview } from '@/interfaces/ontology/model'
import {
  canvasCountRows,
  consistencyView,
  documentStateView,
  normalizeSemanticOverview,
  structureCountRows,
} from './semantic-readiness'

function overview(overrides: Partial<SemanticOverview> = {}): SemanticOverview {
  return {
    has_semantic_layer: true,
    document_title: '设备运维需求',
    document_stale: false,
    canvas_counts: { objects: 8, actors: 2, behaviors: 3, events: 4, rules: 5, scenarios: 1, processes: 2 },
    structure_counts: { object_types: 8, link_types: 8, actions: 5, functions: 3, sentinels: 4 },
    consistency: { issue_count: 0, by_code: {} },
    ...overrides,
  }
}

describe('normalizeSemanticOverview', () => {
  it('非对象返回 null', () => {
    expect(normalizeSemanticOverview(null)).toBeNull()
    expect(normalizeSemanticOverview('x')).toBeNull()
  })

  it('缺字段按 0 兜底，负数与脏值清零', () => {
    const value = normalizeSemanticOverview({ canvas_counts: { objects: -3, actors: 'x' }, consistency: { issue_count: 2, by_code: { a: 0, b: 3 } } })
    expect(value).not.toBeNull()
    expect(value!.canvas_counts.objects).toBe(0)
    expect(value!.canvas_counts.actors).toBe(0)
    expect(value!.structure_counts.sentinels).toBe(0)
    expect(value!.consistency).toEqual({ issue_count: 2, by_code: { b: 3 } })
    expect(value!.has_semantic_layer).toBe(false)
    expect(value!.document_title).toBeNull()
  })
})

describe('countRows', () => {
  it('按固定顺序给出标签与计数', () => {
    expect(canvasCountRows(overview()).map((row) => `${row.label}${row.count}`)).toEqual(['对象8', '主体2', '行为3', '事件4', '规则5', '流程2', '场景1'])
    expect(structureCountRows(overview()).map((row) => `${row.label}${row.count}`)).toEqual(['对象实体8', '实体关系8', '执行动作5', '激活函数3', '哨兵4'])
  })
})

describe('consistencyView / documentStateView', () => {
  it('无一致性问题即三面一致', () => {
    expect(consistencyView(overview())).toEqual({ tone: 'consistent', text: '三面一致', details: [] })
  })

  it('有问题时按数量降序列出明细', () => {
    const view = consistencyView(overview({ consistency: { issue_count: 4, by_code: { semantic_business_missing: 1, semantic_document_stale: 3 } } }))
    expect(view.tone).toBe('diverged')
    expect(view.text).toBe('4 项不一致')
    expect(view.details).toEqual([
      { code: 'semantic_document_stale', label: '文档/画布已变更', count: 3 },
      { code: 'semantic_business_missing', label: '结构缺业务语义', count: 1 },
    ])
  })

  it('文档状态：过期 / 最新 / 尚未生成', () => {
    expect(documentStateView(overview({ document_stale: true }))).toEqual({ tone: 'stale', text: '设备运维需求 · 已过期' })
    expect(documentStateView(overview())).toEqual({ tone: 'ok', text: '设备运维需求 · 最新' })
    expect(documentStateView(overview({ document_title: null }))).toEqual({ tone: 'none', text: '尚未生成需求文档' })
  })
})
