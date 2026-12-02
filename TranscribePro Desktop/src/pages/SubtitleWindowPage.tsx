import React, { useState, useEffect } from 'react'
import { api } from '../api/client'
import { useTranslation } from '../i18n'
import { normalizeSubtitleMode, type SubtitleMode } from '../shared/subtitleMode'
import { CloseIcon, LockIcon, UnlockIcon } from '../components/Icons'
import type { Direction, FloatingSubtitle, FloatingSubtitles } from '../types'

type SubtitleSource = Direction | 'both'
const FLOATING_SOURCE_KEY = 'transcribepro.floatingSubtitleSource'
const SOURCES = ['receive', 'send'] as const

function savedSubtitleSource(): SubtitleSource {
  try {
    const saved = localStorage.getItem(FLOATING_SOURCE_KEY)
    if (saved === 'receive' || saved === 'send') return saved
  } catch { /* Storage can be unavailable in the preview. */ }
  return 'both'
}

export const FloatingSubtitleText: React.FC<{
  subtitle: FloatingSubtitle | null
  speaker?: string
  mode: string
  fontSize: number
  textColor: string
  backgroundOpacity: number
  isLocked: boolean
}> = ({ subtitle, speaker, mode: savedMode, fontSize, textColor, backgroundOpacity, isLocked }) => {
  const { t } = useTranslation()
  const mode = normalizeSubtitleMode(savedMode)
  if (!subtitle && !speaker) {
    return isLocked ? null : <p className="sub-window-empty">{t('subtitle.empty_waiting', 'Waiting for speech')}</p>
  }
  const translation = mode !== 'source_only' ? subtitle?.translatedText : undefined
  const original = mode !== 'target_only' && !(isLocked && translation) ? subtitle?.sourceText : undefined
  const sideBySide = !isLocked && mode === 'side_by_side' && original && translation
  return (
    <div
      className="sub-text-container"
      style={{
        '--sub-caption-bg': `rgba(0,0,0,${backgroundOpacity})`,
        '--sub-caption-color': textColor,
        '--sub-caption-size': `${fontSize}px`,
      } as React.CSSProperties}
    >
      {speaker && <span className="sub-window-speaker">{speaker}</span>}
      {original || translation ? (
        <div
          key={isLocked ? 'locked' : 'unlocked'}
          className="sub-window-caption-body"
          tabIndex={isLocked ? undefined : 0}
          aria-label={speaker || t('subtitle.title')}
        >
          <div className={`sub-window-caption-lines${sideBySide ? ' sub-window-caption-lines--paired' : ''}`}>
            {original && <div dir="auto" className={`sub-src${translation ? ' sub-src--secondary' : ''}`}>{original}</div>}
            {translation && <div dir="auto" className="sub-tgt">{translation}</div>}
          </div>
        </div>
      ) : !isLocked && <p className="sub-window-empty">{t('subtitle.empty_waiting', 'Waiting for speech')}</p>}
    </div>
  )
}

export const SubtitleWindowPage: React.FC = () => {
  const { t } = useTranslation()
  const [subtitles, setSubtitles] = useState<FloatingSubtitles | null>(null)
  const [source, setSource] = useState<SubtitleSource>(savedSubtitleSource)
  const [fontSize, setFontSize] = useState(18)
  const [textColor, setTextColor] = useState('#ffffff')
  const [backgroundOpacity, setBackgroundOpacity] = useState(0.8)
  const [mode, setMode] = useState<SubtitleMode>('bilingual')
  const [isLocked, setIsLocked] = useState(false)

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !(event.target instanceof Element && event.target.closest('select'))) {
        window.electronAPI?.closeSubtitleWindow()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [])

  useEffect(() => {
    if (!window.electronAPI) return

    // Listen to subtitle stream
    const unsubSubtitle = window.electronAPI.onSubtitleUpdate(setSubtitles)
    window.electronAPI.requestFloatingSubtitles()

    // Listen to font size change
    const unsubFontSize = window.electronAPI.onSubtitleFontSize((size: number) => {
      setFontSize(size)
    })

    // Live settings push from the main renderer. Replaces the old 2 s
    // setInterval polling - whenever the user tweaks mode / colour /
    // floating-window font size in the main settings, the change shows up
    // here immediately.
    const unsubSettings = window.electronAPI.onSubtitleSettings?.((data) => {
      if (typeof data?.subtitle_floating_font_size === 'number') {
        setFontSize(data.subtitle_floating_font_size)
      }
      if (typeof data?.subtitle_color === 'string') {
        setTextColor(data.subtitle_color)
      }
      if (typeof data?.subtitle_opacity === 'number') {
        setBackgroundOpacity(data.subtitle_opacity)
      }
      if (typeof data?.subtitle_mode === 'string') {
        setMode(normalizeSubtitleMode(data.subtitle_mode))
      }
    })

    return () => {
      unsubSubtitle()
      unsubFontSize()
      unsubSettings?.()
    }
  }, [])

  // One-time initial load of the floating-window subset of settings.
  // After mount, the IPC channel above keeps state in sync.
  useEffect(() => {
    api.getSettings().then((settings) => {
      setFontSize(settings.subtitle_floating_font_size ?? 18)
      setTextColor(settings.subtitle_color ?? '#ffffff')
      setBackgroundOpacity(settings.subtitle_opacity ?? 0.8)
      setMode(normalizeSubtitleMode(settings.subtitle_mode))
    }).catch(() => {})
  }, [])

  // Toggle lock state
  const handleToggleLock = (locked: boolean, pointerOnControls: boolean) => {
    setIsLocked(locked)
    if (window.electronAPI) {
      window.electronAPI.setSubtitleIgnoreMouse(locked && !pointerOnControls)
    }
  }

  // === Reverse sync: floating -> main ===
  // When the user tweaks a control here, push the change to the main
  // renderer so it can be persisted via updateSettings. The main renderer
  // will then re-broadcast via `subtitle-settings` (our existing IPC
  // channel) so both windows converge on the same value. Local React state
  // is updated first to keep the UI snappy.
  const pushSetting = (patch: Record<string, unknown>) => {
    window.electronAPI?.requestSubtitleSettingsChange?.(patch)
  }
  const adjustFontSize = (delta: number) => {
    const next = Math.min(48, Math.max(10, fontSize + delta))
    if (next === fontSize) return
    setFontSize(next)
    pushSetting({ subtitle_floating_font_size: next })
  }
  const cycleColor = () => {
    const palette = ['#ffffff', '#ffd54f', '#7dd3fc', '#a7f3d0', '#fca5a5']
    const idx = palette.indexOf(textColor)
    const next = palette[(idx + 1) % palette.length]
    setTextColor(next)
    pushSetting({ subtitle_color: next })
  }
  const changeMode = (value: string) => {
    const next = normalizeSubtitleMode(value)
    setMode(next)
    pushSetting({ subtitle_mode: next })
  }

  const changeSource = (value: SubtitleSource) => {
    setSource(value)
    try { localStorage.setItem(FLOATING_SOURCE_KEY, value) } catch { /* Preview storage can be unavailable. */ }
  }
  // Hover control panel to temporarily disable ignore-mouse
  const handleMouseEnterControl = () => {
    if (isLocked && window.electronAPI) {
      window.electronAPI.setSubtitleIgnoreMouse(false)
    }
  }

  const handleMouseLeaveControl = () => {
    if (isLocked && window.electronAPI) {
      window.electronAPI.setSubtitleIgnoreMouse(true)
    }
  }

  return (
    <div className={`sub-window ${isLocked ? 'is-locked' : 'is-interactive'}`}>
      <header className="sub-window-header">
        {!isLocked && (
          <span className="sub-window-grip" title={t('subtitle.floating_drag')}>
            <span aria-hidden="true">⠿</span>
            <span className="sub-window-grip-label">{t('subtitle.floating_drag')}</span>
          </span>
        )}
        <div className="sub-window-actions"
          onMouseEnter={handleMouseEnterControl} onMouseLeave={handleMouseLeaveControl}>
          {!isLocked && (
            <>
              <button type="button" className="sub-win-btn" disabled={fontSize <= 10}
                title={t('subtitle.decrease_font', 'Smaller text')}
                aria-label={t('subtitle.decrease_font', 'Smaller text')} onClick={() => adjustFontSize(-2)}>A−</button>
              <button type="button" className="sub-win-btn" disabled={fontSize >= 48}
                title={t('subtitle.increase_font', 'Larger text')}
                aria-label={t('subtitle.increase_font', 'Larger text')} onClick={() => adjustFontSize(2)}>A+</button>
              <button type="button" className="sub-win-btn"
                title={t('subtitle.cycle_color', 'Cycle text color')}
                aria-label={t('subtitle.cycle_color', 'Cycle text color')} onClick={cycleColor}>
                <span className="sub-window-swatch" style={{ backgroundColor: textColor }} />
              </button>
              <select className="sub-win-btn sub-window-mode" value={mode}
                title={t('subtitle.display_menu', 'Display')}
                aria-label={t('subtitle.display_menu', 'Display')} onChange={event => changeMode(event.target.value)}>
                <option value="bilingual">{t('subtitle.floating_mode_bilingual')}</option>
                <option value="side_by_side">{t('subtitle.floating_mode_side')}</option>
                <option value="source_only">{t('subtitle.mode_source')}</option>
                <option value="target_only">{t('subtitle.mode_target')}</option>
              </select>
              <select className="sub-win-btn sub-window-source" value={source}
                title={t('subtitle.floating_source')} aria-label={t('subtitle.floating_source')}
                onChange={event => changeSource(event.target.value as SubtitleSource)}>
                <option value="receive">{t('subtitle.floating_receive')}</option>
                <option value="send">{t('subtitle.floating_send')}</option>
                <option value="both">{t('subtitle.floating_both')}</option>
              </select>
            </>
          )}
          <button type="button" className="sub-win-btn sub-win-lock"
            title={isLocked ? t('subtitle.unlock', 'Unlock') : t('subtitle.floating_lock_hint')}
            aria-label={isLocked ? t('subtitle.unlock', 'Unlock') : t('subtitle.lock', 'Lock')}
            onClick={event => handleToggleLock(!isLocked, Boolean(event.currentTarget.closest('.sub-window-actions')?.matches(':hover')))}>
            {isLocked ? <UnlockIcon size={14} /> : <LockIcon size={14} />}
          </button>
          <button type="button" className="sub-win-btn sub-win-close"
            title={t('common.close', 'Close')} aria-label={t('common.close', 'Close')}
            onClick={() => window.electronAPI?.closeSubtitleWindow()}>
            <CloseIcon size={15} />
          </button>
        </div>
      </header>

      <div className={`sub-window-content${source === 'both' ? ' sub-window-content--both' : ''}`}>
        {(source === 'both' ? SOURCES : [source]).map(direction => {
          const stream = subtitles?.[direction]
          const subtitle = mode === 'target_only' ? stream?.translated : stream?.latest
          return (
            <FloatingSubtitleText key={direction}
              subtitle={subtitle ?? null}
              speaker={source === 'both' ? t(direction === 'receive' ? 'subtitle.speaker_other' : 'subtitle.speaker_me') : undefined}
              mode={mode}
              fontSize={fontSize}
              textColor={textColor}
              backgroundOpacity={backgroundOpacity}
              isLocked={isLocked}
            />
          )
        })}
      </div>
    </div>
  )
}
