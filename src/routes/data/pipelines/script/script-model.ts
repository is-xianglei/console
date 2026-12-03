// Python 脚本页的纯逻辑：默认模板、草稿缓存、分栏比例、初始内容、格式化整理、traceback 行号、
// 列类型投票推断、保存门槛、结果面板的徽章 / 检查项 / 指标卡、导出文件名。

import type { Pipeline, ScriptExecutionResult } from '@/interfaces/data-integration/model'
import { pipelineEngine } from '../pipeline-model'

/** 默认模板原文（照参考）。 */
export const PYTHON_SCRIPT_TEMPLATE = `# Python 脚本流水线：在此编写取数逻辑（HTTP 请求、数据库查询、文件解析等）。
#
# 平台约定：把最终结果赋值给变量 result，类型为 list[dict]——
# 每行一个 {"列名": 值} 对象（与关系型数据库一行一列同构），
# 平台将按此输出写入数据资产湖；pandas DataFrame 也可直接赋值。
#
# 执行环境自带 requests / httpx / pandas / pymysql / openpyxl 等依赖库。

# 默认演示数据：不做任何修改直接点击「执行」，即可看到平台要求的输出格式
result = [
    {"id": 1, "name": "示例数据 A", "amount": 100.5},
    {"id": 2, "name": "示例数据 B", "amount": 200.0},
]

# 示例：HTTP 取数——把 URL 换成你的真实数据源后，删除上方演示数据并取消注释
# import requests
#
# resp = requests.get("https://your-data-source.example.com/api/data", timeout=30)
# resp.raise_for_status()
# result = resp.json()  # 要求响应是 [{"列名": 值}, ...] 的数组对象
`

export const EDITOR_PLACEHOLDER = '# 在此编写取数脚本，最终结果赋值给 result'

/** 样本表只显示前 20 行。 */
export const PREVIEW_ROWS = 20

/** 草稿防抖。 */
export const DRAFT_DEBOUNCE_MS = 500

export function isPythonPipeline(pipeline: Pick<Pipeline, 'definition' | 'engine'>): boolean {
  return pipelineEngine(pipeline) === 'python'
}

/** 已保存的脚本：definition.python.script，没有时为空串。 */
export function savedScriptOf(pipeline: Pick<Pipeline, 'definition'>): string {
  return pipeline.definition?.python?.script || ''
}

// ============================================================
// 草稿缓存（localStorage，存储满或被禁用时静默跳过）
// ============================================================

export interface ScriptDraft {
  script: string
  /** ISO 时间。 */
  updatedAt: string
}

export function draftKey(pipelineId: number | string): string {
  return `ob:python-script-draft:${pipelineId}`
}

export function readDraft(pipelineId: number | string, storage: Pick<Storage, 'getItem'> = localStorage): ScriptDraft | null {
  try {
    const raw = storage.getItem(draftKey(pipelineId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<ScriptDraft> | null
    return parsed && typeof parsed.script === 'string'
      ? { script: parsed.script, updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '' }
      : null
  } catch {
    return null
  }
}

export function writeDraft(pipelineId: number | string, script: string, now = new Date(), storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(draftKey(pipelineId), JSON.stringify({ script, updatedAt: now.toISOString() } satisfies ScriptDraft))
  } catch {
    // 存储满等异常不影响编辑
  }
}

export function removeDraft(pipelineId: number | string, storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(draftKey(pipelineId))
  } catch {
    // 忽略
  }
}

/**
 * 编辑后草稿怎么处理：已发布不动；内容等于「放弃修改」会回到的内容（已保存脚本，没有时是模板）时删掉草稿；
 * 有未保存修改时写入。参考只看 dirty，没保存过的流水线打开模板就会被当成草稿，下次进来误报「已恢复草稿」。
 */
export function draftAction(input: { script: string; saved: string; published: boolean }): 'write' | 'remove' | 'skip' {
  if (input.published) return 'skip'
  if (input.script === revertedScript(input.saved)) return 'remove'
  return input.script !== input.saved ? 'write' : 'skip'
}

/**
 * 编辑器初始内容：没有已保存脚本也没有草稿时用模板；有草稿且与已保存不同时用草稿并提示恢复；
 * 其余用已保存脚本。
 */
export function initialScript(saved: string, draft: ScriptDraft | null): { script: string; restoredAt: string | null } {
  if (!saved && !draft) return { script: PYTHON_SCRIPT_TEMPLATE, restoredAt: null }
  if (draft && draft.script !== saved) return { script: draft.script, restoredAt: draft.updatedAt }
  return { script: saved, restoredAt: null }
}

/** 放弃修改 / 放弃草稿后回到已保存脚本，没有已保存脚本时用模板。 */
export function revertedScript(saved: string): string {
  return saved || PYTHON_SCRIPT_TEMPLATE
}

// ============================================================
// 分栏比例
// ============================================================

export const SPLIT_KEY = 'ob:python-script-split-v1'
export const SPLIT_DEFAULT = 50
export const SPLIT_MIN = 30
export const SPLIT_MAX = 70

export function clampSplit(value: number): number {
  return Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, Math.round(value)))
}

/** 读分栏比例：不在 30～70 之间或读不到时用 50。 */
export function readSplit(storage: Pick<Storage, 'getItem'> = localStorage): number {
  try {
    const raw = Number(storage.getItem(SPLIT_KEY))
    return raw >= SPLIT_MIN && raw <= SPLIT_MAX ? raw : SPLIT_DEFAULT
  } catch {
    return SPLIT_DEFAULT
  }
}

export function writeSplit(value: number, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(SPLIT_KEY, String(clampSplit(value)))
  } catch {
    // 忽略
  }
}

/** 拖拽中的新比例：起点比例 + 位移占容器宽度的百分比，限制在 30～70。 */
export function dragSplit(startPercent: number, deltaX: number, containerWidth: number): number {
  if (containerWidth <= 0) return clampSplit(startPercent)
  return clampSplit(startPercent + (deltaX / containerWidth) * 100)
}

// ============================================================
// 格式化与 traceback
// ============================================================

/**
 * 轻量整理（缩进由编辑器 indentSelection 完成）：Tab → 4 空格、去行尾空白、3 个及以上连续空行压成 2 行、
 * 去掉开头空行、文末只留一个换行。
 */
export function tidyPythonSource(source: string): string {
  const lines = source.replace(/\t/g, '    ').split('\n')
  const out: string[] = []
  let blankRun = 0
  for (const line of lines) {
    const trimmed = line.replace(/[ \u00a0]+$/g, '')
    if (trimmed === '') {
      blankRun += 1
      if (blankRun > 2) continue
      out.push('')
    } else {
      blankRun = 0
      out.push(trimmed)
    }
  }
  while (out.length > 0 && out[0] === '') out.shift()
  while (out.length > 0 && out[out.length - 1] === '') out.pop()
  return `${out.join('\n')}\n`
}

const TRACEBACK_LINE_RE = /File "<string>", line (\d+)/g

/** 从 traceback 里取用户脚本的行号（编译文件名 <string>），去重升序。 */
export function parseTracebackLines(traceback: string): number[] {
  const lines = new Set<number>()
  for (const match of traceback.matchAll(TRACEBACK_LINE_RE)) {
    const line = Number(match[1])
    if (Number.isInteger(line) && line > 0) lines.add(line)
  }
  return [...lines].sort((a, b) => a - b)
}

// ============================================================
// 列类型推断（与后端 SchemaInferenceStep 同一口径）
// ============================================================

export type InferredType = 'string' | 'integer' | 'float' | 'boolean' | 'timestamp' | 'null'

export const TYPE_LABELS: Record<InferredType, string> = {
  string: '文本',
  integer: '整数',
  float: '小数',
  boolean: '布尔',
  timestamp: '时间',
  null: '空',
}

const DATE_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}|^\d{1,2}[-/]\d{1,2}[-/]\d{4}|^\d{4}\d{2}\d{2}$|^\d{4}[-/]\d{2}[-/]\d{2}[T ]\d{2}:\d{2}/
const INT_RE = /^[+-]?\d+$/
const FLOAT_RE = /^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/

/** 单个值的类型；空值为 null 类型（投票时跳过）。 */
export function inferValueType(value: unknown): InferredType {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'boolean') return 'boolean'
  if (typeof value === 'number') return Number.isInteger(value) ? 'integer' : 'float'
  const text = String(value).trim()
  if (!text || ['none', 'null', 'nan'].includes(text.toLowerCase())) return 'null'
  if (DATE_RE.test(text)) return 'timestamp'
  if (['true', 'false', 'yes', 'no', '1', '0'].includes(text.toLowerCase())) return 'boolean'
  const normalized = text.replace(/,/g, '')
  if (INT_RE.test(normalized)) return 'integer'
  if (FLOAT_RE.test(normalized)) return 'float'
  return 'string'
}

const TYPE_PRIORITY: readonly InferredType[] = ['timestamp', 'integer', 'float', 'boolean', 'string', 'null']

/**
 * 每列取前若干行投票：票数多者胜，平票取更具体的类型；同一列出现小数票时整数票并入小数
 * （JS 里 200.0 会投整数票）。全是空值的列为文本。
 */
export function inferColumnTypes(rows: readonly Record<string, unknown>[], columns: readonly string[], sampleSize = 10): Record<string, InferredType> {
  const sample = rows.slice(0, sampleSize)
  const result: Record<string, InferredType> = {}
  for (const column of columns) {
    const votes = new Map<InferredType, number>()
    for (const row of sample) {
      const type = inferValueType(row[column])
      if (type === 'null') continue
      votes.set(type, (votes.get(type) ?? 0) + 1)
    }
    if (votes.has('float') && votes.has('integer')) {
      votes.set('float', (votes.get('float') ?? 0) + (votes.get('integer') ?? 0))
      votes.delete('integer')
    }
    let best: InferredType = 'string'
    let bestCount = 0
    let bestRank = -Infinity
    for (const [type, count] of votes) {
      const rank = -TYPE_PRIORITY.indexOf(type)
      if (count > bestCount || (count === bestCount && rank > bestRank)) {
        best = type
        bestCount = count
        bestRank = rank
      }
    }
    result[column] = votes.size === 0 ? 'string' : best
  }
  return result
}

/** 样本表的列：优先接口返回的 columns，为空时取前 20 行样本所有键的并集。 */
export function sampleColumnsOf(result: ScriptExecutionResult | null): string[] {
  if (!result) return []
  if (result.columns.length) return result.columns
  const columns: string[] = []
  for (const row of result.sample.slice(0, PREVIEW_ROWS)) {
    for (const key of Object.keys(row)) {
      if (!columns.includes(key)) columns.push(key)
    }
  }
  return columns
}

/** 列类型概览：种数与「整数 1 · 文本 1」，按首次出现的顺序。 */
export function typeBreakdown(columns: readonly string[], types: Record<string, InferredType>): { kinds: number; text: string } {
  const counts = new Map<InferredType, number>()
  for (const column of columns) {
    const type = types[column]
    if (type) counts.set(type, (counts.get(type) ?? 0) + 1)
  }
  return {
    kinds: counts.size,
    text: [...counts.entries()].map(([type, count]) => `${TYPE_LABELS[type]} ${count}`).join(' · '),
  }
}

// ============================================================
// 保存门槛与结果面板
// ============================================================

export type ResultKind = 'execute' | 'save'

/** 保存门槛：已加载、未发布、不在执行或保存中、当前内容执行成功且格式合法、非空。 */
export function canSaveScript(input: {
  loaded: boolean
  published: boolean
  executing: boolean
  saving: boolean
  script: string
  validatedScript: string | null
}): boolean {
  return input.loaded
    && !input.published
    && !input.executing
    && !input.saving
    && input.validatedScript !== null
    && input.validatedScript === input.script
    && input.script.trim().length > 0
}

/** 结果是否「执行成功且格式合法」。 */
export function isValidResult(result: ScriptExecutionResult | null): boolean {
  return Boolean(result?.ok && result.format_valid)
}

/**
 * 下一步横幅：保存成功后提示去发布向导（可点「知道了」收起）；执行通过但还有未保存修改时提示先保存。
 * 已发布不显示。
 */
export function nextStepOf(input: {
  published: boolean
  showNextSteps: boolean
  resultKind: ResultKind
  result: ScriptExecutionResult | null
  dirty: boolean
}): 'publish' | 'save' | null {
  if (input.published || !isValidResult(input.result)) return null
  if (input.showNextSteps && input.resultKind === 'save') return 'publish'
  return input.dirty ? 'save' : null
}

export type CheckTone = 'pass' | 'fail' | 'warn' | 'idle'

export interface CheckItem {
  label: string
  tone: CheckTone
}

/** 三项检查：脚本非空、已执行当前内容、输出格式符合规范。 */
export function checkItems(input: { script: string; executedScript: string | null; result: ScriptExecutionResult | null }): CheckItem[] {
  const nonEmpty = input.script.trim().length > 0
  const executedCurrent = nonEmpty && input.executedScript === input.script
  let formatTone: CheckTone = 'idle'
  if (input.result) formatTone = !input.result.ok ? 'fail' : input.result.format_valid ? 'pass' : 'warn'
  return [
    { label: '脚本非空', tone: nonEmpty ? 'pass' : 'idle' },
    { label: '已执行当前内容', tone: executedCurrent ? 'pass' : 'idle' },
    { label: '输出格式符合规范', tone: formatTone },
  ]
}

export interface ResultBadge {
  label: string
  tone: 'idle' | 'success' | 'warning' | 'error'
  icon: string
}

/** 校验结果卡右上的徽章。 */
export function resultBadge(result: ScriptExecutionResult | null, kind: ResultKind): ResultBadge {
  if (!result) return { label: '尚未执行', tone: 'idle', icon: 'i-lucide-circle' }
  if (isValidResult(result)) return { label: `${kind === 'save' ? '保存成功' : '执行成功'} · 输出格式校验通过`, tone: 'success', icon: 'i-lucide-circle-check' }
  if (result.ok) return { label: '执行成功，但输出格式不符合平台要求', tone: 'warning', icon: 'i-lucide-triangle-alert' }
  return { label: kind === 'save' ? '保存失败' : '执行失败', tone: 'error', icon: 'i-lucide-circle-x' }
}

export interface MetricCard {
  label: string
  value: string
  /** 带数据的副行，同时作为悬停提示。 */
  sub: string
}

/** 四张指标卡：输出行数、输出列数、执行耗时、列类型。 */
export function metricCards(result: ScriptExecutionResult, columns: readonly string[], types: Record<string, InferredType>): MetricCard[] {
  const breakdown = typeBreakdown(columns, types)
  return [
    { label: '输出行数', value: result.row_count.toLocaleString('zh-CN'), sub: '' },
    { label: '输出列数', value: String(result.columns.length), sub: '' },
    { label: '执行耗时', value: `${(result.duration_ms / 1000).toFixed(1)}s`, sub: '' },
    { label: '列类型', value: columns.length ? `${breakdown.kinds} 种` : '-', sub: breakdown.text },
  ]
}

/** HTTP 层失败（不是脚本报错）时的结果：ok=false、只有 error。 */
export function failedResult(error: string): ScriptExecutionResult {
  return {
    ok: false,
    format_valid: false,
    format_error: null,
    row_count: 0,
    columns: [],
    sample: [],
    stdout: '',
    error,
    traceback: '',
    duration_ms: 0,
  }
}

/** 头部计时「已执行 Ns / Ms」，结果区计时「已执行 Ns / 上限 Ms」；第一次执行前不知道时限。 */
export function elapsedText(seconds: number, limit: number | null, variant: 'header' | 'panel'): string {
  if (!limit) return `已执行 ${seconds}s`
  return variant === 'header' ? `已执行 ${seconds}s / ${limit}s` : `已执行 ${seconds}s / 上限 ${limit}s`
}

/** stdout 行数。 */
export function stdoutLineCount(stdout: string): number {
  return stdout.split('\n').length
}

/** 编辑器行数。 */
export function scriptLineCount(script: string): number {
  return script.split('\n').length
}

const pad = (value: number) => String(value).padStart(2, '0')

/** 草稿恢复时间、最近保存时间：HH:mm:ss（本地时区）；解析不了时原样。 */
export function formatClock(iso: string | null | undefined): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/** 导出文件名：python_script_YYYYMMDDHHmm.py。 */
export function exportFileName(now = new Date()): string {
  return `python_script_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}.py`
}

/** 历史版本一行的摘要：「{行数} 行 · {列数} 列 · {x.x}s」。 */
export function versionSummary(version: { row_count: number; output_columns: readonly string[]; duration_ms: number }): string {
  return `${version.row_count.toLocaleString('zh-CN')} 行 · ${version.output_columns.length} 列 · ${(version.duration_ms / 1000).toFixed(1)}s`
}
