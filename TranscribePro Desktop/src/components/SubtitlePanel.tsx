/**
 * TranscribePro - Live subtitle panel
 *
 * Header: Title ┊ Clear
 * Toolbar: Search | Mode | Freeze | Display | More (filters and export)
 *
 * Display is meeting-oriented: same-speaker short fragments merge into one bubble,
 * neutral target text, stable bubble width, tighter density.
 * List uses natural-height flow (not virtualized rows) so spacing between bubbles
 * stays perfectly even.
 */

import React, { useRef, useCallback, useState, useEffect, useMemo } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import type { Direction, SubtitleEntry, SubtitleCopyProgress } from '../types'
import { SearchIcon, LockIcon, UnlockIcon, MicEmptyIcon } from './Icons'
import { EmptyState } from './EmptyState'
import { SubtitleSummaryMarkdown } from './SubtitleSummaryMarkdown'
import { SubtitleSplitHeader } from './SubtitleSplitHeader'
import { useTranslation } from '../i18n'
import { api } from '../api/client'
import { colorOptions } from '../shared/constants'
import { createGlossaryHighlighter } from '../shared/glossaryHighlight'
import {
  broadcastAndSaveSubtitleDisplay,
  getSubtitleDisplayRevision,
  shouldApplySubtitleEvent,
  type SubtitleDisplayPatch,
} from '../shared/subtitleDisplaySync'
import { toSimplifiedChinese } from '../shared/zhSimplified'
import {
  mergeForDisplay as mergeEntries,
  joinUtterance,
  type DisplayEntry,
  type MergeLevel,
} from '../shared/subtitleMerge'
import { useFeedback } from './AppFeedback'
import { normalizeSubtitleMode } from '../shared/subtitleMode'
import { finalizedSubtitles, selectedSubtitleText } from '../shared/subtitleSelection'
import type { ResolvedTheme } from '../shared/theme'
import { getCurrentResolvedTheme, resolvePanelSubtitleColor } from '../shared/subtitleColor'
import { isResumeDivider } from '../shared/sessionResume'
import { highlightSearchMatches } from '../shared/searchHighlight'

const SPEAKER_COLORS = [
  '#4fc3f7', '#ffd54f', '#81c784', '#f06292',
  '#ba68c8', '#ff8a65', '#4dd0e1', '#aed581',
]
function spkColor(id: number): string {
  if (id <= 0) return '#a1a1aa'
  return SPEAKER_COLORS[(id - 1) % SPEAKER_COLORS.length]
}
function spkTag(id: number): string { return id > 0 ? `${id}` : '' }

const FILTER_ALL = 0
const MERGE_LS_KEY = 'transcribepro.subtitleMergeLevel'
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

function subtitleStatus(part: SubtitleEntry) {
  if (!part.isFinal) return 'translating'
  if (part.translationFailed) return 'translationFailed'
  return part.speechStatus
}

function modeToSetting(mode: string): string {
  if (mode === 'source') return 'source_only'
  if (mode === 'target') return 'target_only'
  if (mode === 'sidebyside') return 'side_by_side'
  return 'bilingual'
}

function settingToMode(setting: string | undefined): string {
  setting = normalizeSubtitleMode(setting)
  if (setting === 'source_only') return 'source'
  if (setting === 'target_only') return 'target'
  if (setting === 'side_by_side') return 'sidebyside'
  return 'bilingual'
}

function loadMergeLevel(): MergeLevel {
  try {
    const v = localStorage.getItem(MERGE_LS_KEY)
    if (v === 'off' || v === 'conservative' || v === 'normal') return v
  } catch { /* ignore */ }
  return 'normal'
}

interface Props {
  entries: SubtitleEntry[]
  isRunning: boolean
  streamType: 'receive' | 'send'
  transcribeOnly: boolean
  copyProgress: SubtitleCopyProgress
  onCopyProgress: (direction: Direction, scope: number, through: number) => void
  onRetryTranslation: (direction: Direction, part: SubtitleEntry) => Promise<void>
  splitView: boolean
  streamControl?: React.ReactNode
}

export const SubtitlePanel: React.FC<Props> = React.memo(({
  entries, isRunning, streamType, transcribeOnly, copyProgress, onCopyProgress, onRetryTranslation, splitView, streamControl,
}) => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { toast } = useFeedback()
  const [retryingEntryId, setRetryingEntryId] = useState<number | null>(null)
  const retryTranslation = useCallback(async (part: SubtitleEntry) => {
    if (retryingEntryId !== null || !part.historyEntryId) return
    setRetryingEntryId(part.historyEntryId)
    try {
      await onRetryTranslation(streamType, part)
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      setRetryingEntryId(null)
    }
  }, [retryingEntryId, onRetryTranslation, streamType, toast])
  const COLOR_OPTS = colorOptions(t)
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)
  const [frozen, setFrozen] = useState(false)
  const [spkFilter, setSpkFilter] = useState(FILTER_ALL)
  const [search, setSearch] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [limit, setLimit] = useState(0)
  const [mode, setMode] = useState('bilingual')
  const [mergeLevel, setMergeLevel] = useState<MergeLevel>(() => loadMergeLevel())
  const [fontSize, setFontSize] = useState(13)
  const fontSizeRef = useRef(13)
  const lastAppliedRevRef = useRef(getSubtitleDisplayRevision())
  const [textColor, setTextColor] = useState('#ececec')
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(getCurrentResolvedTheme)
  const [displayOpen, setDisplayOpen] = useState(false)
  const displayRef = useRef<HTMLDivElement | null>(null)
  const moreRef = useRef<HTMLDetailsElement | null>(null)
  const morePopupRef = useRef<HTMLDivElement | null>(null)
  const [glossarySource, setGlossarySource] = useState<string[]>([])
  const [glossaryTarget, setGlossaryTarget] = useState<string[]>([])
  const normalizedSearch = useMemo(() => toSimplifiedChinese(search.trim()), [search])
  const glossaryHighlightSource = useMemo(() => createGlossaryHighlighter(glossarySource), [glossarySource])
  const glossaryHighlightTarget = useMemo(() => createGlossaryHighlighter(glossaryTarget), [glossaryTarget])
  const highlightSource = useMemo(
    () => (text: string) => highlightSearchMatches(glossaryHighlightSource(text), normalizedSearch),
    [glossaryHighlightSource, normalizedSearch],
  )
  const highlightTarget = useMemo(
    () => (text: string) => highlightSearchMatches(glossaryHighlightTarget(text), normalizedSearch),
    [glossaryHighlightTarget, normalizedSearch],
  )
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [selectionMenu, setSelectionMenu] = useState<{ text: string; x: number; y: number } | null>(null)
  const [summary, setSummary] = useState<{ text: string; result?: string; error?: string } | null>(null)
  const [editingSummary, setEditingSummary] = useState(false)
  const [summarizing, setSummarizing] = useState(false)
  const bulkCopyBusy = useRef(false)
  const ready = useMemo(() => finalizedSubtitles(entries), [entries])
  const newEntries = useMemo(() => ready.filter(entry => entry.sentenceId > copyProgress.through), [ready, copyProgress.through])
  const isFiltered = Boolean(normalizedSearch || spkFilter !== FILTER_ALL || limit > 0)
  const title = splitView
    ? streamType === 'receive' ? t('console.tab_receive') : t('console.tab_send')
    : t('subtitle.title')

  useEffect(() => {
    setSelectionMenu(null)
    setSummary(null)
    setEditingSummary(false)
  }, [streamType, copyProgress.scope])

  useEffect(() => {
    const fetchStartRev = getSubtitleDisplayRevision()
    api.getSettings().then((settings) => {
      if (getSubtitleDisplayRevision() !== fetchStartRev) return
      const nextFontSize = settings.subtitle_panel_font_size ?? 13
      fontSizeRef.current = nextFontSize
      setFontSize(nextFontSize)
      setTextColor(settings.subtitle_color ?? '#ececec')
      setMode(settingToMode(settings.subtitle_mode))
    }).catch(() => {})
    const syncSettings = (event: Event) => {
      const detail = (event as CustomEvent<Record<string, unknown>>).detail
      const { apply, nextRev } = shouldApplySubtitleEvent(detail, lastAppliedRevRef.current)
      lastAppliedRevRef.current = nextRev
      if (!apply) return
      if (typeof detail?.subtitle_panel_font_size === 'number') {
        fontSizeRef.current = detail.subtitle_panel_font_size
        setFontSize(detail.subtitle_panel_font_size)
      }
      if (typeof detail?.subtitle_color === 'string') setTextColor(detail.subtitle_color)
      if (typeof detail?.subtitle_mode === 'string') setMode(settingToMode(detail.subtitle_mode))
    }
    window.addEventListener('subtitle-settings-change', syncSettings)
    return () => window.removeEventListener('subtitle-settings-change', syncSettings)
  }, [])

  useEffect(() => {
    const handleThemeChange = (event: Event) => {
      const detail = (event as CustomEvent<{ resolved?: ResolvedTheme }>).detail
      setResolvedTheme(detail?.resolved ?? getCurrentResolvedTheme())
    }
    window.addEventListener('app-theme-change', handleThemeChange)
    return () => window.removeEventListener('app-theme-change', handleThemeChange)
  }, [])

  useEffect(() => {
    const loadPhrases = () => {
      api.getGlossaryPhrases()
        .then((p) => {
          setGlossarySource(p.source || [])
          setGlossaryTarget(p.target || [])
        })
        .catch(() => {
          setGlossarySource([])
          setGlossaryTarget([])
        })
    }
    loadPhrases()
    const timer = window.setInterval(loadPhrases, 30000)
    const onFocus = () => loadPhrases()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [])

  const filtered = useMemo(() => entries.filter((e) => {
    if (isResumeDivider(e)) return !normalizedSearch && spkFilter === FILTER_ALL
    if (spkFilter !== FILTER_ALL && e.speakerId !== spkFilter) return false
    if (normalizedSearch) {
      const kw = normalizedSearch.toLowerCase()
      const src = toSimplifiedChinese(e.sourceText || '').toLowerCase()
      const tgt = toSimplifiedChinese(e.translatedText || '').toLowerCase()
      if (!src.includes(kw) && !tgt.includes(kw)) return false
    }
    return true
  }), [entries, spkFilter, normalizedSearch])

  const limited = useMemo(
    () => filtered.slice(-(limit || 500)),
    [filtered, limit],
  )

  const displayed = useMemo(
    () => mergeEntries(
      limited,
      { level: mergeLevel },
      toSimplifiedChinese,
    ),
    [limited, mergeLevel],
  )
  const displayedReal = useMemo(
    () => displayed.filter((e) => !isResumeDivider(e)),
    [displayed],
  )
  const hasRealEntries = useMemo(
    () => entries.some((e) => !isResumeDivider(e)),
    [entries],
  )

  const tailContentKey = useMemo(() => {
    const n = displayed.length
    if (n === 0) return '0'
    const parts: string[] = []
    for (let i = Math.max(0, n - 4); i < n; i++) {
      const e = displayed[i]
      parts.push(`${e.key}:${e.sourceText.length}:${e.translatedText.length}:${e.isFinal ? 1 : 0}:${e.mergedCount}`)
    }
    return parts.join('|')
  }, [displayed])

  const isSendTranscript = streamType === 'send' && transcribeOnly
  const emptyTitle = isSendTranscript
    ? t('subtitle.empty_send_transcript', '等待你的发言')
    : streamType === 'send'
      ? t('subtitle.empty_send', '等待你的语音')
      : isRunning ? t('subtitle.empty_running') : t('subtitle.empty_waiting')
  const emptyHint = isSendTranscript
    ? t('subtitle.empty_send_transcript_hint', '你的发言会实时转录在这里')
    : streamType === 'send'
      ? t('subtitle.empty_send_hint', '启动后会翻译并播放你的发言')
      : isRunning ? t('subtitle.empty_hint_running') : t('subtitle.empty_hint_idle')

  const scrollToBottom = useCallback((force = false) => {
    const el = listScrollRef.current
    if (!el) return
    if (!force && (frozen || !stickToBottomRef.current)) return
    const selection = window.getSelection()
    if (!force && selection?.anchorNode && !selection.isCollapsed && el.contains(selection.anchorNode)) return
    el.scrollTop = el.scrollHeight
  }, [frozen])

  useEffect(() => {
    scrollToBottom()
  }, [displayed.length, tailContentKey, fontSize, mode, scrollToBottom])

  // Track whether the user is near the bottom so we only auto-follow then.
  const onListScroll = useCallback(() => {
    const el = listScrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    stickToBottomRef.current = distance < 48
  }, [])

  const speakerIds = useMemo(
    () => Array.from(new Set(entries.filter((e) => e.speakerId > 0).map((e) => e.speakerId))).sort(),
    [entries],
  )

  const updateSubtitleSetting = (patch: SubtitleDisplayPatch) => {
    const rev = broadcastAndSaveSubtitleDisplay(
      patch,
      (merged) => api.updateSettings(merged as any),
      (exc: any) => {
        toast(
          exc?.message || t('subtitle.save_failed', 'Could not save subtitle setting'),
          'error',
        )
      },
    )
    lastAppliedRevRef.current = rev
  }

  const adjustFs = (delta: number) => {
    const currentSize = fontSizeRef.current
    const value = Math.min(24, Math.max(10, currentSize + delta))
    if (value === currentSize) return
    fontSizeRef.current = value
    setFontSize(value)
    updateSubtitleSetting({ subtitle_panel_font_size: value })
  }

  const fitMoreMenu = useCallback(() => {
    const menu = moreRef.current
    const popup = morePopupRef.current
    if (!menu?.open || !popup) return

    const anchor = menu.getBoundingClientRect()
    const above = Math.max(0, anchor.top - 12)
    const below = Math.max(0, window.innerHeight - anchor.bottom - 12)
    const neededHeight = popup.scrollHeight + popup.offsetHeight - popup.clientHeight
    const openAbove = neededHeight > below && above > below
    menu.toggleAttribute('data-open-above', openAbove)
    popup.style.maxHeight = `${openAbove ? above : below}px`

    const alignedLeft = anchor.right - popup.offsetWidth
    const left = Math.max(8, Math.min(alignedLeft, window.innerWidth - popup.offsetWidth - 8))
    popup.style.right = `${alignedLeft - left}px`
  }, [])

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!displayRef.current?.contains(e.target as Node)) setDisplayOpen(false)
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) moreRef.current.open = false
      if (!menuRef.current?.contains(e.target as Node)) setSelectionMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setDisplayOpen(false)
      if (menuRef.current) {
        setSelectionMenu(null)
        listScrollRef.current?.focus({ preventScroll: true })
      }
      if (moreRef.current) moreRef.current.open = false
    }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', fitMoreMenu)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', fitMoreMenu)
    }
  }, [fitMoreMenu])

  const handleExport = (fmt: 'txt' | 'srt' | 'json') => {
    const rawReal = entries.filter((e) => !isResumeDivider(e))
    if (rawReal.length === 0) {
      toast(t('subtitle.export_empty'), 'info')
      return
    }
    let content = ''
    // Export raw (unmerged) entries for accurate archives.
    const exportEntries = [...rawReal].sort((a, b) => (a.startMs ?? 0) - (b.startMs ?? 0))
    const filename = `medialive_subtitles_${new Date().toISOString().slice(0, 10)}.${fmt}`
    if (fmt === 'json') {
      content = JSON.stringify(exportEntries, null, 2)
    } else if (fmt === 'txt') {
      content = exportEntries.map((e) => `[${e.timestamp}] ${e.sourceText}\n${e.translatedText}\n---`).join('\n')
    } else {
      const fmtTime = (milliseconds: number) => {
        const h = Math.floor(milliseconds / 3600000)
        const m = Math.floor(milliseconds % 3600000 / 60000)
        const s = Math.floor(milliseconds % 60000 / 1000)
        const ms = milliseconds % 1000
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`
      }
      content = exportEntries.map((e, i) => {
        const start = e.startMs ?? i * 3000
        const end = e.endMs && e.endMs > start ? e.endMs : start + 3000
        return `${i + 1}\n${fmtTime(start)} --> ${fmtTime(end)}\n${e.translatedText}\n${e.sourceText}\n\n`
      }).join('')
    }
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    try {
      const a = document.createElement('a')
      a.href = url; a.download = filename; a.click()
    } catch (exc: any) {
      toast(
        exc?.message || t('subtitle.export_failed', 'Export failed'),
        'error',
      )
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  const copyableText = useCallback((e: SubtitleEntry) => {
    const parts: string[] = []
    const rowMode = e.inputKind === 'typed' ? 'bilingual' : mode
    if (rowMode === 'source') {
      if (e.sourceText) parts.push(e.sourceText)
    } else if (rowMode === 'target') {
      if (e.translatedText) parts.push(e.translatedText)
    } else {
      if (e.sourceText) parts.push(e.sourceText)
      if (e.translatedText) parts.push(e.translatedText)
    }
    return parts.join('\n').trim()
  }, [mode])

  const copyText = useCallback(async (text: string) => {
    if (!text) return false
    try {
      await navigator.clipboard.writeText(text)
      toast(t('subtitle.copied', '已复制'), 'success')
      return true
    } catch {
      toast(t('subtitle.copy_failed', '复制失败'), 'error')
      return false
    }
  }, [t, toast])

  const copyLine = useCallback((e: DisplayEntry) => {
    return copyText(copyableText(e))
  }, [copyText, copyableText])

  const copyBatch = async (rows: SubtitleEntry[], advance: boolean) => {
    if (bulkCopyBusy.current || !rows.length) return
    bulkCopyBusy.current = true
    try {
      const text = rows.map((row) => {
        const content = copyableText(row)
        if (!advance) return content
        if (mode !== 'source' && !row.translatedText) {
          const fallback = t('subtitle.translation_unavailable', '[Translation unavailable]')
          return toSimplifiedChinese([row.sourceText, fallback].filter(Boolean).join('\n'))
        }
        return toSimplifiedChinese(content)
      }).filter(Boolean).join('\n\n')
      if (await copyText(text) && advance) {
        onCopyProgress(streamType, copyProgress.scope, rows[rows.length - 1].sentenceId)
      }
    } finally {
      bulkCopyBusy.current = false
    }
  }

  const handleListCopy = useCallback((event: React.ClipboardEvent<HTMLDivElement>) => {
    const text = selectedSubtitleText(event.currentTarget)
    if (!text) return
    event.preventDefault()
    event.clipboardData.setData('text/plain', text)
  }, [])

  const openSelectionMenu = (list: HTMLDivElement, x: number, y: number) => {
    const text = selectedSubtitleText(list)
    if (!text) return false
    const rect = window.getSelection()?.getRangeAt(0).getBoundingClientRect()
    setSelectionMenu({
      text,
      x: Math.max(8, Math.min(x || rect?.left || 8, window.innerWidth - 248)),
      y: Math.max(8, Math.min(y || rect?.bottom || 8, window.innerHeight - 106)),
    })
    return true
  }

  const summarizeSelection = async (text: string) => {
    if (summarizing) return
    setSelectionMenu(null)
    setEditingSummary(false)
    setSummarizing(true)
    const pending = { text }
    setSummary(pending)
    try {
      const { summary: result } = await api.summarizeSubtitleSelection(text)
      setSummary((current) => current === pending ? { text, result } : current)
    } catch (error) {
      const detail = error instanceof Error ? error.message : t('history.summary_failed', 'Could not generate summary.')
      setSummary((current) => current === pending ? { text, error: detail } : current)
    } finally {
      setSummarizing(false)
    }
  }

  const renderRow = useCallback((e: DisplayEntry) => {
    if (isResumeDivider(e)) {
      return (
        <div key={e.key} className="subtitle-resume-divider" role="separator">
          <span>{t('subtitle.resumed_at', 'Resumed at {time}', { time: e.timestamp })}</span>
        </div>
      )
    }
    const rowMode = e.inputKind === 'typed' ? 'bilingual' : mode
    const color = spkColor(e.speakerId)
    const tag = spkTag(e.speakerId)
    // Keep stored subtitle_color untouched, but map bright hues to dark ink on light bubbles.
    const resolvedTargetColor = resolvePanelSubtitleColor(textColor, resolvedTheme)
    // Neutral target color for meeting look; speaker color only on the name tag.
    const tgtS: React.CSSProperties = {
      color: resolvedTargetColor,
      fontWeight: e.isFinal ? 500 : 400,
      fontStyle: e.isFinal ? 'normal' : 'italic',
      fontSize,
      lineHeight: 1.45,
    }
    const srcS: React.CSSProperties = {
      fontSize: Math.max(11, fontSize - 1),
      lineHeight: 1.4,
    }
    const renderText = (key: 'sourceText' | 'translatedText', highlight: (text: string) => React.ReactNode) => {
      const showStatus = (part: SubtitleEntry) =>
        (key === 'sourceText') === (rowMode === 'source' || (rowMode !== 'target' && !part.translatedText))
        && subtitleStatus(part)
      if (!e.parts.some(showStatus)) return highlight(e[key])
      const parts = e.parts.filter(part => part[key].trim() || (rowMode === 'target' && showStatus(part)))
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
            {state && <span className={`sr-status${state === 'played' ? ' sr-played' : ''}`}
              role={icon ? 'img' : undefined} data-subtitle-status={state}
              aria-label={icon ? label : undefined} title={icon ? label : undefined}>{icon || label}</span>}
            {state === 'translationFailed' && part.historyEntryId && part.sessionId && (
              <button type="button" className="sr-retry" data-subtitle-status="retry" disabled={retryingEntryId !== null}
                onClick={() => void retryTranslation(part)}>
                {retryingEntryId === part.historyEntryId
                  ? t('history.retrying_translation', 'Translating…')
                  : t('history.retry_translation', 'Retry translation')}
              </button>
            )}
          </React.Fragment>
        )
      })
    }
    const sourceNode = renderText('sourceText', highlightSource)
    const targetNode = renderText('translatedText', highlightTarget)
    let body: React.ReactNode
    if (rowMode === 'source')
      body = <span className="sr-source" data-subtitle-text style={srcS}>{sourceNode}</span>
    else if (rowMode === 'target')
      body = <span className="sr-target" data-subtitle-text style={tgtS}>{targetNode}</span>
    else if (rowMode === 'sidebyside')
      body = (
        <div className="sr-sbs">
          <div className="sr-sbs-left">
            <span className="sr-source" data-subtitle-text style={srcS}>{sourceNode}</span>
          </div>
          <div className="sr-sbs-divider" />
          <div className="sr-sbs-right">
            <span className="sr-target" data-subtitle-text style={tgtS}>{targetNode}</span>
          </div>
        </div>
      )
    else
      body = (
        <>
          {e.sourceText ? (
            <span className="sr-source" data-subtitle-text style={srcS}>{sourceNode}</span>
          ) : null}
          {e.translatedText ? (
            <span className="sr-target" data-subtitle-text style={tgtS}>{targetNode}</span>
          ) : null}
          {!e.sourceText && !e.translatedText ? (
            <span className="sr-target" style={{ ...tgtS, opacity: 0.4 }}>{'…'}</span>
          ) : null}
        </>
      )

    const isMe = streamType === 'send' && e.speakerId === 2
    const isOther = streamType === 'receive' && e.speakerId === 1 && speakerIds.length <= 1
    const rowClass = [
      'subtitle-row',
      `mode-${rowMode}`,
      e.isFinal ? '' : 'temp',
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
      <div key={e.sentenceId} className={rowClass}>
        <div className="sr-meta">
          <span className="sr-time">{e.timestamp}</span>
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
          {e.mergedCount > 1 && (
            <span className="sr-merged" title={t('subtitle.merged_hint', 'Merged short segments')}>
              ×{e.mergedCount}
            </span>
          )}
          {!e.isFinal && <span className="sr-live-dot" aria-hidden="true" />}
          <button
            type="button"
            className="sr-copy"
            title={t('subtitle.copy_line', 'Copy line')}
            onClick={(ev) => {
              ev.stopPropagation()
              copyLine(e)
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
  }, [textColor, resolvedTheme, fontSize, mode, highlightSource, highlightTarget, streamType, speakerIds.length, t, copyLine, retryingEntryId, retryTranslation])
  const renderedRows = useMemo(() => displayed.map(renderRow), [displayed, renderRow])

  return (
    <div className="subtitle-panel" role={splitView ? 'region' : undefined} aria-label={splitView ? title : undefined}>
      {splitView ? (
        <SubtitleSplitHeader
          title={title}
          displayedCount={displayedReal.length}
          streamControl={streamControl}
          search={search}
          showSearch={showSearch}
          onSearchChange={setSearch}
          onShowSearchChange={setShowSearch}
          frozen={frozen}
          onToggleFreeze={() => {
            const next = !frozen
            setFrozen(next)
            if (!next) {
              stickToBottomRef.current = true
              requestAnimationFrame(() => scrollToBottom(true))
            }
          }}
          copyAllDisabled={(isFiltered ? displayedReal : ready).length === 0}
          copyAllTitle={isFiltered
            ? t('subtitle.copy_all_hint', 'Copy all visible subtitles')
            : t('subtitle.copy_session_hint', 'Copy all finalized subtitles in this session')}
          onCopyAll={() => { void copyBatch(isFiltered ? displayedReal : ready, !isFiltered) }}
          newCount={newEntries.length}
          onCopyNew={() => { void copyBatch(newEntries, true) }}
          hasRealEntries={hasRealEntries}
          onClear={() => window.dispatchEvent(new CustomEvent('subtitle-clear', { detail: { direction: streamType } }))}
          moreRef={moreRef}
          morePopupRef={morePopupRef}
          onToggleMore={fitMoreMenu}
          mode={mode}
          onModeChange={(value) => {
            setMode(value)
            updateSubtitleSetting({ subtitle_mode: modeToSetting(value) })
          }}
          fontSize={fontSize}
          onAdjustFontSize={adjustFs}
          textColor={textColor}
          colorOptions={COLOR_OPTS}
          onTextColorChange={(color) => {
            setTextColor(color)
            updateSubtitleSetting({ subtitle_color: color })
          }}
          spkFilter={spkFilter}
          speakerIds={speakerIds}
          streamType={streamType}
          onSpkFilterChange={setSpkFilter}
          limit={limit}
          onLimitChange={setLimit}
          mergeLevel={mergeLevel}
          onMergeLevelChange={(value) => {
            setMergeLevel(value)
            try { localStorage.setItem(MERGE_LS_KEY, value) } catch { /* ignore */ }
          }}
          onExport={handleExport}
        />
      ) : (
      <div className="sp-header">
        <div
          className="sp-header-top"
          role="toolbar"
          aria-label={t('subtitle.toolbar', 'Subtitle tools')}
        >
          <span className="sp-header-title">{title}</span>
          {displayedReal.length > 0 && (
            <span
              className="sp-header-count"
              title={
                limited.length !== displayed.length
                  ? t('subtitle.line_count_merged', 'Utterances (short lines merged)')
                  : t('subtitle.line_count', 'Lines')
              }
            >
              {displayedReal.length}
            </span>
          )}

          <div className="sp-toolbar sp-toolbar--inline">
            {showSearch ? (
              <input
                className="stb-search"
                aria-label={t('subtitle.search')}
                placeholder={t('subtitle.search') + '...'}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onBlur={() => { if (!search) setShowSearch(false) }}
                autoFocus
              />
            ) : (
              <button
                type="button"
                className="stb-btn"
                onClick={() => setShowSearch(true)}
                style={{ display: 'flex', alignItems: 'center', gap: 4 }}
              >
                <SearchIcon size={12} /> {t('subtitle.search')}
              </button>
            )}

            <select
              className="stb-select"
              value={mode}
              aria-label={t('settings.subtitle.mode', 'Display mode')}
              onChange={(e) => {
                const value = e.target.value
                setMode(value)
                updateSubtitleSetting({ subtitle_mode: modeToSetting(value) })
              }}
            >
              <option value="bilingual">{t('subtitle.mode_bilingual')}</option>
              <option value="sidebyside">{t('subtitle.mode_sidebyside')}</option>
              <option value="source">{t('subtitle.mode_source')}</option>
              <option value="target">{t('subtitle.mode_target')}</option>
            </select>

            <button
              type="button"
              className={`stb-btn ${frozen ? 'active' : ''}`}
              aria-pressed={frozen}
              onClick={() => {
                const next = !frozen
                setFrozen(next)
                if (!next) {
                  stickToBottomRef.current = true
                  requestAnimationFrame(() => scrollToBottom(true))
                }
              }}
              style={{ display: 'flex', alignItems: 'center', gap: 4 }}
            >
              {frozen ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
              {frozen ? t('subtitle.frozen') : t('subtitle.freeze')}
            </button>

            {window.electronAPI?.toggleSubtitleWindow && (
              <button
                type="button"
                className="stb-btn"
                title={t('subtitle.floating_hint', 'Pop subtitles out into a separate, always-on-top window')}
                onClick={() => { window.electronAPI?.toggleSubtitleWindow?.() }}
              >
                {t('subtitle.floating', 'Floating window')}
              </button>
            )}

            <span className="stb-sep stb-sep--soft" aria-hidden="true" />

              <div className="stb-display-menu" ref={displayRef}>
                <button
                  type="button"
                  className={`stb-btn ${displayOpen ? 'active' : ''}`}
                  onClick={() => setDisplayOpen((v) => !v)}
                  aria-expanded={displayOpen}
                >
                  {t('subtitle.display_menu', 'Display')}
                </button>
                {displayOpen && (
                  <div className="stb-display-pop" role="group" aria-label={t('subtitle.display_menu', 'Display')}>
                    <div className="stb-display-field" role="group" aria-label={t('subtitle.font_size')}>
                      {t('subtitle.font_size')}
                      <span className="stb-group">
                        <button type="button" className="stb-btn" disabled={fontSize <= 10} aria-label={`${t('subtitle.font_size')} −`} onClick={() => adjustFs(-1)}>A−</button>
                        <button type="button" className="stb-btn" disabled={fontSize >= 24} aria-label={`${t('subtitle.font_size')} +`} onClick={() => adjustFs(1)}>A+</button>
                        <span className="stb-label">{fontSize}</span>
                      </span>
                    </div>
                    <label>
                      {t('subtitle.text_color')}
                      <select
                        className="stb-select stb-select--color"
                        value={textColor}
                        onChange={(e) => {
                          setTextColor(e.target.value)
                          updateSubtitleSetting({ subtitle_color: e.target.value })
                        }}
                      >
                        {COLOR_OPTS.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                    </label>
                  </div>
                )}
              </div>
            <details className="stb-more-menu" ref={moreRef} onToggle={fitMoreMenu}>
              <summary className="stb-btn" onClick={() => setDisplayOpen(false)}>{t('subtitle.more', 'More')}</summary>
              <div className="stb-display-pop" ref={morePopupRef} role="group" aria-label={t('subtitle.more', 'More')}>
                <label>{t('subtitle.all_speakers')}
            <select className="stb-select" aria-label={t('subtitle.all_speakers')} value={spkFilter} onChange={(e) => setSpkFilter(Number(e.target.value))}>
              <option value={FILTER_ALL}>{t('subtitle.all_speakers')}</option>
              {speakerIds.map((id) => (
                <option key={id} value={id}>
                  {streamType === 'send' && id === 2
                    ? t('subtitle.speaker_me', 'Me')
                    : streamType === 'receive' && id === 1 && speakerIds.length <= 1
                      ? t('subtitle.speaker_other', 'Other')
                      : `${t('subtitle.speaker')} ${id}`}
                </option>
              ))}
            </select>
                </label>
                <label>{t('subtitle.range', 'Visible lines')}
            <select className="stb-select" aria-label={t('subtitle.range', 'Visible lines')} value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              <option value={0}>{t('subtitle.no_limit')}</option>
              <option value={50}>50 {t('subtitle.limit_lines')}</option>
              <option value={20}>20 {t('subtitle.limit_lines')}</option>
            </select>
                </label>
                <label>{t('subtitle.merge_label', 'Merge short lines')}
            <select
              className="stb-select"
              value={mergeLevel}
              aria-label={t('subtitle.merge_label', 'Merge short lines')}
              title={t('subtitle.merge_hint', '合并同说话人短句碎片')}
              onChange={(e) => {
                const value = e.target.value as MergeLevel
                setMergeLevel(value)
                try { localStorage.setItem(MERGE_LS_KEY, value) } catch { /* ignore */ }
              }}
            >
              <option value="off">{t('subtitle.merge_off', '不合并')}</option>
              <option value="conservative">{t('subtitle.merge_conservative', '轻度合并')}</option>
              <option value="normal">{t('subtitle.merge_normal', '标准合并')}</option>
            </select>
                </label>
                <label>{t('subtitle.export')}
                  <select className="stb-select" aria-label={t('subtitle.export')} defaultValue="" onChange={e => {
                    if (e.target.value) {
                      handleExport(e.target.value as 'txt' | 'srt' | 'json')
                      e.target.value = ''
                      if (moreRef.current) moreRef.current.open = false
                    }
                  }}>
                    <option value="" disabled>{t('subtitle.export')}</option>
                    <option value="txt">TXT</option><option value="srt">SRT</option><option value="json">JSON</option>
                  </select>
                </label>
              </div>
            </details>
          </div>

          <button
            type="button"
            className="sp-header-copy"
            disabled={(isFiltered ? displayedReal : ready).length === 0}
            title={isFiltered
              ? t('subtitle.copy_all_hint', 'Copy all visible subtitles')
              : t('subtitle.copy_session_hint', 'Copy all finalized subtitles in this session')}
            onClick={() => { void copyBatch(isFiltered ? displayedReal : ready, !isFiltered) }}
          >
            {t('subtitle.copy_all', '复制全部')}
          </button>

          <button
            type="button"
            className="sp-header-copy"
            disabled={!newEntries.length}
            title={t('subtitle.copy_new_hint', 'Copy finalized subtitles added since your last batch copy, including filtered-out lines')}
            onClick={() => { void copyBatch(newEntries, true) }}
          >
            {t('subtitle.copy_new', 'Copy new ({count})', { count: newEntries.length })}
          </button>

          <button
            type="button"
            className="sp-header-clear"
            disabled={!hasRealEntries}
            onClick={() => window.dispatchEvent(new CustomEvent('subtitle-clear', { detail: { direction: streamType } }))}
          >
            {t('subtitle.clear')}
          </button>
        </div>
        {streamControl && <div className="sp-stream-row">{streamControl}</div>}
      </div>
      )}

      <div className={`sp-content${summary ? ' sp-content--with-summary' : ''}`}>
        {!hasRealEntries ? (
          <EmptyState
            className="empty-state"
            compact
            icon={<MicEmptyIcon size={28} />}
            title={emptyTitle}
            hint={emptyHint}
            action={
              !isRunning ? (
                <button
                  type="button"
                  className="es-link"
                  onClick={() => void navigate('/settings')}
                >
                  {t('subtitle.empty_cta_settings', 'Check devices / API settings')}
                </button>
              ) : undefined
            }
          />
        ) : displayed.length === 0 ? (
          <EmptyState
            compact
            className="empty-state"
            title={t('glossary.empty_search')}
            hint={t('subtitle.empty_filter_hint', 'Clear search or speaker filter to see lines again.')}
          />
        ) : (
          <div
            className="sp-list-native"
            ref={listScrollRef}
            tabIndex={0}
            aria-label={title}
            onScroll={onListScroll}
            onCopy={handleListCopy}
            onContextMenu={(event) => {
              if (openSelectionMenu(event.currentTarget, event.clientX, event.clientY)) event.preventDefault()
            }}
            onKeyDown={(event) => {
              if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10'))
                  && openSelectionMenu(event.currentTarget, 0, 0)) event.preventDefault()
            }}
          >
            {renderedRows}
          </div>
        )}
        {summary && (
          <aside className="sp-selection-summary" aria-label={t('subtitle.summarize_selection', 'Summarize selection')}>
            <header>
              <strong>{t('subtitle.summarize_selection', 'Summarize selection')}</strong>
              <button
                type="button"
                className="stb-btn"
                aria-label={t('common.close', 'Close')}
                onClick={() => {
                  setSummary(null)
                  setEditingSummary(false)
                }}
              >
                ×
              </button>
            </header>
            <div className="sp-selection-summary-body" aria-live="polite">
              {summary.error
                ? <p role="alert">{summary.error}</p>
                : summary.result !== undefined
                  ? editingSummary
                    ? (
                      <textarea
                        className="sp-selection-summary-editor"
                        aria-label={t('subtitle.edit_summary', 'Edit')}
                        value={summary.result}
                        onChange={(event) => {
                          const nextValue = event.target.value
                          setSummary((current) => (current ? { ...current, result: nextValue } : current))
                        }}
                      />
                    )
                    : <SubtitleSummaryMarkdown text={summary.result} />
                  : <p>{t('history.generating', 'Generating…')}</p>}
            </div>
            {summary.result !== undefined && (
              <div className="sp-selection-summary-actions">
                <button
                  type="button"
                  className="stb-btn"
                  disabled={!summary.result.trim()}
                  onClick={() => { void copyText(summary.result ?? '') }}
                >
                  {t('subtitle.copy_summary', 'Copy summary')}
                </button>
                <button
                  type="button"
                  className="stb-btn"
                  onClick={() => setEditingSummary((editing) => !editing)}
                >
                  {editingSummary
                    ? t('subtitle.done_editing', 'Done')
                    : t('subtitle.edit_summary', 'Edit')}
                </button>
              </div>
            )}
            {summary.error && (
              <button type="button" className="stb-btn" onClick={() => { void summarizeSelection(summary.text) }}>
                {t('common.retry', 'Retry')}
              </button>
            )}
          </aside>
        )}
      </div>
      {selectionMenu && createPortal(
        <div className="sp-selection-actions" ref={menuRef} style={{ left: selectionMenu.x, top: selectionMenu.y }}>
          <button autoFocus type="button" className="stb-btn" onClick={() => {
            setSelectionMenu(null)
            void copyText(selectionMenu.text)
            listScrollRef.current?.focus({ preventScroll: true })
          }}>{t('subtitle.copy_selection', 'Copy selection')}</button>
          <button type="button" className="stb-btn" disabled={summarizing} onClick={() => {
            void summarizeSelection(selectionMenu.text)
            listScrollRef.current?.focus({ preventScroll: true })
          }}>{t('subtitle.summarize_selection', 'Summarize selection')}</button>
        </div>,
        document.body,
      )}
    </div>
  )
})
