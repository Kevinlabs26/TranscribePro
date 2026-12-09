import { describe, expect, it } from 'vitest'
import { COLOR_OPTION_KEYS } from './languages'
import {
  computeRelativeLuminance,
  parseHexRgb,
  resolvePanelSubtitleColor,
} from './subtitleColor'

const LIGHT_BUBBLE_LUMINANCE = 0.935

function contrastOnLightBubble(hexColor: string): number {
  const rgb = parseHexRgb(hexColor)
  expect(rgb).not.toBeNull()
  const [red, green, blue] = rgb!
  const luminance = computeRelativeLuminance(red, green, blue)
  return (LIGHT_BUBBLE_LUMINANCE + 0.05) / (luminance + 0.05)
}

describe('resolvePanelSubtitleColor', () => {
  it('preserves configured colors in dark mode', () => {
    expect(resolvePanelSubtitleColor(undefined, 'dark')).toBe('#ececec')
    expect(resolvePanelSubtitleColor('#ececec', 'dark')).toBe('#ececec')
    expect(resolvePanelSubtitleColor('#ffffff', 'dark')).toBe('#ffffff')
    expect(resolvePanelSubtitleColor('#ffd54f', 'dark')).toBe('#ffd54f')
    expect(resolvePanelSubtitleColor('#4fc3f7', 'dark')).toBe('#4fc3f7')
    expect(resolvePanelSubtitleColor('#38bdf8', 'dark')).toBe('#38bdf8')
  })

  it('maps white, default, and undefined colors to dark ink in light mode', () => {
    expect(resolvePanelSubtitleColor(undefined, 'light')).toBe('#0f172a')
    expect(resolvePanelSubtitleColor('#ececec', 'light')).toBe('#0f172a')
    expect(resolvePanelSubtitleColor('#ffffff', 'light')).toBe('#0f172a')
    expect(resolvePanelSubtitleColor('#fff', 'light')).toBe('#0f172a')
  })

  it('ensures all preset and floating-window palette colors meet 4.5:1 contrast in light mode', () => {
    const presetColors = COLOR_OPTION_KEYS.map((item) => item.value)
    const floatingPalette = ['#ffffff', '#ffd54f', '#7dd3fc', '#a7f3d0', '#fca5a5']

    for (const preset of [...presetColors, ...floatingPalette]) {
      const resolved = resolvePanelSubtitleColor(preset, 'light')
      expect(contrastOnLightBubble(resolved)).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('keeps dark custom colors intact and darkens bright custom colors in light mode', () => {
    expect(resolvePanelSubtitleColor('#1e3a8a', 'light')).toBe('#1e3a8a')

    const brightYellow = resolvePanelSubtitleColor('#fef08a', 'light')
    expect(brightYellow).not.toBe('#fef08a')
    expect(contrastOnLightBubble(brightYellow)).toBeGreaterThanOrEqual(4.5)

    const brightGray = resolvePanelSubtitleColor('#e2e8f0', 'light')
    expect(brightGray).toBe('#0f172a')
  })
})
