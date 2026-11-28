import { describe, expect, it } from 'vitest'
import { activeSectionAt, splitMarkdownSections, tocSections } from './doc-sections'

const DOC = [
  '设备运维本体的需求说明。',
  '',
  '# 背景',
  '现状描述。',
  '',
  '## 目标',
  '- 目标一',
  '',
  '# 结构',
  '```bash',
  '# 这行是注释，不是标题',
  'echo hi',
  '```',
  '',
  '### 设备',
  '设备卡片说明。',
].join('\n')

describe('splitMarkdownSections', () => {
  it('按标题切节，导语单独成节', () => {
    const sections = splitMarkdownSections(DOC)
    expect(sections[0].level).toBe(0)
    expect(sections[0].markdown).toBe('设备运维本体的需求说明。')
    expect(sections.map((section) => section.title)).toEqual(['', '背景', '目标', '结构', '设备'])
  })

  it('每节 Markdown 含自己的标题行，id 稳定可跳转', () => {
    const sections = splitMarkdownSections(DOC)
    const background = sections.find((section) => section.title === '背景')!
    expect(background.markdown.startsWith('# 背景')).toBe(true)
    expect(background.id).toBe('doc-section-1')
  })

  it('代码围栏里的 # 行不当标题', () => {
    const sections = splitMarkdownSections(DOC)
    expect(sections.some((section) => section.title === '这行是注释，不是标题')).toBe(false)
    expect(sections.find((section) => section.title === '结构')!.markdown).toContain('```bash')
  })

  it('未闭合的围栏一直吃到文末，不产生假标题', () => {
    const sections = splitMarkdownSections('# 标题\n```\n# 不是标题')
    expect(sections).toHaveLength(1)
  })

  it('空文本与纯空白不产生小节', () => {
    expect(splitMarkdownSections('')).toEqual([])
    expect(splitMarkdownSections('   \n\n')).toEqual([])
  })
})

describe('tocSections', () => {
  it('目录不列导语，只列真实标题', () => {
    const toc = tocSections(splitMarkdownSections(DOC))
    expect(toc.map((section) => section.title)).toEqual(['背景', '目标', '结构', '设备'])
    expect(toc.map((section) => section.level)).toEqual([1, 2, 1, 3])
  })
})

describe('activeSectionAt', () => {
  const offsets = [
    { id: 'a', top: -400 },
    { id: 'b', top: 20 },
    { id: 'c', top: 300 },
  ]

  it('取最后一个越过阈值线的小节', () => {
    expect(activeSectionAt(offsets)).toBe('b')
    expect(activeSectionAt(offsets, 0)).toBe('a')
    expect(activeSectionAt(offsets, 320)).toBe('c')
  })

  it('全部在阈值线以下时返回 null', () => {
    expect(activeSectionAt([{ id: 'a', top: 200 }])).toBeNull()
    expect(activeSectionAt([])).toBeNull()
  })
})
