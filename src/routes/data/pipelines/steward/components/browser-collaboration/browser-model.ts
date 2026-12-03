// 实时浏览器弹窗的纯逻辑：画中画尺寸与位置夹取、键盘移动与缩放、协作状态文案、浏览器来源说明、伴随脚本命令。

import type { BrowserCollaborationState, BrowserSource } from '@/interfaces/data-integration/model'

export type BrowserDisplayMode = 'closed' | 'modal' | 'pip'
export type PipResizeDirection = 'horizontal' | 'vertical' | 'diagonal'

export const PIP_VIEWPORT_MARGIN = 12
export const PIP_DEFAULT_WIDTH = 400
export const PIP_MIN_WIDTH = 280
export const PIP_MAX_WIDTH = 880
export const PIP_HEADER_HEIGHT = 44
export const PIP_FOOTER_HEIGHT = 44
const PIP_FRAME_EXTRA_HEIGHT = 1
const PIP_PREVIEW_ASPECT_RATIO = 16 / 9
/** 默认高度 = 标题栏 + 底栏 + 1px + 16:9 画面。 */
export const PIP_DEFAULT_HEIGHT = PIP_HEADER_HEIGHT + PIP_FOOTER_HEIGHT + PIP_FRAME_EXTRA_HEIGHT + PIP_DEFAULT_WIDTH / PIP_PREVIEW_ASPECT_RATIO
export const PIP_MIN_HEIGHT = 220
export const PIP_MAX_HEIGHT = 720
/** 指针移动超过 4px 才算拖动 / 缩放（照参考）。 */
export const PIP_DRAG_THRESHOLD = 4

export interface Viewport {
  width: number
  height: number
}

export interface PipRect {
  left: number
  top: number
  width: number
  height: number
}

export interface PipPoint {
  x: number
  y: number
}

/** 左上角在 left 时可用的最大宽度：不超过 880，也不超出视口右侧留白。 */
export function maxPipWidthAt(left: number, viewport: Viewport): number {
  return Math.max(0, Math.min(PIP_MAX_WIDTH, viewport.width - left - PIP_VIEWPORT_MARGIN))
}

/** 左上角在 top 时可用的最大高度：不超过 720，也不超出视口底部留白。 */
export function maxPipHeightAt(top: number, viewport: Viewport): number {
  return Math.max(0, Math.min(PIP_MAX_HEIGHT, viewport.height - top - PIP_VIEWPORT_MARGIN))
}

/** 宽度夹在 [min(280, 可用最大), 可用最大]。 */
export function clampPipWidth(width: number, left: number, viewport: Viewport): number {
  const max = maxPipWidthAt(left, viewport)
  return Math.min(Math.max(Math.min(PIP_MIN_WIDTH, max), width), max)
}

/** 高度夹在 [min(220, 可用最大), 可用最大]。 */
export function clampPipHeight(height: number, top: number, viewport: Viewport): number {
  const max = maxPipHeightAt(top, viewport)
  return Math.min(Math.max(Math.min(PIP_MIN_HEIGHT, max), height), max)
}

/** 位置夹在视口内（四周留 12px）；窗口比视口还大时贴左上留白。 */
export function clampPipPosition(x: number, y: number, width: number, height: number, viewport: Viewport): PipPoint {
  return {
    x: Math.min(Math.max(PIP_VIEWPORT_MARGIN, x), Math.max(PIP_VIEWPORT_MARGIN, viewport.width - width - PIP_VIEWPORT_MARGIN)),
    y: Math.min(Math.max(PIP_VIEWPORT_MARGIN, y), Math.max(PIP_VIEWPORT_MARGIN, viewport.height - height - PIP_VIEWPORT_MARGIN)),
  }
}

/** 拖动或缩放是否已越过阈值。 */
export function passedDragThreshold(deltaX: number, deltaY: number): boolean {
  return Math.hypot(deltaX, deltaY) >= PIP_DRAG_THRESHOLD
}

const MOVE_KEYS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
}

/** 标题栏方向键移动：每次 16px，按住 Shift 48px；不是方向键时为 null。 */
export function pipMoveByKey(rect: PipRect, key: string, shift: boolean, viewport: Viewport): PipPoint | null {
  const direction = MOVE_KEYS[key]
  if (!direction) return null
  const distance = shift ? 48 : 16
  return clampPipPosition(rect.left + direction[0] * distance, rect.top + direction[1] * distance, rect.width, rect.height, viewport)
}

export interface PipResizeResult {
  width: number
  height: number
  position: PipPoint
}

/**
 * 缩放手柄方向键：每次 24px，按住 Shift 72px。水平手柄只认左右、垂直手柄只认上下、对角手柄都认；
 * 上限按窗口贴左上留白时的可用尺寸算（照参考），缩放后再把位置夹回视口。不响应的键为 null。
 */
export function pipResizeByKey(direction: PipResizeDirection, rect: PipRect, key: string, shift: boolean, viewport: Viewport): PipResizeResult | null {
  const horizontal = key === 'ArrowLeft' ? -1 : key === 'ArrowRight' ? 1 : 0
  const vertical = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0
  const canResizeHorizontally = direction !== 'vertical' && horizontal !== 0
  const canResizeVertically = direction !== 'horizontal' && vertical !== 0
  if (!canResizeHorizontally && !canResizeVertically) return null
  const distance = shift ? 72 : 24
  const maxWidth = maxPipWidthAt(PIP_VIEWPORT_MARGIN, viewport)
  const maxHeight = maxPipHeightAt(PIP_VIEWPORT_MARGIN, viewport)
  const minWidth = Math.min(PIP_MIN_WIDTH, maxWidth)
  const minHeight = Math.min(PIP_MIN_HEIGHT, maxHeight)
  const width = canResizeHorizontally ? Math.min(Math.max(minWidth, rect.width + horizontal * distance), maxWidth) : rect.width
  const height = canResizeVertically ? Math.min(Math.max(minHeight, rect.height + vertical * distance), maxHeight) : rect.height
  return { width, height, position: clampPipPosition(rect.left, rect.top, width, height, viewport) }
}

/** 拖动缩放：按起始尺寸加位移算，方向决定改哪一边。 */
export function pipResizeByPointer(
  direction: PipResizeDirection,
  start: PipRect,
  deltaX: number,
  deltaY: number,
  viewport: Viewport,
): { width: number | null; height: number | null } {
  return {
    width: direction === 'vertical' ? null : clampPipWidth(start.width + deltaX, start.left, viewport),
    height: direction === 'horizontal' ? null : clampPipHeight(start.height + deltaY, start.top, viewport),
  }
}

/** 视口变小时把画中画收进视口：宽高不超过贴左上留白时的可用尺寸。 */
export function fitPipInViewport(rect: PipRect, viewport: Viewport): PipResizeResult {
  const width = Math.min(rect.width, maxPipWidthAt(PIP_VIEWPORT_MARGIN, viewport))
  const height = Math.min(rect.height, maxPipHeightAt(PIP_VIEWPORT_MARGIN, viewport))
  return { width, height, position: clampPipPosition(rect.left, rect.top, width, height, viewport) }
}

// ============================================================
// 协作状态与浏览器来源
// ============================================================

export const OBSERVING_COLLABORATION: BrowserCollaborationState = {
  controller: 'agent',
  mode: 'observe',
  agentCanAct: true,
  expiresIn: 0,
}

export type CollaborationTone = 'warning' | 'info' | 'success'

export interface CollaborationView {
  tone: CollaborationTone
  icon: string
  label: string
}

/** 弹窗标题栏的协作状态：你在操作（警告色）/ 协同中（信息色）/ 管家可操作（成功色）。 */
export function collaborationView(state: BrowserCollaborationState, assistantName = '数据管家', shortName = '管家'): CollaborationView {
  if (state.controller === 'user' && state.mode === 'held') return { tone: 'warning', icon: 'i-lucide-user', label: `你正在操作 · ${shortName}等待` }
  if (state.controller === 'user' && state.mode === 'transient') return { tone: 'info', icon: 'i-lucide-user', label: `协同操作中 · ${shortName}稍候` }
  return { tone: 'success', icon: 'i-lucide-bot', label: `${assistantName}可操作 · 你可随时参与` }
}

/** 来源卡片下方的说明（照参考）。 */
export function browserSourceLabel(source: Pick<BrowserSource, 'sourceType' | 'online'>): string {
  if (source.sourceType === 'managed') return '平台 Docker 浏览器'
  if (source.sourceType === 'companion') return source.online ? '我的电脑 · 在线' : '我的电脑 · 离线'
  return '管理员远程 CDP'
}

/** 新建来源时名称留空的默认名。 */
export function defaultSourceName(sourceType: 'companion' | 'remote_cdp'): string {
  return sourceType === 'companion' ? '我的电脑' : '远程浏览器'
}

/** 伴随脚本的启动命令（照参考）。 */
export function companionCommand(origin: string, sourceId: string, token: string): string {
  return `node agentos-browser-companion.mjs --server ${origin} --source ${sourceId} --token ${token}`
}
