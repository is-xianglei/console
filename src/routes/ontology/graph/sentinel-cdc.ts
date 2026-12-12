// 变化执行链（CDC）状态块的展示文案：照 OpenOntology SentinelRuntimeStatus.tsx。

import type { SentinelCdcStatus } from '@/interfaces/ontology/model'

export type CdcTone = 'error' | 'warning' | 'success'

/** 状态块只列这五种在途或失败的条数，completed 不列（同参考）。 */
const COUNTED_STATUSES = ['held', 'pending', 'processing', 'retry', 'dead'] as const

/** 异常优先，其次处理中，最后正常。 */
export function cdcHeadline(status: Pick<SentinelCdcStatus, 'healthy' | 'quiescent'>): { title: string; tone: CdcTone } {
  if (!status.healthy) return { title: '变化执行链异常', tone: 'error' }
  if (!status.quiescent) return { title: '变化执行链处理中', tone: 'warning' }
  return { title: '变化执行链正常', tone: 'success' }
}

export function cdcCountsLine(status: Pick<SentinelCdcStatus, 'worker_alive' | 'durable'>): string {
  return [
    `Worker：${status.worker_alive ? '运行中' : '未运行'}`,
    ...COUNTED_STATUSES.map((key) => `${key} ${status.durable[key] ?? 0}`),
  ].join(' · ')
}

/** 进程内最近一轮的错误优先，其次是最近一条带错误的事件。 */
export function cdcLatestError(status: Pick<SentinelCdcStatus, 'last_error' | 'last_errors'>): string | null {
  return status.last_error || status.last_errors[0]?.error || null
}
