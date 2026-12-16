import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MARKET_RESOURCE,
  DEFAULT_MARKET_SECTION,
  getVisibleMarketSections,
  resolveMarketResource,
  resolveMarketSection,
} from './sections'

const MEMBER = { role: [], isPlatformAdmin: false }
const WORKSPACE_ADMIN = { role: ['market.write'], isPlatformAdmin: false }
const PLATFORM_ADMIN = { role: [], isPlatformAdmin: true }

function visibleKeys(access: { role: string[]; isPlatformAdmin: boolean }) {
  return getVisibleMarketSections(access).map((section) => section.key)
}

describe('市场模块可见性', () => {
  it('普通成员只能浏览，看不到我的上架和审核队列', () => {
    expect(visibleKeys(MEMBER)).toEqual(['discover', 'installed', 'updates'])
  })

  it('有市场写权限的成员能看到我的上架', () => {
    expect(visibleKeys(WORKSPACE_ADMIN)).toEqual(['discover', 'installed', 'updates', 'mine'])
    expect(visibleKeys({ role: ['market.write'], isPlatformAdmin: false })).toContain('mine')
  })

  it('审核队列只看平台管理员标记，不看工作区角色', () => {
    expect(visibleKeys(PLATFORM_ADMIN)).toEqual(['discover', 'installed', 'updates', 'review'])
    expect(visibleKeys({ role: ['market.write'], isPlatformAdmin: true })).toContain('review')
  })
})

describe('resolveMarketSection', () => {
  it('缺省或未知模块回落到发现', () => {
    expect(resolveMarketSection(undefined, MEMBER).key).toBe(DEFAULT_MARKET_SECTION)
    expect(resolveMarketSection('unknown', MEMBER).key).toBe('discover')
  })

  it('非平台管理员直接访问审核队列时回落到发现', () => {
    expect(resolveMarketSection('review', WORKSPACE_ADMIN).key).toBe('discover')
    expect(resolveMarketSection('review', PLATFORM_ADMIN).key).toBe('review')
  })

  it('普通成员访问我的上架时回落到发现', () => {
    expect(resolveMarketSection('mine', MEMBER).key).toBe('discover')
    expect(resolveMarketSection('mine', WORKSPACE_ADMIN).key).toBe('mine')
  })

  it('已安装与版本更新共用同一个组件', () => {
    const installed = resolveMarketSection('installed', MEMBER)
    const updates = resolveMarketSection('updates', MEMBER)
    expect(installed.component).toBe(updates.component)
  })
})

describe('resolveMarketResource', () => {
  it('默认进入 Agent，已开放资源独立导航', () => {
    expect(resolveMarketResource(undefined).key).toBe(DEFAULT_MARKET_RESOURCE)
    expect(resolveMarketResource('agent').label).toBe('Agent')
    expect(resolveMarketResource('skill').label).toBe('Skill')
  })

  it('未来资源暂未开放时回落到 Agent', () => {
    expect(resolveMarketResource('custom-app').key).toBe(DEFAULT_MARKET_RESOURCE)
    expect(resolveMarketResource('mcp').key).toBe(DEFAULT_MARKET_RESOURCE)
    expect(resolveMarketResource('unknown').key).toBe(DEFAULT_MARKET_RESOURCE)
  })
})
