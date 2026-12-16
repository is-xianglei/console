import type { PlatformNavSection } from '@/interfaces/platform/model'

export const GOVERNANCE_PAGES = {
  policies: { label: '策略与护栏', icon: 'shield-check' },
  evaluations: { label: '评测集', icon: 'flask-conical' },
  risks: { label: '风险事件', icon: 'triangle-alert' },
  traces: { label: '运行追踪', icon: 'route' },
  audits: { label: '审计日志', icon: 'scroll-text' },
  quotas: { label: '成本与配额', icon: 'chart-no-axes-column' },
}

export type GovernanceResource = keyof typeof GOVERNANCE_PAGES

export const DEFAULT_GOVERNANCE_RESOURCE: GovernanceResource = 'policies'

export function isGovernanceResource(value: unknown): value is GovernanceResource {
  return typeof value === 'string' && Object.hasOwn(GOVERNANCE_PAGES, value)
}

export function governanceLocation(resource: GovernanceResource, record?: string) {
  return {
    name: 'governance',
    params: { resource },
    query: record ? { record } : {},
  }
}

function navItems(keys: GovernanceResource[]) {
  return keys.map((key) => ({ key, ...GOVERNANCE_PAGES[key] }))
}

export const GOVERNANCE_SECTIONS: PlatformNavSection[] = [
  { label: '策略与风险', items: navItems(['policies', 'evaluations', 'risks']) },
  { label: '可观测性', items: navItems(['traces', 'audits', 'quotas']) },
]
