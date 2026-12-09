import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { SubtitleSettingsPreview } from './SubtitleSettingsPreview'
import { FloatingSubtitleText } from '../pages/SubtitleWindowPage'
import { normalizeSubtitleMode, SUBTITLE_MODES } from '../shared/subtitleMode'

describe('Subtitle appearance preview', () => {
  it('shows only the selected language and reflects saved appearance values', () => {
    const target = renderToStaticMarkup(createElement(SubtitleSettingsPreview, { settings: {
      subtitle_mode: 'target_only', subtitle_floating_font_size: 29,
      subtitle_color: '#ffe100', subtitle_opacity: 0.35,
    } }))
    expect(target).not.toContain('Welcome to the meeting.')
    expect(target).toContain('欢迎参加会议。')
    expect(target).toContain('font-size:29px')
    expect(target).toContain('color:#ffe100')
    expect(target).toContain('rgba(0, 0, 0, 0.35)')
    const source = renderToStaticMarkup(createElement(SubtitleSettingsPreview, { settings: { subtitle_mode: 'source_only' } }))
    expect(source).toContain('Welcome to the meeting.')
    expect(source).not.toContain('欢迎参加会议。')
  })

  it('allows both saved side-by-side modes to use the adaptive paired layout', () => {
    const subtitle = {
      sentenceId: 1, sourceText: 'Source'.repeat(100), translatedText: '译文'.repeat(100),
      isFinal: true, speakerId: 1,
    }
    for (const mode of ['side_by_side', 'sidebyside']) {
      const floating = renderToStaticMarkup(createElement(FloatingSubtitleText, {
        subtitle, mode, fontSize: 18, textColor: '#fff', backgroundOpacity: 0.8, isLocked: false,
      }))
      expect(floating).toContain('sub-window-caption-lines--paired')
      expect(floating).toContain(subtitle.sourceText)
      expect(floating).toContain(subtitle.translatedText)
      const preview = renderToStaticMarkup(createElement(SubtitleSettingsPreview, { settings: { subtitle_mode: mode } }))
      expect(preview).toContain('subtitle-preview--floating subtitle-preview--side_by_side')
      expect(preview).toContain('subtitle-preview--panel subtitle-preview--side_by_side')
      expect(normalizeSubtitleMode(mode)).toBe('side_by_side')
    }
    for (const mode of SUBTITLE_MODES.filter(value => value !== 'side_by_side')) {
      const floating = renderToStaticMarkup(createElement(FloatingSubtitleText, {
        subtitle, mode, fontSize: 18, textColor: '#fff', backgroundOpacity: 0.8, isLocked: false,
      }))
      expect(floating).not.toContain('sub-window-caption-lines--paired')
      expect(floating.includes(subtitle.sourceText)).toBe(mode !== 'target_only')
      expect(floating.includes(subtitle.translatedText)).toBe(mode !== 'source_only')
    }
  })

  it('shows the translation in locked bilingual mode and falls back to the original while it is pending', () => {
    const original = 'Je peux arriver demain.'
    const translation = '我明天可以到。'
    const render = (mode: string, translatedText: string) => renderToStaticMarkup(createElement(FloatingSubtitleText, {
      subtitle: { sourceText: original, translatedText, isFinal: true },
      mode, fontSize: 18, textColor: '#fff', backgroundOpacity: 0.8, isLocked: true,
    }))
    const locked = render('bilingual', translation)
    expect(locked).toContain(translation)
    expect(locked).not.toContain(original)
    expect(locked).not.toContain('tabindex')
    expect(render('bilingual', '')).toContain(original)
    expect(render('source_only', translation)).toContain(original)
  })

  it('adapts panel preview to light theme while keeping floating preview dark', () => {
    const markup = renderToStaticMarkup(createElement(SubtitleSettingsPreview, {
      settings: { subtitle_mode: 'bilingual', subtitle_color: '#ececec', subtitle_opacity: 0.8 },
      theme: 'light',
    }))
    expect(markup).toContain('background:#f8fafc')
    expect(markup).toContain('color:#0f172a')
    expect(markup).toContain('color:#64748b')
    expect(markup).toContain('rgba(0, 0, 0, 0.8)')
    expect(markup).toContain('color:#ececec')
  })
})
