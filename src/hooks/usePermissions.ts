import type { Directive, DirectiveBinding } from 'vue'
import { useAuthStore } from '@/stores/auth'
import {
  targetRules,
  type PermissionAction,
  type PermissionDecision,
  type PermissionResource,
  type PermissionTarget,
} from '@/constants/permissions'

export interface UsePermissionsReturn {
  can: (action: PermissionAction, resource: PermissionResource, target?: PermissionTarget) => PermissionDecision
}

export function usePermissions(): UsePermissionsReturn {
  const authStore = useAuthStore()

  function currentTarget(target?: PermissionTarget): PermissionTarget | undefined {
    const userId = authStore.state.user?.id
    const enriched = userId == null ? target : { ...target, currentUserId: userId }
    return enriched
  }

  function can(action: PermissionAction, resource: PermissionResource, target?: PermissionTarget): PermissionDecision {
    const enriched = currentTarget(target)
    const rule = targetRules[resource] as
      | ((res: PermissionResource, action: PermissionAction, t: PermissionTarget | undefined) => PermissionDecision)
      | undefined
    if (rule) {
      const decision = rule(resource, action, enriched)
      if (!decision.allowed) return decision
    }
    if (resource === 'person' || resource === 'people') {
      return authStore.isPlatformAdmin ? { allowed: true } : { allowed: false, reason: '需要平台管理员权限' }
    }
    const codes = authStore.currentWorkspace?.permission_codes ?? []
    let permission = resource + '.write'
    if (resource === 'workspaceMember') permission = action === 'remove' ? 'member.remove' : 'role.manage'
    if (resource === 'workspace') permission = action === 'delete' ? 'workspace.delete' : 'workspace.update'
    if (resource === 'department' && ['create', 'delete'].includes(action)) permission = 'department.manage'
    return codes.includes(permission) ? { allowed: true } : { allowed: false, reason: '没有操作权限' }
  }

  return { can }
}

/** 解析 v-can 修饰符：缺省隐藏，.disable 改为 disabled + title 说明原因。 */
export function resolveCanModifiers(binding: { modifiers?: Partial<Record<string, boolean>> }): { mode: 'hide' | 'disable' } {
  if (binding.modifiers?.disable) return { mode: 'disable' }
  return { mode: 'hide' }
}

/**
 * v-can 指令：按权限决定元素可见性。
 * - 缺省：无权限直接隐藏（v-if 语义）；
 * - .disable：无权限时不隐藏，而是设为 disabled 并加 title 说明原因。
 *
 * 用法：`<button v-can:delete="{ resource: 'person', id: row.id }">删除</button>`
 */
export const vCan: Directive<HTMLElement, { resource: PermissionResource } & PermissionTarget> = {
  mounted(el, binding) {
    applyCan(el, binding)
  },
  updated(el, binding) {
    applyCan(el, binding)
  },
}

function applyCan(
  el: HTMLElement,
  binding: DirectiveBinding<{ resource: PermissionResource } & PermissionTarget>,
) {
  if (!binding.value) return
  const { resource, ...target } = binding.value
  const action = (binding.arg ?? 'delete') as PermissionAction

  const { can } = usePermissions()
  const decision = can(action, resource, target)
  if (decision.allowed) return

  const { mode } = resolveCanModifiers(binding)
  if (mode === 'hide') {
    el.style.display = 'none'
    return
  }
  // 禁用模式：确认命中一个可交互元素再置 disabled。
  const interactive = el.matches('button, a, [role="button"], input, select, textarea')
    ? el
    : el.querySelector('button, a, [role="button"], input, select, textarea')
  if (interactive) {
    ;(interactive as HTMLElement).setAttribute('disabled', 'true')
    if (decision.reason) (interactive as HTMLElement).setAttribute('title', decision.reason)
  }
}
