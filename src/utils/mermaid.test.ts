import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiagramPalette } from './mermaid'

const mock = vi.hoisted(() => ({
  initialize: vi.fn(),
  render: vi.fn<(id: string, source: string) => Promise<{ svg: string }>>(),
}))
vi.mock('mermaid', () => ({ default: mock }))

const palette: DiagramPalette = {
  dark: true,
  background: '#111111',
  surface: '#222222',
  text: '#eeeeee',
  border: '#444444',
  accent: '#00c8b4',
  font: 'sans-serif',
}

beforeEach(() => {
  vi.resetModules()
  mock.initialize.mockReset()
  mock.render.mockReset().mockResolvedValue({ svg: '<svg></svg>' })
})

describe('Mermaid 异步渲染', () => {
  it('串行执行多条消息的配置和绘制，使用不同 ID，保留各自主题', async () => {
    const { renderMermaid } = await import('./mermaid')
    let finish!: (result: { svg: string }) => void
    mock.render.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const first = renderMermaid('erDiagram', palette, () => true)
    const second = renderMermaid('flowchart LR\nA-->B', { ...palette, dark: false }, () => true)
    await vi.waitFor(() => expect(mock.render).toHaveBeenCalledTimes(1))
    expect(mock.initialize).toHaveBeenCalledTimes(1)
    finish({ svg: '<svg id="first"></svg>' })
    expect(await first).toBe('<svg id="first"></svg>')
    expect(await second).toBe('<svg></svg>')
    expect(mock.render.mock.calls[0]![0]).not.toBe(mock.render.mock.calls[1]![0])
    expect(mock.initialize.mock.calls[0]![0].themeVariables.darkMode).toBe(true)
    expect(mock.initialize.mock.calls[1]![0].themeVariables.darkMode).toBe(false)
  })

  it('语法失败只拒绝当前图表，后续图表仍能绘制', async () => {
    const { renderMermaid } = await import('./mermaid')
    mock.render.mockRejectedValueOnce(new Error('语法错误'))
    const first = renderMermaid('invalid', palette, () => true)
    const rejection = expect(first).rejects.toThrow('语法错误')
    const second = renderMermaid('erDiagram', palette, () => true)
    await rejection
    expect(await second).toBe('<svg></svg>')
    expect(mock.render).toHaveBeenCalledTimes(2)
  })

  it('排队期间已过期的内容跳过绘制，不覆盖新消息', async () => {
    const { renderMermaid } = await import('./mermaid')
    let finish!: (result: { svg: string }) => void
    mock.render.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    const first = renderMermaid('erDiagram', palette, () => true)
    let current = true
    const expired = renderMermaid('flowchart LR\nOLD-->CONTENT', palette, () => current)
    await vi.waitFor(() => expect(mock.render).toHaveBeenCalledTimes(1))
    current = false
    finish({ svg: '<svg></svg>' })
    await first
    expect(await expired).toBeNull()
    expect(mock.render).toHaveBeenCalledTimes(1)
  })

  it('绘制完成时再次检查时效，卸载或切换内容后丢弃 SVG', async () => {
    const { renderMermaid } = await import('./mermaid')
    let finish!: (result: { svg: string }) => void
    mock.render.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve }))
    let current = true
    const pending = renderMermaid('erDiagram', palette, () => current)
    await vi.waitFor(() => expect(mock.render).toHaveBeenCalledTimes(1))
    current = false
    finish({ svg: '<svg id="stale"></svg>' })
    expect(await pending).toBeNull()
  })

  it('已过期的任务不初始化图库', async () => {
    const { renderMermaid } = await import('./mermaid')
    expect(await renderMermaid('erDiagram', palette, () => false)).toBeNull()
    expect(mock.initialize).not.toHaveBeenCalled()
    expect(mock.render).not.toHaveBeenCalled()
  })

  it('锁定消息不能放宽的安全配置，并关闭默认错误图', async () => {
    const { renderMermaid } = await import('./mermaid')
    await renderMermaid('erDiagram', palette, () => true)
    expect(mock.initialize).toHaveBeenCalledWith(expect.objectContaining({
      securityLevel: 'strict',
      startOnLoad: false,
      suppressErrorRendering: true,
      htmlLabels: false,
      secure: expect.arrayContaining(['securityLevel', 'startOnLoad', 'themeCSS', 'dompurifyConfig']),
    }))
  })
})
