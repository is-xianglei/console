import { computed, shallowRef, watch } from 'vue'
import { useAuthStore } from '@/stores/auth'
import { createUuidV4 } from '@/utils/uuid'
import { allScopes, dimensions, riskSeverities } from './catalog'
import { previewData } from './fixtures'
import { formatMoney, riskActions, updateRisk, type RiskAction } from './model'
import { decisionLabels, operationLabels, type Audit, type EditableRecord, type EvaluationRun, type GovernanceData, type Policy, type Risk, type TraceView } from './types'

const collections = Object.keys(previewData) as (keyof GovernanceData)[]

function readPreview(key: string) {
  const raw = localStorage.getItem(key)
  if (!raw) return previewData
  const parsed = JSON.parse(raw) as GovernanceData | null
  return parsed && collections.every((collection) => Array.isArray(parsed[collection])) ? parsed : previewData
}

export function newRecordId(prefix: string) {
  return `${prefix}-LOCAL-${createUuidV4().slice(0, 8).toUpperCase()}`
}

function insertOrUpdate<T extends { id: string }>(items: T[], entry: T) {
  return items.some((item) => item.id === entry.id) ? items.map((item) => item.id === entry.id ? entry : item) : [entry, ...items]
}

function addAudit(data: GovernanceData, event: Omit<Audit, 'kind' | 'id'>) {
  const audit: Audit = { ...event, kind: 'audits', id: newRecordId('AUD') }
  return { ...data, audits: [audit, ...data.audits] }
}

export function useGovernanceData() {
  const auth = useAuthStore()
  const storageKey = computed(() => {
    const userId = auth.state.user?.id
    const workspaceId = auth.currentWorkspaceId ?? auth.currentWorkspace?.id
    return userId != null && workspaceId != null ? `console.governance-preview.v1:${userId}:${workspaceId}` : null
  })
  const actor = computed(() => auth.state.user?.username || '当前用户')
  const data = shallowRef(previewData)
  const error = shallowRef('')

  function reload() {
    error.value = ''
    try {
      data.value = storageKey.value ? readPreview(storageKey.value) : previewData
    } catch {
      error.value = '无法读取本地治理配置，请检查浏览器存储权限后重试。'
    }
    return !error.value
  }

  watch(storageKey, () => {
    data.value = previewData
    reload()
  }, { immediate: true, flush: 'sync' })

  function commit(update: (current: GovernanceData) => GovernanceData | undefined) {
    error.value = ''
    try {
      const key = storageKey.value
      const next = update(key ? readPreview(key) : data.value)
      if (!next) return false
      if (key) localStorage.setItem(key, JSON.stringify(next))
      data.value = next
      return true
    } catch {
      error.value = '本地治理配置保存失败，请检查浏览器存储空间或权限后重试。'
      return false
    }
  }

  function save(record: EditableRecord) {
    const at = new Date().toISOString()
    return commit((current) => {
      switch (record.kind) {
        case 'policies': {
          const prior = current.policies.find((item) => item.id === record.id)
          if (prior?.status === 'active') return
          const saved: Policy = {
            ...record,
            status: 'draft',
            history: [{ action: prior ? '保存草稿' : '创建草稿', note: `${actor.value} 更新了规则配置`, at }, ...prior?.history ?? []],
          }
          const changes = ([
            ['名称', prior?.name, saved.name],
            ['维护人', prior?.owner, saved.owner],
            ['作用域', prior && allScopes[prior.scope], allScopes[saved.scope]],
            ['操作', prior && operationLabels[prior.operation], operationLabels[saved.operation]],
            ['处置方式', prior && decisionLabels[prior.decision], decisionLabels[saved.decision]],
            ['优先级', prior?.priority, saved.priority],
            ['策略说明', prior?.description, saved.description],
            ['状态', prior?.status === 'paused' ? '已停用' : prior && '草稿', '草稿'],
          ] as const).filter(([, before, after]) => before !== after)
            .map(([field, before, after]) => ({ field, before: String(before ?? '—'), after: String(after) }))
          const next = { ...current, policies: insertOrUpdate(current.policies, saved) }
          if (!changes.length) return next
          return addAudit(next, { action: 'update', name: `${prior ? '保存' : '创建'}策略草稿`, description: saved.name, actor: actor.value, object: saved.id, at, source: '本地预览', related: { resource: 'policies', id: saved.id }, changes })
        }
        case 'evaluations': {
          const prior = current.evaluations.find((item) => item.id === record.id)
          const saved = { ...record, runs: prior?.runs ?? [], suite: prior?.runs.length ? prior.suite : record.suite }
          return { ...current, evaluations: insertOrUpdate(current.evaluations, saved) }
        }
        case 'risks': {
          if (current.risks.some((item) => item.id === record.id)) return
          const saved: Risk = { ...record, detectedAt: at, history: [{ action: '登记事件', note: `${actor.value} 登记了事件`, at }] }
          return addAudit({ ...current, risks: [saved, ...current.risks] }, { action: 'update', name: '登记风险事件', description: saved.name, actor: actor.value, object: saved.id, at, source: '本地预览', related: { resource: 'risks', id: saved.id }, changes: [{ field: '状态', before: '—', after: '待认领' }, { field: '等级', before: '—', after: riskSeverities[saved.severity] }] })
        }
        case 'quotas': {
          const prior = current.quotas.find((item) => item.id === record.id)
          const saved = { ...record, spent: prior?.spent ?? 0, history: [{ action: prior ? '更新配额' : '创建配额', note: `${actor.value} 设置预算 ${formatMoney(record.budget)}`, at }, ...prior?.history ?? []] }
          const changes = ([
            ['名称', prior?.name, saved.name],
            ['维度', prior && dimensions[prior.dimension], dimensions[saved.dimension]],
            ['负责人', prior?.owner, saved.owner],
            ['预算', prior && formatMoney(prior.budget), formatMoney(saved.budget)],
            ['告警阈值', prior && `${prior.warning}%`, `${saved.warning}%`],
            ['限流阈值', prior && `${prior.limit}%`, `${saved.limit}%`],
            ['说明', prior?.description, saved.description],
          ] as const).filter(([, before, after]) => before !== after)
            .map(([field, before, after]) => ({ field, before: before ?? '—', after }))
          const next = { ...current, quotas: insertOrUpdate(current.quotas, saved) }
          return changes.length ? addAudit(next, { action: 'update', name: '保存配额配置', description: saved.name, actor: actor.value, object: saved.id, at, source: '本地预览', changes }) : next
        }
      }
    })
  }

  function togglePolicy(id: string, expectedStatus: Policy['status']) {
    const at = new Date().toISOString()
    return commit((current) => {
      const old = current.policies.find((item) => item.id === id)
      if (!old || old.status !== expectedStatus) return
      const active = old.status !== 'active'
      const version = old.version + (old.status === 'draft' ? 1 : 0)
      const label = active ? (old.status === 'draft' ? '启用策略' : '恢复策略') : '停用策略'
      const next: Policy = { ...old, status: active ? 'active' : 'paused', version, history: [{ action: label, note: `${actor.value} · v${version}`, at }, ...old.history] }
      return addAudit({ ...current, policies: insertOrUpdate(current.policies, next) }, { action: active ? 'publish' : 'update', name: label, description: old.name, actor: actor.value, object: id, at, source: '本地预览', related: { resource: 'policies', id }, changes: [{ field: '状态', before: { active: '已生效', paused: '已停用', draft: '草稿' }[old.status], after: active ? '已生效' : '已停用' }] })
    })
  }

  function respondToRisk(id: string, action: RiskAction, note: string) {
    const at = new Date().toISOString()
    return commit((current) => {
      const old = current.risks.find((item) => item.id === id)
      if (!old) return
      const next = updateRisk(old, action, note, actor.value, at)
      if (!next) return
      const description = next.history[0]!.note
      const status = { open: '待认领', investigating: '处理中', closed: '已关闭', dismissed: '误报' }
      const changes = action === 'escalate'
        ? [{ field: '风险等级', before: riskSeverities[old.severity], after: riskSeverities[next.severity] }]
        : [{ field: '状态', before: status[old.status], after: status[next.status] }]
      return addAudit({ ...current, risks: insertOrUpdate(current.risks, next) }, { action: 'update', name: riskActions[action].label, description, actor: actor.value, object: id, at, source: '本地预览', related: { resource: 'risks', id }, changes })
    })
  }

  function recordRun(id: string, run: EvaluationRun) {
    if (run.baseline === run.target) return false
    return commit((current) => {
      const evaluation = current.evaluations.find((item) => item.id === id)
      if (!evaluation) return
      return { ...current, evaluations: insertOrUpdate(current.evaluations, { ...evaluation, runs: [run, ...evaluation.runs] }) }
    })
  }

  function saveTraceView(view: TraceView) {
    return commit((current) => ({
      ...current,
      traceViews: [view, ...current.traceViews.filter((item) => item.name !== view.name)],
    }))
  }

  return { data, storageKey, error, reload, save, togglePolicy, respondToRisk, recordRun, saveTraceView }
}
