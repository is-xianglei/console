import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import type { ObjectType, OntologyWorkspace } from '@/interfaces/ontology/model'
import { ApiError } from '@/http'
import { blankObjectType } from './model'
import { useGraphWorkspace } from './store'

const getVersionWorkspace = vi.fn()
const saveVersionWorkspace = vi.fn()
const saveLayout = vi.fn()

vi.mock('@/http/ontology/workspace', () => ({
  getVersionWorkspace: (...args: unknown[]) => getVersionWorkspace(...args),
  getCurrentReleaseWorkspace: vi.fn(),
  saveVersionWorkspace: (...args: unknown[]) => saveVersionWorkspace(...args),
  saveLayout: (...args: unknown[]) => saveLayout(...args),
}))
vi.mock('@/http/ontology/ontologies', () => ({
  get: async () => ({ id: 1, name: 'demo', domain: 'mfg', version: 'v1', status: 'draft' }),
}))
vi.mock('@/http/ontology/versions', () => ({ getVersionTree: vi.fn(), createDraft: vi.fn() }))
vi.mock('@/http/ontology/datasets', () => ({ listCurated: vi.fn(), getDatasetsOverview: vi.fn() }))

const at = '2026-01-01T00:00:00.000Z'

function device(): ObjectType {
  return {
    id: 'device',
    name: 'device',
    display_name: '设备',
    primary_key: 'code',
    properties: [{ id: 'device-code', name: 'code', display_name: '编码', type: 'string', required: true }],
    created_at: at,
    updated_at: at,
  }
}

function workspaceOf(objectTypes: ObjectType[], revision = '1:a'): OntologyWorkspace {
  return {
    id: 1,
    name: 'demo',
    description: '',
    version: 'v2',
    version_id: 7,
    revision,
    workspace_mode: 'draft',
    editable: true,
    is_current_release: false,
    object_types: objectTypes,
    link_types: [],
    actions: [],
    functions: [],
    sentinels: [],
    mappings: [],
    link_mappings: [],
    canvas_layout: { 'l1:device': { x: 0, y: 0 } },
  } as unknown as OntologyWorkspace
}

async function loaded() {
  const store = useGraphWorkspace()
  await store.load(1, 7)
  return store
}

function createObject(store: ReturnType<typeof useGraphWorkspace>, name: string): string {
  return store.commitCreate('object', { ...blankObjectType(), name, display_name: name }, { x: 400, y: 0 })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.useFakeTimers()
  getVersionWorkspace.mockResolvedValue(workspaceOf([device()]))
  saveLayout.mockResolvedValue({ version_id: 7, positions: {} })
})

afterEach(() => {
  vi.useRealTimers()
})

describe('未保存修改（照参考 isDirty）', () => {
  it('在线配置只读上下文不开放草稿编辑和保存，状态变化后恢复现有能力', async () => {
    const readOnly = ref(true)
    const store = useGraphWorkspace({ readOnly: () => readOnly.value })
    await store.load(1, 7)
    expect(store.editable.value).toBe(false)
    store.openCreate('object')
    expect(store.panel.value).toBeNull()
    expect(await store.save()).toBe(false)
    expect(saveVersionWorkspace).not.toHaveBeenCalled()

    readOnly.value = false
    expect(store.editable.value).toBe(true)
    store.openCreate('object')
    expect(store.panel.value?.mode).toBe('create')
  })

  it('结构有过编辑就算未保存，撤销回原状也不清', async () => {
    const store = await loaded()
    expect(store.dirty.value).toBe(false)
    createObject(store, 'line')
    expect(store.dirty.value).toBe(true)
    store.undo()
    expect(store.structure.value.objectTypes).toHaveLength(1)
    expect(store.dirty.value).toBe(true)
  })

  it('只动坐标（拖动、自动布局、撤销拖动）不算未保存', async () => {
    const store = await loaded()
    store.moveNodes({ device: { x: 120, y: 48 } })
    store.autoLayout('grid')
    store.undo()
    expect(store.dirty.value).toBe(false)
  })

  it('重新加载后清除', async () => {
    const store = await loaded()
    createObject(store, 'line')
    await store.load(1, 7)
    expect(store.dirty.value).toBe(false)
  })

  it('保存成功后清除；保存请求期间又改了，仍算未保存', async () => {
    const store = await loaded()
    createObject(store, 'line')
    let resolve: (value: OntologyWorkspace) => void = () => undefined
    saveVersionWorkspace.mockReturnValueOnce(new Promise<OntologyWorkspace>((done) => (resolve = done)))
    const pending = store.save()
    const sent = saveVersionWorkspace.mock.calls[0][2].object_types as ObjectType[]
    createObject(store, 'order')
    resolve(workspaceOf(sent, '2:b'))
    expect(await pending).toBe(true)
    expect(store.dirty.value).toBe(true)

    saveVersionWorkspace.mockResolvedValueOnce(workspaceOf(store.structure.value.objectTypes, '3:c'))
    expect(await store.save()).toBe(true)
    expect(store.dirty.value).toBe(false)
    expect(saveVersionWorkspace.mock.calls[1][2].base_revision).toBe('2:b')
  })
})

describe('保存冲突（照参考 Header：重新加载 / 强制覆盖）', () => {
  it('409 进入冲突状态；强制覆盖以 base_revision=null 重发并成功', async () => {
    const store = await loaded()
    createObject(store, 'line')
    saveVersionWorkspace.mockRejectedValueOnce(new ApiError('其他会话已修改该草稿', 'conflict', 409, { current_revision: '9:z' }))
    expect(await store.save()).toBe(false)
    expect(store.saveStatus.value).toBe('conflict')

    saveVersionWorkspace.mockResolvedValueOnce(workspaceOf(store.structure.value.objectTypes, '10:y'))
    expect(await store.save({ force: true })).toBe(true)
    expect(saveVersionWorkspace.mock.calls[1][2].base_revision).toBeNull()
    expect(store.saveStatus.value).toBe('saved')
    expect(store.dirty.value).toBe(false)
  })
})

describe('自治切换同步审批开关（照参考 AutonomyPanel.tsx:69-76）', () => {
  it('只改本地动作的审批开关，不进撤销栈、不算未保存', async () => {
    const action = { id: 'mark', name: 'mark', display_name: '标记', object_type_id: 'device', parameters: [], rules: [], requires_approval: false }
    getVersionWorkspace.mockResolvedValue({ ...workspaceOf([device()]), actions: [action] })
    const store = await loaded()
    store.syncActionApproval('mark', true)
    expect(store.structure.value.actions.find((item) => item.id === 'mark')?.requires_approval).toBe(true)
    expect(store.dirty.value).toBe(false)
    expect(store.history.value.canUndo).toBe(false)
  })
})

describe('布局保存范围（照参考：只写已入库对象）', () => {
  it('没保存的新对象不写进布局，保存成功后再补写它的坐标', async () => {
    const store = await loaded()
    const id = createObject(store, 'line')
    store.moveNodes({ device: { x: 24, y: 24 }, [id]: { x: 480, y: 24 } })
    await vi.advanceTimersByTimeAsync(700)
    expect(saveLayout).toHaveBeenCalledTimes(1)
    expect(Object.keys(saveLayout.mock.calls[0][1].positions)).toEqual(['l1:device'])

    saveVersionWorkspace.mockResolvedValueOnce(workspaceOf(store.structure.value.objectTypes, '2:b'))
    await store.save()
    await vi.advanceTimersByTimeAsync(700)
    expect(saveLayout).toHaveBeenCalledTimes(2)
    expect(saveLayout.mock.calls[1][1].positions).toMatchObject({ 'l1:device': { x: 24, y: 24 }, [`l1:${id}`]: { x: 480, y: 24 } })
  })

  it('只有未入库对象时不发布局请求', async () => {
    getVersionWorkspace.mockResolvedValue(workspaceOf([]))
    const store = await loaded()
    const id = createObject(store, 'line')
    store.moveNodes({ [id]: { x: 480, y: 24 } })
    await vi.advanceTimersByTimeAsync(700)
    expect(saveLayout).not.toHaveBeenCalled()
  })
})
