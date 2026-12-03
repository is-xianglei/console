import { describe, expect, it } from 'vitest'
import type { ScriptExecutionResult } from '@/interfaces/data-integration/model'
import {
  PYTHON_SCRIPT_TEMPLATE,
  SPLIT_KEY,
  canSaveScript,
  checkItems,
  clampSplit,
  draftAction,
  draftKey,
  dragSplit,
  elapsedText,
  exportFileName,
  failedResult,
  formatClock,
  inferColumnTypes,
  inferValueType,
  initialScript,
  isPythonPipeline,
  metricCards,
  nextStepOf,
  parseTracebackLines,
  readDraft,
  readSplit,
  removeDraft,
  resultBadge,
  revertedScript,
  sampleColumnsOf,
  savedScriptOf,
  scriptLineCount,
  stdoutLineCount,
  tidyPythonSource,
  typeBreakdown,
  versionSummary,
  writeDraft,
  writeSplit,
} from './script-model'

function result(patch: Partial<ScriptExecutionResult> = {}): ScriptExecutionResult {
  return {
    ok: true, format_valid: true, format_error: null, row_count: 2, columns: ['id', 'name'],
    sample: [{ id: 1, name: 'a' }, { id: 2, name: 'b' }], stdout: '', error: null, traceback: '', duration_ms: 1234, timeout_seconds: 120,
    ...patch,
  }
}

describe('模板与已保存脚本', () => {
  it('模板以平台约定开头、带演示数据', () => {
    expect(PYTHON_SCRIPT_TEMPLATE.startsWith('# Python 脚本流水线：在此编写取数逻辑（HTTP 请求、数据库查询、文件解析等）。\n')).toBe(true)
    expect(PYTHON_SCRIPT_TEMPLATE).toContain('    {"id": 1, "name": "示例数据 A", "amount": 100.5},')
    expect(PYTHON_SCRIPT_TEMPLATE.endsWith('# result = resp.json()  # 要求响应是 [{"列名": 值}, ...] 的数组对象\n')).toBe(true)
  })

  it('已保存脚本取 definition.python.script；引擎判断', () => {
    expect(savedScriptOf({ definition: { engine: 'python', python: { script: 'x = 1' } } })).toBe('x = 1')
    expect(savedScriptOf({ definition: null })).toBe('')
    expect(isPythonPipeline({ definition: { engine: 'python' } })).toBe(true)
    expect(isPythonPipeline({ definition: { engine: 'n8n' } })).toBe(false)
  })
})

describe('草稿缓存', () => {
  it('读写删：键带流水线 ID，坏数据读成 null', () => {
    writeDraft(7, 'a = 1', new Date('2026-12-02T08:00:00Z'))
    expect(localStorage.getItem(draftKey(7))).toBe(JSON.stringify({ script: 'a = 1', updatedAt: '2026-12-02T08:00:00.000Z' }))
    expect(readDraft(7)).toEqual({ script: 'a = 1', updatedAt: '2026-12-02T08:00:00.000Z' })
    removeDraft(7)
    expect(readDraft(7)).toBeNull()
    localStorage.setItem(draftKey(8), '{oops')
    expect(readDraft(8)).toBeNull()
    localStorage.setItem(draftKey(9), JSON.stringify({ script: 1 }))
    expect(readDraft(9)).toBeNull()
  })

  it('存储不可用时静默跳过', () => {
    const broken = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('full') }, removeItem: () => { throw new Error('denied') } }
    expect(readDraft(1, broken)).toBeNull()
    expect(() => writeDraft(1, 'x', new Date(), broken)).not.toThrow()
    expect(() => removeDraft(1, broken)).not.toThrow()
  })

  it('初始内容：都没有用模板；草稿与已保存不同时恢复草稿；其余用已保存', () => {
    expect(initialScript('', null)).toEqual({ script: PYTHON_SCRIPT_TEMPLATE, restoredAt: null })
    expect(initialScript('saved', { script: 'draft', updatedAt: 't' })).toEqual({ script: 'draft', restoredAt: 't' })
    expect(initialScript('saved', { script: 'saved', updatedAt: 't' })).toEqual({ script: 'saved', restoredAt: null })
    expect(initialScript('saved', null)).toEqual({ script: 'saved', restoredAt: null })
    expect(revertedScript('')).toBe(PYTHON_SCRIPT_TEMPLATE)
    expect(revertedScript('saved')).toBe('saved')
  })

  it('草稿动作：已发布不动；没改过的模板不算草稿；有修改才写', () => {
    expect(draftAction({ script: 'x', saved: '', published: true })).toBe('skip')
    expect(draftAction({ script: PYTHON_SCRIPT_TEMPLATE, saved: '', published: false })).toBe('remove')
    expect(draftAction({ script: 'saved', saved: 'saved', published: false })).toBe('remove')
    expect(draftAction({ script: 'edited', saved: 'saved', published: false })).toBe('write')
    expect(draftAction({ script: '', saved: '', published: false })).toBe('skip')
  })
})

describe('分栏比例', () => {
  it('缺省 50，只认 30～70，写入时取整并限制范围', () => {
    expect(readSplit()).toBe(50)
    localStorage.setItem(SPLIT_KEY, '80')
    expect(readSplit()).toBe(50)
    writeSplit(64.6)
    expect(localStorage.getItem(SPLIT_KEY)).toBe('65')
    expect(readSplit()).toBe(65)
    expect(clampSplit(12)).toBe(30)
  })

  it('拖拽：位移占容器宽度的百分比，宽度为 0 时不变', () => {
    expect(dragSplit(50, 100, 1000)).toBe(60)
    expect(dragSplit(50, -500, 1000)).toBe(30)
    expect(dragSplit(55, 100, 0)).toBe(55)
  })
})

describe('格式化与 traceback', () => {
  it('Tab 换 4 空格、去行尾空白、压缩连续空行、去开头空行、文末一个换行', () => {
    expect(tidyPythonSource('\n\nif x:\n\tprint(1)   \n\n\n\n\ny = 2\u00a0\n\n')).toBe('if x:\n    print(1)\n\n\ny = 2\n')
    expect(tidyPythonSource('')).toBe('\n')
  })

  it('只取 <string> 里的行号，去重升序', () => {
    const traceback = [
      'Traceback (most recent call last):',
      '  File "<string>", line 12, in <module>',
      '  File "/usr/lib/python3/json.py", line 99, in loads',
      '  File "<string>", line 3, in helper',
      '  File "<string>", line 12, in <module>',
    ].join('\n')
    expect(parseTracebackLines(traceback)).toEqual([3, 12])
    expect(parseTracebackLines('no lines')).toEqual([])
  })
})

describe('列类型推断', () => {
  it('单值：空值、布尔、整数、小数、时间、文本', () => {
    expect(inferValueType(null)).toBe('null')
    expect(inferValueType(' NaN ')).toBe('null')
    expect(inferValueType(true)).toBe('boolean')
    expect(inferValueType('yes')).toBe('boolean')
    expect(inferValueType(3)).toBe('integer')
    expect(inferValueType('1,234')).toBe('integer')
    expect(inferValueType(1.5)).toBe('float')
    expect(inferValueType('1e3')).toBe('float')
    expect(inferValueType('2026-12-02')).toBe('timestamp')
    expect(inferValueType('2026-12-02T08:00')).toBe('timestamp')
    expect(inferValueType('hello')).toBe('string')
  })

  it('投票：小数票吸收整数票；平票取更具体的；全空为文本；只看前 10 行', () => {
    const rows = [
      { amount: 100.5, flag: 'true', mixed: 'a', empty: null, late: 'x' },
      { amount: 200.0, flag: 'false', mixed: 1, empty: null, late: 'y' },
    ]
    expect(inferColumnTypes(rows, ['amount', 'flag', 'mixed', 'empty'])).toEqual({ amount: 'float', flag: 'boolean', mixed: 'integer', empty: 'string' })
    const many = [...Array.from({ length: 10 }, () => ({ v: 'text' })), ...Array.from({ length: 20 }, () => ({ v: 1 }))]
    expect(inferColumnTypes(many, ['v'])).toEqual({ v: 'string' })
  })

  it('样本列：优先接口返回，空时取前 20 行键的并集；类型概览', () => {
    expect(sampleColumnsOf(null)).toEqual([])
    expect(sampleColumnsOf(result())).toEqual(['id', 'name'])
    expect(sampleColumnsOf(result({ columns: [], sample: [{ a: 1 }, { b: 2, a: 3 }] }))).toEqual(['a', 'b'])
    expect(typeBreakdown(['id', 'name', 'n2'], { id: 'integer', name: 'string', n2: 'string' })).toEqual({ kinds: 2, text: '整数 1 · 文本 2' })
  })
})

describe('保存门槛与结果面板', () => {
  const base = { loaded: true, published: false, executing: false, saving: false, script: 'x = 1', validatedScript: 'x = 1' }

  it('保存门槛五项都要满足', () => {
    expect(canSaveScript(base)).toBe(true)
    expect(canSaveScript({ ...base, published: true })).toBe(false)
    expect(canSaveScript({ ...base, executing: true })).toBe(false)
    expect(canSaveScript({ ...base, validatedScript: 'x = 2' })).toBe(false)
    expect(canSaveScript({ ...base, validatedScript: null })).toBe(false)
    expect(canSaveScript({ ...base, script: '  ', validatedScript: '  ' })).toBe(false)
    expect(canSaveScript({ ...base, loaded: false })).toBe(false)
  })

  it('下一步横幅：保存成功提示发布，执行通过但未保存提示保存，已发布不显示', () => {
    const ok = result()
    expect(nextStepOf({ published: false, showNextSteps: true, resultKind: 'save', result: ok, dirty: false })).toBe('publish')
    expect(nextStepOf({ published: false, showNextSteps: false, resultKind: 'save', result: ok, dirty: true })).toBe('save')
    expect(nextStepOf({ published: false, showNextSteps: true, resultKind: 'execute', result: ok, dirty: false })).toBeNull()
    expect(nextStepOf({ published: true, showNextSteps: true, resultKind: 'save', result: ok, dirty: true })).toBeNull()
    expect(nextStepOf({ published: false, showNextSteps: true, resultKind: 'save', result: result({ format_valid: false }), dirty: true })).toBeNull()
  })

  it('三项检查', () => {
    expect(checkItems({ script: '', executedScript: null, result: null }).map((item) => item.tone)).toEqual(['idle', 'idle', 'idle'])
    expect(checkItems({ script: 'a', executedScript: 'a', result: result() }).map((item) => item.tone)).toEqual(['pass', 'pass', 'pass'])
    expect(checkItems({ script: 'b', executedScript: 'a', result: result({ format_valid: false }) }).map((item) => item.tone)).toEqual(['pass', 'idle', 'warn'])
    expect(checkItems({ script: 'a', executedScript: 'a', result: result({ ok: false }) })[2]?.tone).toBe('fail')
  })

  it('结果徽章按执行 / 保存区分', () => {
    expect(resultBadge(null, 'execute')).toMatchObject({ label: '尚未执行', tone: 'idle' })
    expect(resultBadge(result(), 'execute').label).toBe('执行成功 · 输出格式校验通过')
    expect(resultBadge(result(), 'save').label).toBe('保存成功 · 输出格式校验通过')
    expect(resultBadge(result({ format_valid: false }), 'execute')).toMatchObject({ label: '执行成功，但输出格式不符合平台要求', tone: 'warning' })
    expect(resultBadge(result({ ok: false }), 'save')).toMatchObject({ label: '保存失败', tone: 'error' })
    expect(resultBadge(failedResult('执行请求失败'), 'execute')).toMatchObject({ label: '执行失败', tone: 'error' })
  })

  it('指标卡：行数千分位、耗时一位小数、列类型种数与明细', () => {
    const cards = metricCards(result({ row_count: 12345 }), ['id', 'name'], { id: 'integer', name: 'string' })
    expect(cards.map((card) => card.value)).toEqual(['12,345', '2', '1.2s', '2 种'])
    expect(cards[3]?.sub).toBe('整数 1 · 文本 1')
    expect(metricCards(result({ columns: [] }), [], {})[3]?.value).toBe('-')
  })

  it('计时、行数、时间与导出文件名', () => {
    expect(elapsedText(3, null, 'header')).toBe('已执行 3s')
    expect(elapsedText(3, 120, 'header')).toBe('已执行 3s / 120s')
    expect(elapsedText(3, 120, 'panel')).toBe('已执行 3s / 上限 120s')
    expect(stdoutLineCount('a\nb')).toBe(2)
    expect(scriptLineCount('a\nb\n')).toBe(3)
    const local = new Date(2026, 11, 2, 9, 5, 7)
    expect(formatClock(local.toISOString())).toBe('09:05:07')
    expect(formatClock('bad')).toBe('bad')
    expect(formatClock(null)).toBe('')
    expect(exportFileName(local)).toBe('python_script_202612020905.py')
    expect(versionSummary({ row_count: 1200, output_columns: ['a', 'b'], duration_ms: 860 })).toBe('1,200 行 · 2 列 · 0.9s')
  })
})
