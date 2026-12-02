import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it } from 'vitest'
import { ByoSupportPage } from './ByoSupportPage'

it('provides setup, releases and diagnostics without payment controls', () => {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(ByoSupportPage)))
  expect(html).toContain('Open API settings')
  expect(html).toContain('Open Releases')
  expect(html).toContain('Download diagnostic pack')
  expect(html).not.toMatch(/subscribe|checkout|send a tip|sign in|lemonsqueezy|ko-fi/i)
})
