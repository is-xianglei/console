import MarkdownIt from 'markdown-it'
import hljs from 'highlight.js/lib/core'

// 按需注册常用语言,避免 highlight.js 全量(几百 KB)
import bash from 'highlight.js/lib/languages/bash'
import python from 'highlight.js/lib/languages/python'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import json from 'highlight.js/lib/languages/json'
import xml from 'highlight.js/lib/languages/xml'
import css from 'highlight.js/lib/languages/css'
import sql from 'highlight.js/lib/languages/sql'
import yaml from 'highlight.js/lib/languages/yaml'
import markdown from 'highlight.js/lib/languages/markdown'

hljs.registerLanguage('bash', bash)
hljs.registerLanguage('shell', bash)
hljs.registerLanguage('sh', bash)
hljs.registerLanguage('python', python)
hljs.registerLanguage('py', python)
hljs.registerLanguage('javascript', javascript)
hljs.registerLanguage('js', javascript)
hljs.registerLanguage('typescript', typescript)
hljs.registerLanguage('ts', typescript)
hljs.registerLanguage('json', json)
hljs.registerLanguage('xml', xml)
hljs.registerLanguage('html', xml)
hljs.registerLanguage('css', css)
hljs.registerLanguage('sql', sql)
hljs.registerLanguage('yaml', yaml)
hljs.registerLanguage('yml', yaml)
hljs.registerLanguage('markdown', markdown)
hljs.registerLanguage('md', markdown)

const md: MarkdownIt = new MarkdownIt({
  // html:false 阻断原始 HTML 注入(XSS 防护的核心);链接自动识别;\n 转 <br>
  html: false,
  linkify: true,
  breaks: true,
  highlight(code, lang): string {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(code, { language: lang, ignoreIllegals: true }).value
      } catch {
        /* 高亮失败则回退转义 */
      }
    }
    return md.utils.escapeHtml(code)
  },
})

/** 标准 Mermaid 围栏，以及 Agent 偶尔使用的 erDiagram 围栏。 */
export function mermaidSource(code: string, language: string): string | null {
  const lang = language.trim().split(/\s+/)[0]?.toLowerCase()
  if (lang === 'mermaid') return code.trim()
  if (lang === 'erdiagram') return /^\s*erDiagram\b/.test(code) ? code.trim() : `erDiagram\n${code.trim()}`
  return null
}

const defaultFence = md.renderer.rules.fence!
md.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const token = tokens[index]
  const source = env?.mermaid ? mermaidSource(token.content, token.info) : null
  const code = defaultFence(tokens, index, options, env, renderer)
  if (source === null) return code
  // 这里只生成受控外壳与转义原文；图表加载、流式等待和错误回退交给客户端组件。
  return `<figure data-mermaid-source="${md.utils.escapeHtml(source)}" data-mermaid-state="source">`
    + '<button type="button" data-mermaid-preview aria-label="查看大图" aria-haspopup="dialog">'
    + '<span data-mermaid-svg></span>'
    + '<span data-mermaid-hint aria-hidden="true"><i class="icon icon-maximize-2"></i>查看大图</span>'
    + '</button>'
    + `<div data-mermaid-code>${code}</div>`
    + '<figcaption data-mermaid-error role="status">图表暂时无法显示，已保留原始代码。</figcaption>'
    + '</figure>\n'
}

// 外链统一新窗口打开并加 rel 安全属性
const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options))
md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const t = tokens[idx]
  t.attrSet('target', '_blank')
  t.attrSet('rel', 'noopener noreferrer')
  return defaultLinkOpen(tokens, idx, options, env, self)
}

/**
 * 把 markdown 文本渲染为 HTML。
 * 流式场景:每次传入当前累积文本即可,markdown-it 对半截语法健壮、不抛错。
 */
export function renderMarkdown(text: string, options?: { mermaid?: boolean }): string {
  if (!text) return ''
  return md.render(text, options)
}
