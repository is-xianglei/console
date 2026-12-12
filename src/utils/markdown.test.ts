import { describe, expect, it } from 'vitest'
import { mermaidSource, renderMarkdown } from './markdown'

function fence(language: string, content: string) {
  return `\`\`\`${language}\n${content}\n\`\`\``
}

describe('Markdown 中的 Mermaid 围栏', () => {
  it('标准 mermaid 围栏生成图表容器，同时保留可回退的原始代码', () => {
    const html = renderMarkdown(fence('mermaid', 'erDiagram\n  部门 ||--o{ 岗位 : 设有'), { mermaid: true })
    expect(html).toContain('<figure data-mermaid-source="erDiagram\n  部门 ||--o{ 岗位 : 设有"')
    expect(html).toContain('data-mermaid-state="source"')
    expect(html).toContain('<span data-mermaid-svg></span>')
    expect(html).toContain('<button type="button" data-mermaid-preview aria-label="查看大图" aria-haspopup="dialog">')
    expect(html).toContain('data-mermaid-hint')
    expect(html).toContain('<div data-mermaid-code><pre><code class="language-mermaid">')
    expect(html).toContain('图表暂时无法显示，已保留原始代码。')
  })

  it('兼容 erDiagram 语言围栏，缺少声明时补齐，已有声明不重复添加', () => {
    const relation = '部门 ||--o{ 岗位 : 设有'
    expect(mermaidSource(relation, 'erDiagram')).toBe(`erDiagram\n${relation}`)
    expect(mermaidSource(`\n  erDiagram\n${relation}\n`, 'erDiagram')).toBe(`erDiagram\n${relation}`)
    const html = renderMarkdown(fence('erDiagram', relation), { mermaid: true })
    expect(html).toContain(`data-mermaid-source="erDiagram\n${relation}"`)
  })

  it('只识别完整语言标记，支持大小写与围栏附加信息', () => {
    expect(mermaidSource('graph LR\nA-->B', 'MERMAID title="流程"')).toBe('graph LR\nA-->B')
    expect(mermaidSource('A ||--o{ B : 包含', ' erDiagram ')).toBe('erDiagram\nA ||--o{ B : 包含')
    expect(mermaidSource('graph LR\nA-->B', 'mermaid-js')).toBeNull()
    expect(mermaidSource('graph LR\nA-->B', '')).toBeNull()
  })

  it('默认调用和显式关闭图表时保持普通代码块行为', () => {
    const markdown = fence('mermaid', 'flowchart LR\n  A-->B')
    const html = renderMarkdown(markdown)
    expect(html).toBe(renderMarkdown(markdown, { mermaid: false }))
    expect(html).toContain('<pre><code class="language-mermaid">')
    expect(html).not.toContain('data-mermaid-source')
  })

  it('普通代码块继续高亮，原始 HTML 与图表代码中的 HTML 都安全转义', () => {
    const markdown = [
      '<script>alert(1)</script>',
      fence('ts', 'const value = "<img>"'),
      fence('mermaid', 'flowchart LR\nA["<img src=x onerror=alert(1)>"]'),
    ].join('\n\n')
    const html = renderMarkdown(markdown, { mermaid: true })
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('class="language-ts"')
    expect(html).toContain('class="hljs-keyword">const</span>')
    expect(html).toContain('A[&quot;&lt;img src=x onerror=alert(1)&gt;&quot;]')
    expect(html).not.toMatch(/<(script|img)\b/)
  })

  it('同条消息支持多图与列表内图表，普通代码不误识别', () => {
    const markdown = [
      fence('mermaid', 'flowchart LR\nA-->B'),
      '- 业务模型',
      '',
      '  ```erDiagram',
      '  部门 ||--o{ 岗位 : 设有',
      '  ```',
      '',
      fence('text', 'erDiagram\n这段只是示例文本'),
    ].join('\n')
    const html = renderMarkdown(markdown, { mermaid: true })
    expect(html.match(/<figure data-mermaid-source=/g)).toHaveLength(2)
    expect(html).toMatch(/<li>[\s\S]*<figure data-mermaid-source="erDiagram/)
    expect(html).toContain('<pre><code class="language-text">erDiagram\n这段只是示例文本')
  })

  it('流式未闭合围栏保留当前原文，不抛出渲染错误', () => {
    expect(() => renderMarkdown('```mermaid\nerDiagram\n  部门 ||--', { mermaid: true })).not.toThrow()
    expect(renderMarkdown('', { mermaid: true })).toBe('')
  })
})
