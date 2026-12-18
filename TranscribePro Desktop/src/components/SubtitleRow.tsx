/**
 * Memoized single row component for SubtitlePanel.
 *
 * Uses a value-based comparator on DisplayEntry so high-frequency caption
 * flushes only re-render the actively changing tail rows.
 */

import React from 'react'
import type { SubtitleEntry } from '../types'
import { joinUtterance, type DisplayEntry } from '../shared/subtitleMerge'
import { isResumeDivider } from '../shared/sessionResume'
import type { ResolvedTheme } from '../shared/theme'
import { resolvePanelSubtitleColor } from '../shared/subtitleColor'

const SPEAKER_COLORS = [
  '#4fc3f7', '#ffd54f', '#81c784', '#f06292',
  '#ba68c8', '#ff8a65', '#4dd0e1', '#aed581',
]

const SUBTITLE_STATUSES = {
  translating: ['…', 'subtitle.translating'],
  translationFailed: ['!', 'subtitle.translation_failed'],
  queued: ['◷', 'subtitle.audio_queued'],
  synthesizing: ['…', 'subtitle.audio_synthesizing'],
  playing: ['▶', 'subtitle.audio_playing'],
  played: ['✓', 'subtitle.audio_played'],
  failed: ['', 'console.speech_failed'],
  skipped: ['', 'subtitle.audio_skipped'],
  muted: ['–', 'console.speech_muted'],
  cancelled: ['–', 'subtitle.audio_cancelled'],
} as const

function getSpeakerColor(id: number): string {
  if (id <= 0) return '#a1a1aa'
  return SPEAKER_COLORS[(id - 1) % SPEAKER_COLORS.length]
}

function getSpeakerTag(id: number): string {
  return id > 0 ? `${id}` : ''
}

function getSubtitleStatus(part: SubtitleEntry) {
  if (!part.isFinal) return 'translating'
  if (part.translationFailed) return 'translationFailed'
  return part.speechStatus
}

export interface SubtitleRowProps {
  entry: DisplayEntry
  mode: string
  fontSize: number
  textColor: string
  resolvedTheme: ResolvedTheme
  streamType: 'receive' | 'send'
  isSingleOtherSpeaker: boolean
  highlightSource: (text: string) => React.ReactNode
  highlightTarget: (text: string) => React.ReactNode
  retryingEntryId: number | null
  onCopyLine: (entry: DisplayEntry) => void
  onRetryTranslation: (part: SubtitleEntry) => Promise<void>
  t: (key: string, fallback?: string, vars?: Record<string, any>) => string
}

function areDisplayEntriesEqual(a: DisplayEntry, b: DisplayEntry): boolean {
  if (a === b) return true
  if (
    a.key !== b.key
    || a.sentenceId !== b.sentenceId
    || a.sourceText !== b.sourceText
    || a.translatedText !== b.translatedText
    || a.isFinal !== b.isFinal
    || a.mergedCount !== b.mergedCount
    || a.timestamp !== b.timestamp
    || a.speakerId !== b.speakerId
    || a.inputKind !== b.inputKind
    || a.entryKind !== b.entryKind
    || a.parts.length !== b.parts.length
  ) {
    return false
  }
  for (let i = 0; i < a.parts.length; i += 1) {
    const pa = a.parts[i]
    const pb = b.parts[i]
    if (
      pa.sentenceId !== pb.sentenceId
      || pa.sourceText !== pb.sourceText
      || pa.translatedText !== pb.translatedText
      || pa.isFinal !== pb.isFinal
      || pa.speechStatus !== pb.speechStatus
      || pa.translationFailed !== pb.translationFailed
      || pa.historyEntryId !== pb.historyEntryId
      || pa.sessionId !== pb.sessionId
    ) {
      return false
    }
  }
  return true
}

function areSubtitleRowPropsEqual(prev: SubtitleRowProps, next: SubtitleRowProps): boolean {
  return (
    prev.mode === next.mode
    && prev.fontSize === next.fontSize
    && prev.textColor === next.textColor
    && prev.resolvedTheme === next.resolvedTheme
    && prev.streamType === next.streamType
    && prev.isSingleOtherSpeaker === next.isSingleOtherSpeaker
    && prev.highlightSource === next.highlightSource
    && prev.highlightTarget === next.highlightTarget
    && prev.retryingEntryId === next.retryingEntryId
    && prev.onCopyLine === next.onCopyLine
    && prev.onRetryTranslation === next.onRetryTranslation
    && prev.t === next.t
    && areDisplayEntriesEqual(prev.entry, next.entry)
  )
}

function renderSegmentedText(
  entry: DisplayEntry,
  key: 'sourceText' | 'translatedText',
  rowMode: string,
  highlight: (text: string) => React.ReactNode,
  retryingEntryId: number | null,
  onRetryTranslation: (part: SubtitleEntry) => Promise<void>,
  t: SubtitleRowProps['t'],
): React.ReactNode {
  const showStatus = (part: SubtitleEntry) =>
    (key === 'sourceText') === (rowMode === 'source' || (rowMode !== 'target' && !part.translatedText))
    && getSubtitleStatus(part)
  if (!entry.parts.some(showStatus)) return highlight(entry[key])

  const parts = entry.parts.filter((part) => part[key].trim() || (rowMode === 'target' && showStatus(part)))
  let previous = ''
  return parts.map((part) => {
    const text = part[key].trim()
    const joined = joinUtterance(previous, text)
    const separator = text ? joined.slice(previous.length, joined.length - text.length) : ''
    if (text) previous = text
    const state = showStatus(part)
    const [icon, labelKey] = state ? SUBTITLE_STATUSES[state] : ['', '']
    const label = state ? t(labelKey) : undefined
    return (
      <React.Fragment key={part.sentenceId}>
        {separator}{highlight(text)}
        {state && (
          <span
            className={`sr-status${state === 'played' ? ' sr-played' : ''}`}
            role={icon ? 'img' : undefined}
            data-subtitle-status={state}
            aria-label={icon ? label : undefined}
            title={icon ? label : undefined}
          >
            {icon || label}
          </span>
        )}
        {state === 'translationFailed' && part.historyEntryId && part.sessionId && (
          <button
            type="button"
            className="sr-retry"
            data-subtitle-status="retry"
            disabled={retryingEntryId !== null}
            onClick={() => void onRetryTranslation(part)}
          >
            {retryingEntryId === part.historyEntryId
              ? t('history.retrying_translation', 'Translating…')
              : t('history.retry_translation', 'Retry translation')}
          </button>
        )}
      </React.Fragment>
    )
  })
}

export const SubtitleRow = React.memo<SubtitleRowProps>(function SubtitleRow({
  entry,
  mode,
  fontSize,
  textColor,
  resolvedTheme,
  streamType,
  isSingleOtherSpeaker,
  highlightSource,
  highlightTarget,
  retryingEntryId,
  onCopyLine,
  onRetryTranslation,
  t,
}) {
  if (isResumeDivider(entry)) {
    return (
      <div className="subtitle-resume-divider" role="separator">
        <span>{t('subtitle.resumed_at', 'Resumed at {time}', { time: entry.timestamp })}</span>
      </div>
    )
  }

  const rowMode = entry.inputKind === 'typed' ? 'bilingual' : mode
  const color = getSpeakerColor(entry.speakerId)
  const tag = getSpeakerTag(entry.speakerId)
  const resolvedTargetColor = resolvePanelSubtitleColor(textColor, resolvedTheme)
  const tgtStyle: React.CSSProperties = {
    color: resolvedTargetColor,
    fontWeight: entry.isFinal ? 500 : 400,
    fontStyle: entry.isFinal ? 'normal' : 'italic',
    fontSize,
    lineHeight: 1.45,
  }
  const srcStyle: React.CSSProperties = {
    fontSize: Math.max(11, fontSize - 1),
    lineHeight: 1.4,
  }

  const sourceNode = renderSegmentedText(entry, 'sourceText', rowMode, highlightSource, retryingEntryId, onRetryTranslation, t)
  const targetNode = renderSegmentedText(entry, 'translatedText', rowMode, highlightTarget, retryingEntryId, onRetryTranslation, t)

  let body: React.ReactNode
  if (rowMode === 'source') {
    body = <span className="sr-source" data-subtitle-text style={srcStyle}>{sourceNode}</span>
  } else if (rowMode === 'target') {
    body = <span className="sr-target" data-subtitle-text style={tgtStyle}>{targetNode}</span>
  } else if (rowMode === 'sidebyside') {
    body = (
      <div className="sr-sbs">
        <div className="sr-sbs-left">
          <span className="sr-source" data-subtitle-text style={srcStyle}>{sourceNode}</span>
        </div>
        <div className="sr-sbs-divider" />
        <div className="sr-sbs-right">
          <span className="sr-target" data-subtitle-text style={tgtStyle}>{targetNode}</span>
        </div>
      </div>
    )
  } else {
    body = (
      <>
        {entry.sourceText ? (
          <span className="sr-source" data-subtitle-text style={srcStyle}>{sourceNode}</span>
        ) : null}
        {entry.translatedText ? (
          <span className="sr-target" data-subtitle-text style={tgtStyle}>{targetNode}</span>
        ) : null}
        {!entry.sourceText && !entry.translatedText ? (
          <span className="sr-target" style={{ ...tgtStyle, opacity: 0.4 }}>{'…'}</span>
        ) : null}
      </>
    )
  }

  const isMe = streamType === 'send' && entry.speakerId === 2
  const isOther = isSingleOtherSpeaker
  const rowClass = [
    'subtitle-row',
    `mode-${rowMode}`,
    entry.isFinal ? '' : 'temp',
    isMe ? 'is-me' : '',
    isOther ? 'is-other' : '',
    !isMe && !isOther ? 'is-neutral' : '',
  ].filter(Boolean).join(' ')
  const displayName = isMe
    ? t('subtitle.speaker_me', 'Me')
    : isOther
      ? t('subtitle.speaker_other', 'Other')
      : (tag ? `${t('subtitle.speaker', 'Speaker')} ${tag}` : '')

  return (
    <div className={rowClass}>
      <div className="sr-meta">
        <span className="sr-time">{entry.timestamp}</span>
        {displayName && (
          <span
            className="sr-speaker"
            style={{
              color: isMe
                ? (resolvedTheme === 'light' ? '#c2410c' : '#fb923c')
                : isOther
                  ? (resolvedTheme === 'light' ? '#7c3aed' : '#a78bfa')
                  : color,
            }}
          >
            {displayName}
          </span>
        )}
        {entry.mergedCount > 1 && (
          <span className="sr-merged" title={t('subtitle.merged_hint', 'Merged short segments')}>
            ×{entry.mergedCount}
          </span>
        )}
        {!entry.isFinal && <span className="sr-live-dot" aria-hidden="true" />}
        <button
          type="button"
          className="sr-copy"
          title={t('subtitle.copy_line', 'Copy line')}
          onClick={(ev) => {
            ev.stopPropagation()
            onCopyLine(entry)
          }}
        >
          {t('subtitle.copy', '复制')}
        </button>
      </div>
      <div className="sr-bubble">
        {body}
      </div>
    </div>
  )
}, areSubtitleRowPropsEqual)
