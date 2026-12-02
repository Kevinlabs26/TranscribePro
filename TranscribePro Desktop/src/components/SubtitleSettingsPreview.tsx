import React from 'react'
import type { AppSettings } from '../types'
import { useTranslation } from '../i18n'
import { normalizeSubtitleMode } from '../shared/subtitleMode'

type PreviewSettings = Partial<AppSettings>

export const SubtitleSettingsPreview: React.FC<{ settings: PreviewSettings }> = ({ settings }) => {
  const { t } = useTranslation()
  const mode = normalizeSubtitleMode(settings.subtitle_mode)
  return (
    <div className="subtitle-preview-grid">
      {(['panel', 'floating'] as const).map(kind => {
        const size = kind === 'panel' ? settings.subtitle_panel_font_size ?? 13 : settings.subtitle_floating_font_size ?? 18
        return (
          <div key={kind}>
            <p className="subtitle-preview-label">{t(kind === 'panel' ? 'settings.subtitle.panel_preview' : 'settings.subtitle.floating_window', kind === 'panel' ? 'Subtitle panel' : 'Floating subtitles')}</p>
            <div className="subtitle-preview-surface">
              <div className={`subtitle-preview subtitle-preview--${kind} subtitle-preview--${mode}`}
                style={{
                  fontSize: size,
                  color: settings.subtitle_color ?? '#ececec',
                  background: kind === 'floating' ? `rgba(0, 0, 0, ${settings.subtitle_opacity ?? 0.8})` : '#171717',
                }}>
                {mode !== 'target_only' && <p style={{ fontSize: kind === 'floating' ? size * 0.8 : Math.max(11, size - 1), color: 'rgba(255,255,255,0.85)' }}>{t('settings.subtitle.sample_source', 'Welcome to the meeting.')}</p>}
                {mode !== 'source_only' && <p style={{ fontWeight: kind === 'floating' ? 700 : 500 }}>{t('settings.subtitle.sample_target', '欢迎参加会议。')}</p>}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
