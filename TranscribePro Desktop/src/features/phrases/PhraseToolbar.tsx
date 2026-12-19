import React, { useRef } from 'react'
import { SearchIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import { languageOptions } from '../../shared/constants'

interface PhraseToolbarProps {
  popout: boolean
  alwaysOnTop: boolean
  onToggleAlwaysOnTop: () => void
  search: string
  onSearchChange: (val: string) => void
  targetLang: string
  onTargetLangChange: (val: string) => void
  onAdd: () => void
  onImportFile: (file: File) => void
  onExport: (fmt: 'json' | 'csv') => void
  isPlaying: boolean
  onStopPlayback: () => void
  batchMode?: boolean
  selectedCount?: number
  hasPhrases?: boolean
  onToggleBatchMode?: () => void
  uncachedCount?: number
  prewarmProgress?: { done: number; total: number } | null
  isCallActive?: boolean
  onPrewarmAll?: () => void
}

export const PhraseToolbar: React.FC<PhraseToolbarProps> = ({
  popout, alwaysOnTop, onToggleAlwaysOnTop, search, onSearchChange, targetLang, onTargetLangChange,
  onAdd, onImportFile, onExport, isPlaying, onStopPlayback,
  batchMode = false, selectedCount = 0, hasPhrases = false, onToggleBatchMode,
  uncachedCount = 0, prewarmProgress = null, isCallActive = false, onPrewarmAll,
}) => {
  const { t } = useTranslation()
  const fileRef = useRef<HTMLInputElement | null>(null)
  const moreRef = useRef<HTMLDetailsElement | null>(null)
  const langOpts = languageOptions(t, { includeAuto: false })

  return (
    <header className="ph-toolbar">
      <div className="ph-search-wrap">
        <SearchIcon size={13} />
        <input
          className="ph-search-input"
          placeholder={t('phrases.search_placeholder', 'Search phrases…')}
          value={search}
          onChange={(e) => onSearchChange(e.target.value)}
        />
      </div>
      <select className="ph-select" value={targetLang} onChange={(e) => onTargetLangChange(e.target.value)} aria-label={t('phrases.target_lang', 'Target language')}>
        <option value="">{t('phrases.all_languages', 'All languages')}</option>
        {langOpts.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
      {isPlaying && (
        <button type="button" className="ph-btn ph-btn--danger" onClick={onStopPlayback}>
          {t('phrases.stop_esc', 'Stop (Esc)')}
        </button>
      )}
      <div className="ph-toolbar-right">
        {popout ? (
          <button
            type="button"
            className={`ph-btn ph-btn--ghost${alwaysOnTop ? ' is-active' : ''}`}
            onClick={onToggleAlwaysOnTop}
          >
            {alwaysOnTop ? t('phrases.unpin_top', 'Pinned on top') : t('phrases.pin_top', 'Pin on top')}
          </button>
        ) : window.electronAPI?.togglePhraseWindow && (
          <button
            type="button"
            className="ph-btn ph-btn--ghost"
            title={t('phrases.popout_hint', 'Open standalone window for a second screen')}
            onClick={() => window.electronAPI?.togglePhraseWindow?.()}
          >
            {t('phrases.popout', '2nd screen')}
          </button>
        )}
        {hasPhrases && onPrewarmAll && (
          <button
            type="button"
            className="ph-btn ph-btn--ghost"
            disabled={Boolean(prewarmProgress) || uncachedCount === 0 || isCallActive}
            title={isCallActive && uncachedCount > 0
              ? t('phrases.prewarm_paused_in_call', 'Audio pre-generation pauses during an active call to protect live translation')
              : undefined}
            onClick={onPrewarmAll}
          >
            {prewarmProgress
              ? t('phrases.prewarm_progress', 'Caching {done}/{total}…', prewarmProgress)
              : uncachedCount === 0
                ? t('phrases.prewarm_all_ready', 'All audio ready')
                : isCallActive
                  ? t('phrases.prewarm_paused_btn', 'Pre-gen paused')
                  : t('phrases.prewarm_all', 'Pre-generate audio ({n})', { n: uncachedCount })}
          </button>
        )}
        {onToggleBatchMode && (
          <button
            type="button"
            className={`ph-btn ph-btn--ghost${batchMode || selectedCount > 0 ? ' is-active' : ''}`}
            disabled={!hasPhrases && !batchMode && selectedCount === 0}
            onClick={onToggleBatchMode}
          >
            {batchMode || selectedCount > 0
              ? t('phrases.batch_done', 'Done')
              : t('phrases.batch_manage', 'Batch')}
          </button>
        )}
        <details className="ph-more" ref={moreRef}>
          <summary className="ph-btn ph-btn--ghost">{t('subtitle.more', 'More')}</summary>
          <div className="ph-more-pop">
            <button type="button" onClick={() => { fileRef.current?.click(); if (moreRef.current) moreRef.current.open = false }}>
              {t('phrases.import', 'Import CSV / JSON')}
            </button>
            <button type="button" onClick={() => { onExport('csv'); if (moreRef.current) moreRef.current.open = false }}>
              {t('glossary.export_csv', 'Export CSV')}
            </button>
            <button type="button" onClick={() => { onExport('json'); if (moreRef.current) moreRef.current.open = false }}>
              {t('glossary.export_json', 'Export JSON')}
            </button>
          </div>
        </details>
        <button type="button" className="ph-btn ph-btn--primary" onClick={onAdd}>
          + {t('glossary.add', 'Add')}
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".csv,.tsv,.json,.txt"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) onImportFile(f)
          e.target.value = ''
        }}
      />
    </header>
  )
}
