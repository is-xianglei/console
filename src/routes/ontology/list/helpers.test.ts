import { describe, expect, it } from 'vitest'
import type { OntologyDomain, OntologyListItem } from '@/interfaces/ontology/model'
import {
  IMPORT_MAX_BYTES,
  checkImportFile,
  filterOntologies,
  importErrorMessages,
  isCreatePath,
  ONTOLOGY_ICON_OPTIONS,
  ontologyIcon,
  ontologyIconTone,
  parseImportText,
  sortByCreated,
  sortDomainsByName,
} from './helpers'

/** 本体 ID 是 number：测试用可读的键，按出现顺序分配数字 ID。 */
const ids = new Map<string, number>()
function idOf(key: string): number {
  if (!ids.has(key)) ids.set(key, ids.size + 1)
  return ids.get(key)!
}

function item(key: string, patch: Partial<OntologyListItem> = {}): OntologyListItem {
  return {
    id: idOf(key),
    name: key,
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
    expect(ontologyIcon('heart-pulse')).toBe('i-lucide-heart-pulse')
    expect(ontologyIcon('i-lucide-wrench')).toBe('i-lucide-wrench')
  })

  it('不认识的图标回退到 network', () => {
    expect(ontologyIcon('🏭')).toBe('i-lucide-network')
    expect(ontologyIcon('not-a-lucide-icon')).toBe('i-lucide-network')
    expect(ontologyIcon('i-lucide-not-a-lucide-icon')).toBe('i-lucide-network')
  })

  it('早先存下的制造业图标仍能显示', () => {
    for (const legacy of ['i-lucide-wrench', 'i-lucide-cog', 'i-lucide-calendar-clock', 'i-lucide-package', 'i-lucide-warehouse', 'i-lucide-truck', 'i-lucide-gauge', 'i-lucide-flask-conical', 'i-lucide-hard-hat']) {
      expect(ontologyIcon(legacy)).toBe(legacy)
    }
  })
})

describe('ONTOLOGY_ICON_OPTIONS', () => {
  it('照参考 14 个候选，图标和色调各不相同', () => {
    expect(ONTOLOGY_ICON_OPTIONS).toHaveLength(14)
    expect(new Set(ONTOLOGY_ICON_OPTIONS.map((option) => option.value)).size).toBe(14)
    expect(new Set(ONTOLOGY_ICON_OPTIONS.map((option) => option.tone)).size).toBe(14)
    expect(ONTOLOGY_ICON_OPTIONS[0]).toEqual({ value: 'i-lucide-network', label: '通用本体', tone: 'teal' })
  })
})

describe('ontologyIconTone', () => {
  it('候选图标用自己的色调，短名也认', () => {
    expect(ontologyIconTone('i-lucide-heart-pulse')).toBe('rose')
    expect(ontologyIconTone('scale')).toBe('violet')
  })

  it('旧图标、未知图标和空值用默认色调', () => {
    expect(ontologyIconTone('i-lucide-wrench')).toBe('teal')
    expect(ontologyIconTone('🏭')).toBe('teal')
    expect(ontologyIconTone(null)).toBe('teal')
  })
})

describe('sortByCreated', () => {
  it('按创建时间倒序且不改原数组', () => {
    const items = [
      item('a', { created_at: '2026-01-01T00:00:00Z' }),
      item('b', { created_at: '2026-03-01T00:00:00Z' }),
      item('c', { created_at: '2026-02-01T00:00:00Z' }),
    ]
    expect(sortByCreated(items).map((entry) => entry.id)).toEqual(['b', 'c', 'a'].map(idOf))
    expect(items.map((entry) => entry.id)).toEqual(['a', 'b', 'c'].map(idOf))
  })

  it('编辑过的本体不因更新时间前移', () => {
    const items = [
      item('old', { created_at: '2026-01-01T00:00:00Z', updated_at: '2026-05-01T00:00:00Z' }),
      item('new', { created_at: '2026-02-01T00:00:00Z', updated_at: '2026-02-01T00:00:00Z' }),
    ]
    expect(sortByCreated(items).map((entry) => entry.id)).toEqual(['new', 'old'].map(idOf))
  })
})

describe('filterOntologies', () => {
  const items = [
    item('equipment', { name: '设备运维本体', description: '设备、产线与 Work Order', domain: '制造' }),
    item('quality', { name: '质量追溯本体', description: '检验与缺陷', domain: '质量' }),
    item('energy', { name: '能源调度本体', domain: '能源' }),
  ]

  it('关键字同时匹配名称和描述，不区分大小写', () => {
    expect(filterOntologies(items, '追溯', '').map((entry) => entry.id)).toEqual(['quality'].map(idOf))
    expect(filterOntologies(items, 'work order', '').map((entry) => entry.id)).toEqual(['equipment'].map(idOf))
  })

  it('领域精确匹配，与关键字同时生效', () => {
    expect(filterOntologies(items, '', '能源').map((entry) => entry.id)).toEqual(['energy'].map(idOf))
    expect(filterOntologies(items, '本体', '质量').map((entry) => entry.id)).toEqual(['quality'].map(idOf))
    expect(filterOntologies(items, '设备', '质量')).toEqual([])
  })

  it('无条件时原样返回', () => {
    expect(filterOntologies(items, '  ', '')).toHaveLength(3)
  })
})

describe('checkImportFile', () => {
  it('只接受 .json 扩展名（不区分大小写）', () => {
    expect(checkImportFile({ name: 'a.JSON', size: 10 })).toBeNull()
    expect(checkImportFile({ name: 'a.txt', size: 10 })).toEqual({ title: '无法导入本体', description: '请选择 JSON 格式的本体结构文件。' })
  })

  it('超过 20 MB 拒绝', () => {
    expect(checkImportFile({ name: 'a.json', size: IMPORT_MAX_BYTES })).toBeNull()
    expect(checkImportFile({ name: 'a.json', size: IMPORT_MAX_BYTES + 1 })).toEqual({ title: '文件超过大小限制', description: '本体结构文件不能超过 20 MB。' })
  })
})

describe('parseImportText', () => {
  it('对象根节点通过', () => {
    expect(parseImportText('{"format":"ontology-structure"}')).toEqual({ body: { format: 'ontology-structure' } })
  })

  it('非法 JSON、数组、字面量都拒绝', () => {
    const notObject = { error: { title: '本体导入失败', description: '文件根节点必须是 JSON 对象' } }
    expect(parseImportText('{')).toEqual({ error: { title: '文件内容无法识别', description: '文件不是有效的 JSON，请重新选择本体结构导出文件。' } })
    expect(parseImportText('[]')).toEqual(notObject)
    expect(parseImportText('null')).toEqual(notObject)
    expect(parseImportText('3')).toEqual(notObject)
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

function domain(id: number, name: string, description = ''): OntologyDomain {
  return { id, name, description, ontology_count: 0, created_by: '', created_at: '', updated_at: '' }
}

describe('sortDomainsByName', () => {
  const domains = [domain(1, '制造'), domain(2, '能源'), domain(3, '安全')]

  it('中文按拼音排序，不改动传入的数组', () => {
    expect(sortDomainsByName(domains).map((item) => item.name)).toEqual(['安全', '能源', '制造'])
    expect(domains.map((item) => item.id)).toEqual([1, 2, 3])
  })
})

describe('isCreatePath', () => {
  it('只认列表页的 /new 深链', () => {
    expect(isCreatePath('/ontology/ontologies/new')).toBe(true)
    expect(isCreatePath('/ontology/ontologies/new/')).toBe(true)
    expect(isCreatePath('/ontology/ontologies')).toBe(false)
    expect(isCreatePath('/ontology/ontologies/12')).toBe(false)
    expect(isCreatePath('/ontology/ontologies/new-plan')).toBe(false)
  })
})
