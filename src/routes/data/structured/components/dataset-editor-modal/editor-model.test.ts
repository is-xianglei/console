import { describe, expect, it } from 'vitest'
import {
  buildRowEditPayload,
  changeSummary,
  columnLabel,
  columnMinWidth,
  displayWidth,
  editorPageText,
  fallbackMeta,
  hasRowOperations,
  jsonShape,
  reloadOffsetAfterSave,
  saveSuccessText,
  toEditableRows,
  togglePkDraft,
  validateCellValue,
  validateEdits,
  type ColumnMeta,
} from './editor-model'

function meta(type: ColumnMeta['type'], patch: Partial<ColumnMeta> = {}): ColumnMeta {
  return { name: 'c', display_name: '', type, nullable: true, is_primary_key: false, sample_values: [], ...patch }
}

describe('逐格校验', () => {
  it('非空与各类型的规则', () => {
    expect(validateCellValue('  ', meta('string', { nullable: false }))).toBe('此列不允许为空')
    expect(validateCellValue('', meta('integer'))).toBe('')
    expect(validateCellValue('1,234', meta('integer'))).toBe('')
    expect(validateCellValue('1.5', meta('integer'))).toBe('请输入整数')
    expect(validateCellValue('1,234.5', meta('float'))).toBe('')
    expect(validateCellValue('abc', meta('float'))).toBe('请输入数字')
    expect(validateCellValue('YES', meta('boolean'))).toBe('')
    expect(validateCellValue('是', meta('boolean'))).toBe('请输入 true / false、yes / no 或 1 / 0')
    expect(validateCellValue('2026/1/2 10:00', meta('timestamp'))).toBe('')
    expect(validateCellValue('12-31-2026', meta('timestamp'))).toBe('')
    expect(validateCellValue('20261231', meta('timestamp'))).toBe('')
    expect(validateCellValue('昨天', meta('timestamp'))).toBe('请输入有效日期或时间')
    expect(validateCellValue('{bad', meta('json'))).toBe('请输入合法 JSON')
    expect(validateCellValue('任意', undefined)).toBe('')
  })

  it('json 列按样本值要求数组或对象', () => {
    expect(jsonShape(meta('json', { sample_values: ['', '["a"]'] }))).toBe('array')
    expect(jsonShape(meta('json', { sample_values: [{ k: 1 }] }))).toBe('object')
    expect(jsonShape(meta('json', { sample_values: ['not json'] }))).toBeNull()
    expect(validateCellValue('{"a":1}', meta('json', { sample_values: [['x']] }))).toBe('此列要求 JSON 数组，例如 ["a", "b"]')
    expect(validateCellValue('[1]', meta('json', { sample_values: ['{"k":1}'] }))).toBe('此列要求 JSON 对象，例如 {"key": "value"}')
  })

  it('保存前校验：跳过已删除行，新增行没有字段信息时按文本、主键必填，只报第一个错误', () => {
    const rows = toEditableRows([{ id: '1', qty: 'x' }, { id: '2', qty: 'y' }], ['id', 'qty'])
    rows[1].deleted = true
    const result = validateEdits({
      rows,
      inserts: [{ id: '', qty: '3' }],
      columns: ['id', 'qty'],
      schema: { qty: meta('integer', { name: 'qty', display_name: '数量' }) },
      pkCols: ['id'],
      offset: 50,
    })
    expect(result.problems).toEqual({ 'row:0:qty': '请输入整数', 'insert:0:id': '此列不允许为空' })
    expect(result.first).toBe('第 51 行的「数量（qty）」请输入整数')
    const onlyInsert = validateEdits({ rows: [], inserts: [{ id: '' }], columns: ['id'], schema: {}, pkCols: ['id'], offset: 0 })
    expect(onlyInsert.first).toBe('新增行 1的「id」此列不允许为空')
    expect(fallbackMeta('name', ['id'])).toMatchObject({ type: 'string', nullable: true })
  })
})

describe('请求体与改动统计', () => {
  it('修改只带改过的非主键列，删除带主键原值，新增带全部列且不过滤空行', () => {
    const rows = toEditableRows([{ id: 1, name: 'A', qty: 1 }, { id: 2, name: 'B', qty: 2 }, { id: 3, name: 'C', qty: 3 }], ['id', 'name', 'qty'])
    rows[0].cur.name = 'A2'
    rows[1].deleted = true
    rows[1].cur.name = 'ignored'
    const inserts = [{ id: '', name: '', qty: '' }]
    expect(changeSummary(rows, inserts, ['id', 'name', 'qty'])).toEqual({ updated: 1, inserted: 1, deleted: 1, total: 3 })
    const payload = buildRowEditPayload({ rows, inserts, columns: ['id', 'name', 'qty'], pkCols: ['id'], baseVersionNo: 7 })
    expect(payload).toEqual({
      base_version_no: 7,
      updates: [{ key: { id: '1' }, values: { name: 'A2' } }],
      deletes: [{ key: { id: '2' } }],
      inserts: [{ values: { id: '', name: '', qty: '' } }],
    })
    expect(hasRowOperations(payload)).toBe(true)
    expect(hasRowOperations({ base_version_no: 1, updates: [], deletes: [], inserts: [] })).toBe(false)
  })

  it('保存文案与保存后的页码', () => {
    expect(saveSuccessText({ version_no: 4, updated: 1, inserted: 2, deleted: 0 })).toBe('已保存为 v4：修改 1 行，新增 2 行，删除 0 行')
    expect(reloadOffsetAfterSave(100, 60, 50)).toBe(50)
    expect(reloadOffsetAfterSave(0, 0, 50)).toBe(0)
    expect(reloadOffsetAfterSave(50, 500, 50)).toBe(50)
  })
})

describe('列与分页', () => {
  it('列标签与最小宽度（中日韩字符按 2，限制 14～36）', () => {
    expect(columnLabel({ display_name: '设备名称' }, 'device')).toBe('设备名称（device）')
    expect(columnLabel({ display_name: 'device' }, 'device')).toBe('device')
    expect(columnLabel(undefined, 'device')).toBe('device')
    expect(displayWidth('设备a')).toBe(5)
    expect(columnMinWidth(['a'])).toBe(14)
    expect(columnMinWidth(['设备名称（device）'])).toBe(22)
    expect(columnMinWidth(['x'.repeat(80)])).toBe(36)
  })

  it('底栏页码文案', () => {
    expect(editorPageText(0, 50, 120, 50)).toBe('第 1 / 3 页 · 1–50 / 120 行')
    expect(editorPageText(100, 20, 120, 50)).toBe('第 3 / 3 页 · 101–120 / 120 行')
    expect(editorPageText(0, 0, 0, 50)).toBe('第 1 / 1 页 · 0 / 0 行')
  })

  it('主键声明按点选顺序切换', () => {
    expect(togglePkDraft(['b'], 'a')).toEqual(['b', 'a'])
    expect(togglePkDraft(['b', 'a'], 'b')).toEqual(['a'])
  })
})
