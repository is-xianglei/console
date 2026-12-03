// 迁移任务弹窗的纯逻辑：状态徽标、行数，以及判断这一轮是否该广播「数据资产变更」。

import type { DatasetMigrationJob, DatasetMigrationStatus } from '@/interfaces/data-integration/model'

/** 打开期间的轮询间隔与每次拉取条数。 */
export const MIGRATION_POLL_MS = 2000
export const MIGRATION_LIST_LIMIT = 20

const ACTIVE: ReadonlySet<DatasetMigrationStatus> = new Set(['queued', 'running'])

export function isActiveMigration(status: DatasetMigrationStatus): boolean {
  return ACTIVE.has(status)
}

export interface MigrationStatusView {
  label: string
  color: 'primary' | 'success' | 'error'
  icon: string
  /** 进行中的转圈。 */
  spinning: boolean
}

/** 排队中 / 迁移中带进度百分比，已完成、失败固定文案。 */
export function migrationStatusView(job: Pick<DatasetMigrationJob, 'status' | 'progress'>): MigrationStatusView {
  if (job.status === 'completed') return { label: '已完成', color: 'success', icon: 'i-lucide-circle-check', spinning: false }
  if (job.status === 'failed') return { label: '失败', color: 'error', icon: 'i-lucide-circle-x', spinning: false }
  const label = job.status === 'queued' ? '排队中' : '迁移中'
  return { label: job.progress != null ? `${label} ${job.progress}%` : label, color: 'primary', icon: 'i-lucide-loader-circle', spinning: true }
}

/** 副本行数，没有结果时为「—」。 */
export function migrationRowCount(job: Pick<DatasetMigrationJob, 'result'>): string {
  const count = job.result?.rowcount
  return count != null ? count.toLocaleString('zh-CN') : '—'
}

/**
 * 记下这一轮进行中的任务；上一轮进行中的任务这一轮消失或变成已完成，且这一轮已没有进行中的任务时，
 * 广播数据资产变更，让总览 KPI 刷新。
 */
export function settleMigrations(previousActive: ReadonlySet<string>, jobs: readonly DatasetMigrationJob[]): { active: Set<string>; assetsChanged: boolean } {
  const active = new Set(jobs.filter((job) => isActiveMigration(job.status)).map((job) => job.job_id))
  let completed = false
  for (const jobId of previousActive) {
    if (active.has(jobId)) continue
    const job = jobs.find((item) => item.job_id === jobId)
    if (!job || job.status === 'completed') completed = true
  }
  return { active, assetsChanged: completed && active.size === 0 }
}
