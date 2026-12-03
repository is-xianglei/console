import { describe, expect, it } from 'vitest'
import {
  OBSERVING_COLLABORATION,
  PIP_DEFAULT_HEIGHT,
  browserSourceLabel,
  clampPipHeight,
  clampPipPosition,
  clampPipWidth,
  collaborationView,
  companionCommand,
  defaultSourceName,
  fitPipInViewport,
  maxPipHeightAt,
  maxPipWidthAt,
  passedDragThreshold,
  pipMoveByKey,
  pipResizeByKey,
  pipResizeByPointer,
} from './browser-model'

const desktop = { width: 1440, height: 900 }
const tiny = { width: 260, height: 200 }

describe('画中画尺寸与位置', () => {
  it('默认高度 = 标题栏 + 底栏 + 1px + 16:9 画面', () => {
    expect(PIP_DEFAULT_HEIGHT).toBeCloseTo(44 + 44 + 1 + 400 / (16 / 9))
  })

  it('可用最大宽高：不超过 880 × 720，也不超出视口留白', () => {
    expect(maxPipWidthAt(12, desktop)).toBe(880)
    expect(maxPipWidthAt(1000, desktop)).toBe(428)
    expect(maxPipHeightAt(12, desktop)).toBe(720)
    expect(maxPipHeightAt(500, desktop)).toBe(388)
    expect(maxPipWidthAt(300, tiny)).toBe(0)
  })

  it('宽度夹在 280～可用最大；视口太小时最小值也跟着缩', () => {
    expect(clampPipWidth(100, 12, desktop)).toBe(280)
    expect(clampPipWidth(2000, 12, desktop)).toBe(880)
    expect(clampPipWidth(500, 12, desktop)).toBe(500)
    expect(clampPipWidth(500, 12, tiny)).toBe(236)
  })

  it('高度夹在 220～可用最大', () => {
    expect(clampPipHeight(100, 12, desktop)).toBe(220)
    expect(clampPipHeight(2000, 12, desktop)).toBe(720)
    expect(clampPipHeight(300, 12, tiny)).toBe(176)
  })

  it('位置夹在视口内，窗口比视口大时贴左上留白', () => {
    expect(clampPipPosition(-50, -50, 400, 300, desktop)).toEqual({ x: 12, y: 12 })
    expect(clampPipPosition(5000, 5000, 400, 300, desktop)).toEqual({ x: 1028, y: 588 })
    expect(clampPipPosition(100, 100, 400, 300, tiny)).toEqual({ x: 12, y: 12 })
  })

  it('移动超过 4px 才算拖动', () => {
    expect(passedDragThreshold(2, 2)).toBe(false)
    expect(passedDragThreshold(3, 3)).toBe(true)
  })
})

describe('画中画键盘与指针', () => {
  const rect = { left: 100, top: 100, width: 400, height: 300 }

  it('方向键移动 16px，Shift 48px，并夹回视口；其他键为 null', () => {
    expect(pipMoveByKey(rect, 'ArrowRight', false, desktop)).toEqual({ x: 116, y: 100 })
    expect(pipMoveByKey(rect, 'ArrowUp', true, desktop)).toEqual({ x: 100, y: 52 })
    expect(pipMoveByKey({ ...rect, left: 12 }, 'ArrowLeft', false, desktop)).toEqual({ x: 12, y: 100 })
    expect(pipMoveByKey(rect, 'Enter', false, desktop)).toBeNull()
  })

  it('水平手柄只认左右，垂直手柄只认上下，对角都认；步长 24 / 72', () => {
    expect(pipResizeByKey('horizontal', rect, 'ArrowUp', false, desktop)).toBeNull()
    expect(pipResizeByKey('vertical', rect, 'ArrowLeft', false, desktop)).toBeNull()
    expect(pipResizeByKey('horizontal', rect, 'ArrowRight', false, desktop)).toMatchObject({ width: 424, height: 300 })
    expect(pipResizeByKey('vertical', rect, 'ArrowDown', true, desktop)).toMatchObject({ width: 400, height: 372 })
    expect(pipResizeByKey('diagonal', rect, 'ArrowLeft', false, desktop)).toMatchObject({ width: 376, height: 300 })
  })

  it('键盘缩放不低于最小、不超过可用最大，并把位置夹回视口', () => {
    expect(pipResizeByKey('horizontal', { ...rect, width: 290 }, 'ArrowLeft', false, desktop)).toMatchObject({ width: 280 })
    const grown = pipResizeByKey('horizontal', { left: 1000, top: 100, width: 870, height: 300 }, 'ArrowRight', true, desktop)
    expect(grown).toEqual({ width: 880, height: 300, position: { x: 548, y: 100 } })
  })

  it('指针缩放按方向只改对应的边', () => {
    expect(pipResizeByPointer('horizontal', rect, 50, 80, desktop)).toEqual({ width: 450, height: null })
    expect(pipResizeByPointer('vertical', rect, 50, 80, desktop)).toEqual({ width: null, height: 380 })
    expect(pipResizeByPointer('diagonal', rect, -500, -500, desktop)).toEqual({ width: 280, height: 220 })
  })

  it('视口变小时收进视口', () => {
    expect(fitPipInViewport({ left: 900, top: 500, width: 600, height: 400 }, { width: 800, height: 600 })).toEqual({
      width: 600,
      height: 400,
      position: { x: 188, y: 188 },
    })
    expect(fitPipInViewport({ left: 12, top: 12, width: 600, height: 400 }, { width: 400, height: 300 })).toMatchObject({ width: 376, height: 276 })
  })
})

describe('协作状态与浏览器来源', () => {
  it('协作状态：你在操作 / 协同中 / 管家可操作', () => {
    expect(collaborationView(OBSERVING_COLLABORATION)).toEqual({ tone: 'success', icon: 'i-lucide-bot', label: '数据管家可操作 · 你可随时参与' })
    expect(collaborationView({ controller: 'user', mode: 'held', agentCanAct: false, expiresIn: 30 })).toEqual({ tone: 'warning', icon: 'i-lucide-user', label: '你正在操作 · 管家等待' })
    expect(collaborationView({ controller: 'user', mode: 'transient', agentCanAct: false, expiresIn: 3 }, '超级助手', '助手').label).toBe('协同操作中 · 助手稍候')
  })

  it('来源说明与默认名称', () => {
    expect(browserSourceLabel({ sourceType: 'managed', online: null })).toBe('平台 Docker 浏览器')
    expect(browserSourceLabel({ sourceType: 'companion', online: true })).toBe('我的电脑 · 在线')
    expect(browserSourceLabel({ sourceType: 'companion', online: false })).toBe('我的电脑 · 离线')
    expect(browserSourceLabel({ sourceType: 'remote_cdp', online: null })).toBe('管理员远程 CDP')
    expect(defaultSourceName('companion')).toBe('我的电脑')
    expect(defaultSourceName('remote_cdp')).toBe('远程浏览器')
  })

  it('伴随脚本命令', () => {
    expect(companionCommand('https://x.com', 's1', 't1')).toBe('node agentos-browser-companion.mjs --server https://x.com --source s1 --token t1')
  })
})
