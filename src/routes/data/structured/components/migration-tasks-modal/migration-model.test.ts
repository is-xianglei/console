import { describe, expect, it } from 'vitest'
import type { DatasetMigrationJob } from '@/interfaces/data-integration/model'
import { isActiveMigration, migrationRowCount, migrationStatusView, settleMigrations } from './migration-model'

function job(id: string, patch: Partial<DatasetMigrationJob> = {}): DatasetMigrationJob {
  return {
    job_id: id, status: 'queued', progress: 0, phase: '等待后台执行迁移', error: null, source_dataset_id: 1,
    source_dataset_name: '订单', target_name: '订单（人工副本）', result: null, created_at: null, updated_at: null,
    ...patch,
  }
}

describe('迁移任务状态', () => {
  it('排队中 / 迁移中带进度并转圈，已完成、失败固定文案', () => {
    expect(migrationStatusView({ status: 'queued', progress: 5 })).toEqual({ label: '排队中 5%', color: 'primary', icon: 'i-lucide-loader-circle', spinning: true })
    expect(migrationStatusView({ status: 'running', progress: null }).label).toBe('迁移中')
    expect(migrationStatusView({ status: 'completed', progress: 100 })).toMatchObject({ label: '已完成', color: 'success', spinning: false })
    expect(migrationStatusView({ status: 'failed', progress: 10 })).toMatchObject({ label: '失败', color: 'error', spinning: false })
    expect(isActiveMigration('running')).toBe(true)
    expect(isActiveMigration('failed')).toBe(false)
  })

  it('行数取副本结果，带千分位', () => {
    expect(migrationRowCount(job('a', { result: { rowcount: 12345 } }))).toBe('12,345')
    expect(migrationRowCount(job('a'))).toBe('—')
  })
})

describe('完成后广播数据资产变更', () => {
  it('上一轮进行中的任务完成、且这一轮没有进行中的任务时广播', () => {
    const first = settleMigrations(new Set(), [job('a', { status: 'running' }), job('b', { status: 'queued' })])
    expect([...first.active]).toEqual(['a', 'b'])
    expect(first.assetsChanged).toBe(false)

    // a 完成但 b 仍在跑：先不广播
    const second = settleMigrations(first.active, [job('a', { status: 'completed' }), job('b', { status: 'running' })])
    expect(second.assetsChanged).toBe(false)

    // b 也完成：广播
    const third = settleMigrations(second.active, [job('a', { status: 'completed' }), job('b', { status: 'completed' })])
    expect(third.assetsChanged).toBe(true)
    expect(third.active.size).toBe(0)
  })

  it('任务从列表里消失也算完成；全部失败不广播；首次打开看到已完成的任务不广播', () => {
    expect(settleMigrations(new Set(['a']), []).assetsChanged).toBe(true)
    expect(settleMigrations(new Set(['a']), [job('a', { status: 'failed' })]).assetsChanged).toBe(false)
    expect(settleMigrations(new Set(), [job('a', { status: 'completed' })]).assetsChanged).toBe(false)
  })
})
