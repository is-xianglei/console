import { describe, expect, it } from 'vitest'
import { renderMarkdown } from '@/utils'
import { DOC_IMAGE_ATTR, IMAGE_FALLBACK_LABEL, decorateDocImages, imageLabel } from './doc-images'

describe('decorateDocImages', () => {
  it('把正文图片包成预览按钮，替代文本进可访问名称', () => {
    const html = decorateDocImages(renderMarkdown('看图：![设备拓扑](/img/topo.png)'))
    expect(html).toContain(`<button type="button" class="doc-image" ${DOC_IMAGE_ATTR} aria-label="预览图片：设备拓扑">`)
    expect(html).toContain('<img loading="lazy" src="/img/topo.png" alt="设备拓扑">')
    expect(html).toContain('<span class="doc-image-hint" aria-hidden="true"><i class="icon icon-maximize-2"></i>查看大图</span></button>')
  })

  it('没有替代文本时用兜底名称', () => {
    const html = decorateDocImages(renderMarkdown('![](/a.png)'))
    expect(html).toContain(`aria-label="预览图片：${IMAGE_FALLBACK_LABEL}"`)
  })

  it('多张图逐张包装，带 title 的也能识别', () => {
    const html = decorateDocImages(renderMarkdown('![a](/a.png) ![b](/b.png "说明")'))
    expect(html.match(/<button type="button" class="doc-image"/g)).toHaveLength(2)
    expect(html).toContain('aria-label="预览图片：b"')
  })

  it('替代文本里的引号保持转义，不破坏标签', () => {
    const html = decorateDocImages(renderMarkdown('![a "b" & c](/a.png)'))
    expect(html).toContain('aria-label="预览图片：a &quot;b&quot; &amp; c"')
  })

  it('代码块和正文里的 <img 文本不受影响', () => {
    const source = '`<img src=x>`\n\n```html\n<img src="y">\n```'
    expect(decorateDocImages(renderMarkdown(source))).toBe(renderMarkdown(source))
  })
})

describe('imageLabel', () => {
  it('去掉首尾空白，空的回落到兜底名称', () => {
    expect(imageLabel('  拓扑  ')).toBe('拓扑')
    expect(imageLabel('   ')).toBe(IMAGE_FALLBACK_LABEL)
    expect(imageLabel(null)).toBe(IMAGE_FALLBACK_LABEL)
  })
})
