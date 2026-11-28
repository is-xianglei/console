// 模拟数据用的确定性随机数与日期工具：同一种子永远得到同一序列，页面每天打开都有「近 7 天」数据。

/** mulberry32：32 位种子的小型伪随机数发生器。 */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** FNV-1a 字符串哈希，用作种子与快照指纹。 */
export function hashString(value: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** 8 位十六进制指纹。 */
export function fingerprint(value: unknown): string {
  return hashString(JSON.stringify(value)).toString(16).padStart(8, '0')
}

export interface Random {
  next: () => number
  int: (min: number, max: number) => number
  float: (min: number, max: number, digits?: number) => number
  pick: <T>(items: readonly T[]) => T
  chance: (probability: number) => boolean
  /** 按权重挑选：[[值, 权重], ...]。 */
  weighted: <T>(entries: ReadonlyArray<readonly [T, number]>) => T
  shuffle: <T>(items: readonly T[]) => T[]
}

export function createRandom(seed: string | number): Random {
  const next = mulberry32(typeof seed === 'number' ? seed : hashString(seed))
  const random: Random = {
    next,
    int: (min, max) => Math.floor(next() * (max - min + 1)) + min,
    float: (min, max, digits = 1) => Number((next() * (max - min) + min).toFixed(digits)),
    pick: (items) => items[Math.floor(next() * items.length)],
    chance: (probability) => next() < probability,
    weighted: (entries) => {
      const total = entries.reduce((sum, [, weight]) => sum + weight, 0)
      let roll = next() * total
      for (const [value, weight] of entries) {
        roll -= weight
        if (roll < 0) return value
      }
      return entries[entries.length - 1][0]
    },
    shuffle: (items) => {
      const copy = [...items]
      for (let index = copy.length - 1; index > 0; index -= 1) {
        const swap = Math.floor(next() * (index + 1))
        ;[copy[index], copy[swap]] = [copy[swap], copy[index]]
      }
      return copy
    },
  }
  return random
}

const DAY_MS = 24 * 60 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000

/** now 往前推 days 天（可带小数），返回 ISO 时间。 */
export function daysAgo(now: Date, days: number): string {
  return new Date(now.getTime() - days * DAY_MS).toISOString()
}

export function hoursAgo(now: Date, hours: number): string {
  return new Date(now.getTime() - hours * HOUR_MS).toISOString()
}

export function addHours(iso: string, hours: number): string {
  return new Date(new Date(iso).getTime() + hours * HOUR_MS).toISOString()
}

/** UTC 日期 YYYY-MM-DD。 */
export function utcDate(value: Date | string): string {
  return (typeof value === 'string' ? new Date(value) : value).toISOString().slice(0, 10)
}

/** 从 start 到 end（含）的 UTC 日期列表。 */
export function utcDateRange(start: string, end: string): string[] {
  const dates: string[] = []
  const cursor = new Date(`${start}T00:00:00Z`)
  const last = new Date(`${end}T00:00:00Z`)
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return dates
}

export function isBefore(a: string, b: string): boolean {
  return new Date(a).getTime() < new Date(b).getTime()
}
