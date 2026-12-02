// 业务文档正文里的图片：点了放大查看（照参考 components/ZoomableImage）。
// 正文由 markdown-it 渲染后 v-html 插入，这里在 HTML 串上把每张图包成按钮，点击交给弹窗统一处理。

/** 参考 ZoomableImage 的兜底名称：图片没有替代文本时用它。 */
export const IMAGE_FALLBACK_LABEL = '对话图片'

/** 标记属性：弹窗用它在点击事件里认出图片按钮。 */
export const DOC_IMAGE_ATTR = 'data-doc-image'

// markdown-it 关了原始 HTML（html: false），正文里出现的 <img> 只会是它按固定格式生成的，
// 属性值也已转义，所以这里按标签整体匹配是安全的。
const IMG_TAG_RE = /<img\s[^>]*>/g
const ALT_RE = /\salt="([^"]*)"/

export function imageLabel(alt: string | null | undefined): string {
  return alt?.trim() || IMAGE_FALLBACK_LABEL
}

/** 每张图包成「预览图片」按钮，悬停或聚焦时角上显示「查看大图」。 */
export function decorateDocImages(html: string): string {
  return html.replace(IMG_TAG_RE, (tag) => {
    // alt 已是转义后的属性值，原样放进 aria-label 不会破坏标签
    const label = imageLabel(ALT_RE.exec(tag)?.[1])
    const img = tag.replace(/^<img\s/, '<img loading="lazy" ')
    return `<button type="button" class="doc-image" ${DOC_IMAGE_ATTR} aria-label="预览图片：${label}">${img}`
      + '<span class="doc-image-hint" aria-hidden="true"><i class="icon icon-maximize-2"></i>查看大图</span></button>'
  })
}
