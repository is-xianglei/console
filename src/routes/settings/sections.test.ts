import { describe, expect, it } from 'vitest'
import {
  getVisibleSettingsSections,
  legacyProfileSection,
  resolveSettingsSection,
} from './sections'

describe('设置模块注册表', () => {
  it('普通成员看不到工具权限、模型服务与服务配置', () => {
    expect(getVisibleSettingsSections([]).map((section) => section.key)).toEqual([
      'profile', 'password', 'workspaces', 'evolution', 'channels',
    ])
    expect(getVisibleSettingsSections(undefined).some((section) => section.key === 'models')).toBe(false)
  })

  it('角色管理与工具审批分别授权', () => {
    const visible = getVisibleSettingsSections(['role.manage']).map(section => section.key)
    expect(visible).toContain('roles')
    expect(visible).not.toContain('tools')
    expect(resolveSettingsSection('roles', []).key).toBe('profile')
  })

  it('缺省、未知或无权访问的模块回落到个人信息', () => {
    expect(resolveSettingsSection(undefined, []).key).toBe('profile')
    expect(resolveSettingsSection('unknown', ['role.manage']).key).toBe('profile')
    expect(resolveSettingsSection('models', []).key).toBe('profile')
    expect(resolveSettingsSection('models', ['tool_rule.manage', 'model.manage']).key).toBe('models')
    expect(resolveSettingsSection('tools', null).key).toBe('profile')
    expect(resolveSettingsSection('tools', []).key).toBe('profile')
    expect(resolveSettingsSection('tools', ['tool_rule.manage', 'model.manage']).key).toBe('tools')
  })

  it('旧个人资料页 tab 映射到设置模块', () => {
    expect(legacyProfileSection('workspaces')).toBe('workspaces')
    expect(legacyProfileSection('password')).toBe('password')
    expect(legacyProfileSection('profile')).toBe('profile')
    expect(legacyProfileSection(undefined)).toBe('profile')
  })
})
