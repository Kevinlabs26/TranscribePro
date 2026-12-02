import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { SubtitleSummaryMarkdown } from './SubtitleSummaryMarkdown'

it('renders summary headings, emphasis and lists without interpreting HTML', () => {
  const text = [
    '## 通话要点',
    '- **会议时间**定在周五。',
    '* 明天确认。',
    '1. 发出邀请。',
    '<img src=x onerror=alert(1)>',
  ].join('\n')
  const html = renderToStaticMarkup(createElement(SubtitleSummaryMarkdown, { text }))
  expect(html).toContain('<h4>通话要点</h4>')
  expect(html).toContain('<ul><li><strong>会议时间</strong>定在周五。</li><li>明天确认。</li></ul>')
  expect(html).toContain('<ol><li>发出邀请。</li></ol>')
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  expect(html).not.toContain('<img')
})
