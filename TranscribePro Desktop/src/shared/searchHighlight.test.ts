import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createGlossaryHighlighter } from './glossaryHighlight'
import { highlightSearchMatches } from './searchHighlight'

describe('highlightSearchMatches', () => {
  it('leaves text untouched when query is empty or whitespace', () => {
    expect(renderToStaticMarkup(highlightSearchMatches('预言将会应验', '   ') as any)).toBe('预言将会应验')
  })

  it('highlights multiple CJK occurrences cleanly', () => {
    const html = renderToStaticMarkup(
      highlightSearchMatches('当预言被写下来的时候，这个预言应验了', '预言') as any,
    )
    expect(html).toBe(
      '当<mark class="search-hit">预言</mark>被写下来的时候，这个<mark class="search-hit">预言</mark>应验了',
    )
  })

  it('matches case-insensitively and escapes regex metacharacters', () => {
    const html = renderToStaticMarkup(
      highlightSearchMatches('Using C++ (v2) and c++ (v2) today', 'c++ (v2)') as any,
    )
    expect(html).toBe(
      'Using <mark class="search-hit">C++ (v2)</mark> and <mark class="search-hit">c++ (v2)</mark> today',
    )
  })

  it('preserves glossary-hit marks while highlighting search terms', () => {
    const glossary = createGlossaryHighlighter(['全能教会'])
    const combined = highlightSearchMatches(glossary('代表全能教会，这是关于全能教会的预言'), '预言')
    const html = renderToStaticMarkup(combined as any)
    expect(html).toContain('<mark class="glossary-hit" title="全能教会">全能教会</mark>')
    expect(html).toContain('<mark class="search-hit">预言</mark>')

    const nested = highlightSearchMatches(glossary('全能教会的使命'), '教会')
    const nestedHtml = renderToStaticMarkup(nested as any)
    expect(nestedHtml).toBe('<mark class="glossary-hit" title="全能教会">全能<mark class="search-hit">教会</mark></mark>的使命')
  })
})
