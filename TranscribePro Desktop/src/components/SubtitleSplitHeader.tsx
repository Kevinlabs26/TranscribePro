import React from 'react'
import { useTranslation } from '../i18n'
import { LockIcon, SearchIcon, UnlockIcon } from './Icons'
import type { MergeLevel } from '../shared/subtitleMerge'

interface SplitHeaderProps {
  title: string
  displayedCount: number
  streamControl?: React.ReactNode
  search: string
  showSearch: boolean
  onSearchChange: (value: string) => void
  onShowSearchChange: (open: boolean) => void
  frozen: boolean
  onToggleFreeze: () => void
  copyAllDisabled: boolean
  copyAllTitle: string
  onCopyAll: () => void
  newCount: number
  onCopyNew: () => void
  hasRealEntries: boolean
  onClear: () => void
  moreRef: React.RefObject<HTMLDetailsElement>
  morePopupRef: React.RefObject<HTMLDivElement>
  onToggleMore: () => void
  mode: string
  onModeChange: (mode: string) => void
  fontSize: number
  onAdjustFontSize: (delta: number) => void
  textColor: string
  colorOptions: { value: string; label: string }[]
  onTextColorChange: (color: string) => void
  spkFilter: number
  speakerIds: number[]
  streamType: 'receive' | 'send'
  onSpkFilterChange: (id: number) => void
  limit: number
  onLimitChange: (limit: number) => void
  mergeLevel: MergeLevel
  onMergeLevelChange: (level: MergeLevel) => void
  onExport: (fmt: 'txt' | 'srt' | 'json') => void
}

function SplitMoreDisplayFields(props: SplitHeaderProps) {
  const { t } = useTranslation()
  return (
    <>
      <label>
        {t('settings.subtitle.mode', 'Display mode')}
        <select className="stb-select" value={props.mode} onChange={(e) => props.onModeChange(e.target.value)}>
          <option value="bilingual">{t('subtitle.mode_bilingual')}</option>
          <option value="sidebyside">{t('subtitle.mode_sidebyside')}</option>
          <option value="source">{t('subtitle.mode_source')}</option>
          <option value="target">{t('subtitle.mode_target')}</option>
        </select>
      </label>
      <label>
        {t('subtitle.text_color')}
        <select className="stb-select" value={props.textColor} onChange={(e) => props.onTextColorChange(e.target.value)}>
          {props.colorOptions.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      </label>
    </>
  )
}

function SplitMoreFilterFields(props: SplitHeaderProps) {
  const { t } = useTranslation()
  const closeMore = () => {
    if (props.moreRef.current) props.moreRef.current.open = false
  }
  return (
    <>
      <label>
        {t('subtitle.all_speakers')}
        <select className="stb-select" value={props.spkFilter} onChange={(e) => props.onSpkFilterChange(Number(e.target.value))}>
          <option value={0}>{t('subtitle.all_speakers')}</option>
          {props.speakerIds.map((id) => (
            <option key={id} value={id}>
              {props.streamType === 'send' && id === 2 ? t('subtitle.speaker_me', 'Me')
                : props.streamType === 'receive' && id === 1 && props.speakerIds.length <= 1 ? t('subtitle.speaker_other', 'Other')
                  : `${t('subtitle.speaker')} ${id}`}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t('subtitle.range', 'Visible lines')}
        <select className="stb-select" value={props.limit} onChange={(e) => props.onLimitChange(Number(e.target.value))}>
          <option value={0}>{t('subtitle.no_limit')}</option>
          <option value={50}>50 {t('subtitle.limit_lines')}</option>
          <option value={20}>20 {t('subtitle.limit_lines')}</option>
        </select>
      </label>
      <label>
        {t('subtitle.merge_label', 'Merge short lines')}
        <select className="stb-select" value={props.mergeLevel} onChange={(e) => props.onMergeLevelChange(e.target.value as MergeLevel)}>
          <option value="off">{t('subtitle.merge_off', '不合并')}</option>
          <option value="conservative">{t('subtitle.merge_conservative', '轻度合并')}</option>
          <option value="normal">{t('subtitle.merge_normal', '标准合并')}</option>
        </select>
      </label>
      <label>
        {t('subtitle.export')}
        <select className="stb-select" defaultValue="" onChange={(e) => {
          if (e.target.value) {
            props.onExport(e.target.value as 'txt' | 'srt' | 'json')
            e.target.value = ''
            closeMore()
          }
        }}>
          <option value="" disabled>{t('subtitle.export')}</option>
          <option value="txt">TXT</option>
          <option value="srt">SRT</option>
          <option value="json">JSON</option>
        </select>
      </label>
    </>
  )
}

function SplitMoreFooter(props: SplitHeaderProps) {
  const { t } = useTranslation()
  const closeMore = () => {
    if (props.moreRef.current) props.moreRef.current.open = false
  }
  return (
    <>
      <div className="sp-pop-full sp-pop-row">
        <div className="stb-display-field" role="group" aria-label={t('subtitle.font_size')}>
          {t('subtitle.font_size')}
          <span className="stb-group">
            <button type="button" className="stb-btn" disabled={props.fontSize <= 10} aria-label={`${t('subtitle.font_size')} −`} onClick={() => props.onAdjustFontSize(-1)}>A−</button>
            <button type="button" className="stb-btn" disabled={props.fontSize >= 24} aria-label={`${t('subtitle.font_size')} +`} onClick={() => props.onAdjustFontSize(1)}>A+</button>
            <span className="stb-label">{props.fontSize}</span>
          </span>
        </div>
        {window.electronAPI?.toggleSubtitleWindow && (
          <button
            type="button"
            className="stb-btn"
            style={{ alignSelf: 'flex-end' }}
            onClick={() => { window.electronAPI?.toggleSubtitleWindow?.(); closeMore() }}
          >
            {t('subtitle.floating', 'Floating window')}
          </button>
        )}
      </div>
      <div className="sp-pop-divider sp-pop-full" aria-hidden="true" />
      <div className="sp-pop-full sp-pop-actions">
        <button type="button" className="sp-pop-action" disabled={props.copyAllDisabled} onClick={() => { props.onCopyAll(); closeMore() }}>
          {t('subtitle.copy_all', '复制全部')}
        </button>
        <button type="button" className="sp-pop-action" disabled={props.newCount === 0} onClick={() => { props.onCopyNew(); closeMore() }}>
          {t('subtitle.copy_new', 'Copy new ({count})', { count: props.newCount })}
        </button>
        <button type="button" className="sp-pop-action sp-pop-action--danger" disabled={!props.hasRealEntries} onClick={() => { props.onClear(); closeMore() }}>
          {t('subtitle.clear')}
        </button>
      </div>
    </>
  )
}

/** Single-row compact subtitle panel header used when side-by-side split view is enabled. */
export const SubtitleSplitHeader: React.FC<SplitHeaderProps> = (props) => {
  const { t } = useTranslation()
  return (
    <div className="sp-header sp-header--split">
      <div className="sp-split-bar" role="toolbar" aria-label={t('subtitle.toolbar', 'Subtitle tools')}>
        <div className="sp-split-left">
          <span className="sp-header-title">{props.title}</span>
          {props.displayedCount > 0 && <span className="sp-header-count">{props.displayedCount}</span>}
          {props.streamControl}
        </div>
        <div className="sp-split-actions">
          {props.showSearch ? (
            <input
              className="stb-search stb-search--split"
              aria-label={t('subtitle.search')}
              placeholder={`${t('subtitle.search')}...`}
              value={props.search}
              onChange={(e) => props.onSearchChange(e.target.value)}
              onBlur={() => { if (!props.search) props.onShowSearchChange(false) }}
              autoFocus
            />
          ) : (
            <button type="button" className="stb-btn stb-btn--icon" aria-label={t('subtitle.search')} title={t('subtitle.search')} onClick={() => props.onShowSearchChange(true)}>
              <SearchIcon size={13} />
            </button>
          )}
          <button
            type="button"
            className={`stb-btn stb-btn--icon ${props.frozen ? 'active' : ''}`}
            aria-pressed={props.frozen}
            aria-label={props.frozen ? t('subtitle.frozen') : t('subtitle.freeze')}
            title={props.frozen ? t('subtitle.frozen') : t('subtitle.freeze')}
            onClick={props.onToggleFreeze}
          >
            {props.frozen ? <LockIcon size={13} /> : <UnlockIcon size={13} />}
          </button>
          <button
            type="button"
            className="sp-header-copy sp-header-copy--compact"
            disabled={props.copyAllDisabled}
            title={props.copyAllTitle}
            onClick={props.onCopyAll}
          >
            {t('subtitle.copy', '复制')}
          </button>
          <details className="stb-more-menu" ref={props.moreRef} onToggle={props.onToggleMore}>
            <summary className="stb-btn stb-btn--compact">{t('subtitle.more', 'More')}</summary>
            <div className="stb-display-pop" ref={props.morePopupRef} role="group" aria-label={t('subtitle.more', 'More')}>
              <SplitMoreDisplayFields {...props} />
              <SplitMoreFilterFields {...props} />
              <SplitMoreFooter {...props} />
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}
