// 本体函数的模拟执行器：种子里的函数体（表达式/代码文本）与这里的实现一一对应，
// 既用于生成计算属性，也用于图谱编辑器的「测试函数」。

export interface FunctionInput {
  /** object / action_validation 函数的目标对象属性。 */
  object?: Record<string, unknown>
  /** object_set 函数的对象集合属性。 */
  objects?: Record<string, unknown>[]
  params: Record<string, unknown>
}

export type FunctionImpl = (input: FunctionInput) => unknown

const num = (value: unknown) => (typeof value === 'number' ? value : Number(value) || 0)
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function requireObject(input: FunctionInput): Record<string, unknown> {
  if (!input.object) throw new Error('object 函数需要目标对象：请指定 objectInstanceId 或 objectProps')
  return input.object
}

export const FUNCTION_IMPLS: Record<string, FunctionImpl> = {
  'fn-equipment-health-score': (input) => {
    const device = requireObject(input)
    const penalty = device.status === '维修' ? 18 : device.status === '停机' ? 25 : 0
    return clamp(Math.round(100 - num(device.run_hours) / 800 - penalty), 0, 100)
  },
  'fn-equipment-line-availability': (input) => {
    const devices = input.objects ?? []
    if (!devices.length) return 0
    const running = devices.filter((device) => device.status === '运行').length
    return Math.round((running / devices.length) * 1000) / 1000
  },
  'fn-equipment-stop-validation': (input) => {
    const device = requireObject(input)
    const errors: string[] = []
    const reason = typeof input.params.reason === 'string' ? input.params.reason.trim() : ''
    if (reason.length < 4) errors.push('停机原因至少 4 个字')
    if (device.criticality === 'A' && input.params.confirmed !== true) errors.push('A 类关键设备停机需勾选「已与产线确认」')
    if (device.status === '停机') errors.push('设备已处于停机状态')
    return { valid: errors.length === 0, errors }
  },
  'fn-quality-pass-rate': (input) => {
    const batch = requireObject(input)
    const inspected = num(batch.inspected_qty)
    if (inspected <= 0) return null
    return Math.round((1 - num(batch.defect_qty) / inspected) * 1000) / 10
  },
  'fn-energy-peak-share': (input) => {
    const readings = input.objects ?? []
    const total = readings.reduce((sum, item) => sum + num(item.kwh), 0)
    if (total <= 0) return 0
    const peak = readings.filter((item) => item.is_peak === true).reduce((sum, item) => sum + num(item.kwh), 0)
    return Math.round((peak / total) * 1000) / 1000
  },
  'fn-scheduling-delay-days': (input) => {
    const order = requireObject(input)
    const due = Date.parse(String(order.due_date ?? ''))
    const planned = Date.parse(String(order.planned_finish ?? ''))
    if (Number.isNaN(due) || Number.isNaN(planned)) return null
    return Math.max(0, Math.ceil((planned - due) / 86400000))
  },
}
