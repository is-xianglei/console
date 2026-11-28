import { describe, expect, it } from 'vitest'
import type { OntologyListItem } from '@/interfaces/ontology/model'
import {
  IMPORT_MAX_BYTES,
  checkImportFile,
  filterOntologies,
  importErrorMessages,
  ontologyIcon,
  parseImportText,
  sortByUpdated,
} from './helpers'

function item(id: string, patch: Partial<OntologyListItem> = {}): OntologyListItem {
  return {
    id,
    name: id,
    domain: '制造',
    description: '',
    status: 'published',
    version: 'v1',
    current_release_id: null,
    current_release_version: null,
    entity_count: 0,
    relation_count: 0,
    action_count: 0,
    sentinel_count: 0,
    created_by: 'admin',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    ...patch,
  }
}

describe('ontologyIcon', () => {
  it('空值回退默认图标', () => {
    expect(ontologyIcon(undefined)).toBe('i-lucide-network')
    expect(ontologyIcon('  ')).toBe('i-lucide-network')
  })

  it('短名补 i-lucide- 前缀，完整名原样返回', () => {
    expect(ontologyIcon('factory')).toBe('i-lucide-factory')
    expect(ontologyIcon('i-lucide-wrench')).toBe('i-lucide-wrench')
  })
})

describe('sortByUpdated', () => {
  it('按更新时间倒序且不改原数组', () => {
    const items = [
      item('a', { updated_at: '2026-01-01T00:00:00Z' }),
      item('b', { updated_at: '2026-03-01T00:00:00Z' }),
      item('c', { updated_at: '2026-02-01T00:00:00Z' }),
    ]
    expect(sortByUpdated(items).map((entry) => entry.id)).toEqual(['b', 'c', 'a'])
    expect(items.map((entry) => entry.id)).toEqual(['a', 'b', 'c'])
  })
})

describe('filterOntologies', () => {
  const items = [
    item('equipment', { name: '设备运维本体', description: '设备、产线与 Work Order', domain: '制造' }),
    item('quality', { name: '质量追溯本体', description: '检验与缺陷', domain: '质量' }),
    item('energy', { name: '能源调度本体', domain: '能源' }),
  ]

  it('关键字同时匹配名称和描述，不区分大小写', () => {
    expect(filterOntologies(items, '追溯', '').map((entry) => entry.id)).toEqual(['quality'])
    expect(filterOntologies(items, 'work order', '').map((entry) => entry.id)).toEqual(['equipment'])
  })

  it('领域精确匹配，与关键字同时生效', () => {
    expect(filterOntologies(items, '', '能源').map((entry) => entry.id)).toEqual(['energy'])
    expect(filterOntologies(items, '本体', '质量').map((entry) => entry.id)).toEqual(['quality'])
    expect(filterOntologies(items, '设备', '质量')).toEqual([])
  })

  it('无条件时原样返回', () => {
    expect(filterOntologies(items, '  ', '')).toHaveLength(3)
  })
})

describe('checkImportFile', () => {
  it('只接受 .json 扩展名（不区分大小写）', () => {
    expect(checkImportFile({ name: 'a.JSON', size: 10 })).toBeNull()
    expect(checkImportFile({ name: 'a.txt', size: 10 })).toMatch('JSON')
  })

  it('超过 20 MB 拒绝', () => {
    expect(checkImportFile({ name: 'a.json', size: IMPORT_MAX_BYTES })).toBeNull()
    expect(checkImportFile({ name: 'a.json', size: IMPORT_MAX_BYTES + 1 })).toMatch('20 MB')
  })
})

describe('parseImportText', () => {
  it('对象根节点通过', () => {
    expect(parseImportText('{"format":"ontology-structure"}')).toEqual({ body: { format: 'ontology-structure' } })
  })

  it('非法 JSON、数组、字面量都拒绝', () => {
    expect(parseImportText('{')).toEqual({ error: '文件不是有效的 JSON' })
    expect(parseImportText('[]')).toEqual({ error: '文件根节点必须是 JSON 对象' })
    expect(parseImportText('null')).toEqual({ error: '文件根节点必须是 JSON 对象' })
    expect(parseImportText('3')).toEqual({ error: '文件根节点必须是 JSON 对象' })
  })
})

describe('importErrorMessages', () => {
  it('取出 { message } 与字符串条目，丢弃无法识别的', () => {
    expect(importErrorMessages({
      errors: [{ code: 'name_required', message: '导出包缺少本体名称' }, '格式不对', { code: 'x' }, 42],
    })).toEqual(['导出包缺少本体名称', '格式不对'])
  })

  it('errors 缺失时返回空数组', () => {
    expect(importErrorMessages({})).toEqual([])
  })
})
