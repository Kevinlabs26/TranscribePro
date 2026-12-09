import type { ResolvedTheme } from './theme'

export const DEFAULT_SUBTITLE_COLOR = '#ececec'
export const LIGHT_PANEL_FALLBACK_COLOR = '#0f172a'

// Approximate relative luminance of the light-mode `.sr-bubble` surface (#f4f7fc).
const LIGHT_BUBBLE_LUMINANCE = 0.935
const MIN_WCAG_AA_CONTRAST = 4.5

// High-contrast (>= 4.5:1) light-surface equivalents for dark-surface color presets.
const LIGHT_PANEL_COLOR_MAP: Record<string, string> = {
  '#ffffff': '#0f172a',
  '#fff': '#0f172a',
  '#ececec': '#0f172a',
  '#f8fafc': '#0f172a',
  '#4fc3f7': '#0369a1',
  '#7dd3fc': '#0369a1',
  '#ffd54f': '#a16207',
  '#ffe100': '#a16207',
  '#81c784': '#15803d',
  '#a7f3d0': '#15803d',
  '#f06292': '#be185d',
  '#fca5a5': '#be185d',
  '#ba68c8': '#7e22ce',
}

/** Read the currently active theme (`dark` or `light`) from the document root. */
export function getCurrentResolvedTheme(): ResolvedTheme {
  if (typeof document === 'undefined') return 'dark'
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark'
}

/** Parse a 3-digit or 6-digit hex string into an [r, g, b] tuple. */
export function parseHexRgb(rawHex: string): [number, number, number] | null {
  const trimmedHex = rawHex.trim()
  if (/^#[0-9a-f]{3}$/i.test(trimmedHex)) {
    const red = parseInt(trimmedHex[1] + trimmedHex[1], 16)
    const green = parseInt(trimmedHex[2] + trimmedHex[2], 16)
    const blue = parseInt(trimmedHex[3] + trimmedHex[3], 16)
    return [red, green, blue]
  }
  if (/^#[0-9a-f]{6}$/i.test(trimmedHex)) {
    const red = parseInt(trimmedHex.slice(1, 3), 16)
    const green = parseInt(trimmedHex.slice(3, 5), 16)
    const blue = parseInt(trimmedHex.slice(5, 7), 16)
    return [red, green, blue]
  }
  return null
}

/** Compute WCAG 2.1 relative luminance for 8-bit sRGB channels. */
export function computeRelativeLuminance(red: number, green: number, blue: number): number {
  const linearizeChannel = (channel: number): number => {
    const normalized = channel / 255
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4
  }
  return (
    0.2126 * linearizeChannel(red) +
    0.7152 * linearizeChannel(green) +
    0.0722 * linearizeChannel(blue)
  )
}

/** Format RGB integers as a lowercase 6-digit hex color. */
function formatHexRgb(red: number, green: number, blue: number): string {
  const toHexPair = (value: number) => Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, '0')
  return `#${toHexPair(red)}${toHexPair(green)}${toHexPair(blue)}`
}

/** Darken a bright RGB color until it achieves at least 4.5:1 contrast on a light bubble. */
export function darkenRgbForLightSurface(red: number, green: number, blue: number): string {
  // Near-achromatic colors collapse directly to dark slate ink for crisp legibility.
  if (Math.max(red, green, blue) - Math.min(red, green, blue) < 28) {
    return LIGHT_PANEL_FALLBACK_COLOR
  }
  let scaledRed = red
  let scaledGreen = green
  let scaledBlue = blue
  for (let step = 0; step < 16; step += 1) {
    const luminance = computeRelativeLuminance(scaledRed, scaledGreen, scaledBlue)
    const contrastRatio = (LIGHT_BUBBLE_LUMINANCE + 0.05) / (luminance + 0.05)
    if (contrastRatio >= MIN_WCAG_AA_CONTRAST) {
      return formatHexRgb(scaledRed, scaledGreen, scaledBlue)
    }
    scaledRed = Math.floor(scaledRed * 0.82)
    scaledGreen = Math.floor(scaledGreen * 0.82)
    scaledBlue = Math.floor(scaledBlue * 0.82)
  }
  return LIGHT_PANEL_FALLBACK_COLOR
}

/** Resolve subtitle text color for the main panel so light mode stays high-contrast. */
export function resolvePanelSubtitleColor(
  configuredColor: string | undefined,
  activeTheme: ResolvedTheme,
): string {
  const rawColor = (configuredColor ?? DEFAULT_SUBTITLE_COLOR).trim() || DEFAULT_SUBTITLE_COLOR
  if (activeTheme !== 'light') return rawColor

  const normalizedHex = rawColor.toLowerCase()
  if (LIGHT_PANEL_COLOR_MAP[normalizedHex]) {
    return LIGHT_PANEL_COLOR_MAP[normalizedHex]
  }

  const parsedRgb = parseHexRgb(normalizedHex)
  if (!parsedRgb) return LIGHT_PANEL_FALLBACK_COLOR

  const [red, green, blue] = parsedRgb
  const luminance = computeRelativeLuminance(red, green, blue)
  const contrastRatio = (LIGHT_BUBBLE_LUMINANCE + 0.05) / (luminance + 0.05)
  if (contrastRatio >= MIN_WCAG_AA_CONTRAST) {
    return rawColor
  }
  return darkenRgbForLightSurface(red, green, blue)
}
