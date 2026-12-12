// 本体模块请求的查询串拼装：跳过 undefined / null / 空串，数组按逗号拼接，其余转字符串。

export type QueryValue = string | number | boolean | null | undefined | ReadonlyArray<string | number>

export function toQuery(params: Record<string, QueryValue>): string {
  const query = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue
    query.set(key, Array.isArray(value) ? value.join(',') : String(value))
  }
  const text = query.toString()
  return text ? `?${text}` : ''
}
