/**
 * TranscribePro Desktop - History page
 *
 * Collapsible session group list with post-session artifacts
 * (Brief / actions / notes / recordings) as tabs under each session.
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { HistoryEntry, InsightRecommendation, InsightType, MeetingBrief, MeetingBriefItem, RecordingInfo } from '../types'
import {
  SearchIcon, ChatIcon, EditIcon, SearchEmptyIcon, HistoryEmptyIcon, CloseIcon,
  ChevronDownIcon, ChevronRightIcon, PlayIcon, PauseIcon, LoaderIcon, RefreshIcon,
} from '../components/Icons'
import { EmptyState } from '../components/EmptyState'
import { useTranslation } from '../i18n'
import { getScene, type SceneId } from '../shared/scenes'
import { RecordingPlayer } from '../shared/recordingAudio'
import { isValidLocateMs } from '../shared/subtitleMerge'
import { useFeedback } from '../components/AppFeedback'
import { exportLoadedHistory } from '../shared/historyExport'

const PAGE_SIZE = 5
const HISTORY_BATCH_SIZE = 500

/** Session detail panes — post-session artifacts stay under History, not a new nav item */
export type SessionDetailTab = 'transcript' | 'brief' | 'actions' | 'recordings'

type ArtifactFilter = 'all' | 'brief' | 'actions' | 'notes' | 'recording'
/** Top-level History sub-view (not a sidebar item) */
type HistoryMainView = 'sessions' | 'actions'

interface AggregatedAction {
  key: string
  sessionId: string
  sessionName: string
  actionIndex: number
  item: MeetingBriefItem
  reviewed: boolean
  whenLabel: string
}

const BRIEFS_LS_KEY = 'transcribepro.sessionBriefs.v1'
const SUMMARIES_LS_KEY = 'transcribepro.sessionSummaries.v1'
const REVIEWED_LS_KEY = 'transcribepro.sessionReviewedActions.v1'
const COLLAPSED_GROUPS_KEY = 'transcribepro.historyCollapsedGroups.v1'

function loadCollapsedGroups(): Set<string> | null {
  try {
    const raw = sessionStorage.getItem(COLLAPSED_GROUPS_KEY)
    if (!raw) return null
    const ids = JSON.parse(raw)
    return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [])
  } catch {
    return null
  }
}

function saveCollapsedGroups(groups: Set<string>) {
  try {
    sessionStorage.setItem(COLLAPSED_GROUPS_KEY, JSON.stringify(Array.from(groups)))
  } catch { /* ignore storage errors */ }
}

function loadJsonMap<T>(key: string): Map<string, T> {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return new Map()
    const obj = JSON.parse(raw) as Record<string, T>
    return new Map(Object.entries(obj || {}))
  } catch {
    return new Map()
  }
}

function saveJsonMap<T>(key: string, map: Map<string, T>) {
  try {
    const obj: Record<string, T> = {}
    map.forEach((v, k) => { obj[k] = v })
    localStorage.setItem(key, JSON.stringify(obj))
  } catch { /* ignore quota */ }
}

function loadReviewedMap(): Map<string, Set<number>> {
  const base = loadJsonMap<number[]>(REVIEWED_LS_KEY)
  const out = new Map<string, Set<number>>()
  base.forEach((arr, k) => out.set(k, new Set(Array.isArray(arr) ? arr : [])))
  return out
}

function saveReviewedMap(map: Map<string, Set<number>>) {
  const serial = new Map<string, number[]>()
  map.forEach((set, k) => serial.set(k, Array.from(set)))
  saveJsonMap(REVIEWED_LS_KEY, serial)
}

function parseTab(raw: string | null): SessionDetailTab | null {
  if (raw === 'transcript' || raw === 'brief' || raw === 'actions' || raw === 'recordings') return raw
  if (raw === 'notes') return 'brief'
  return null
}

function parseMainView(raw: string | null): HistoryMainView | null {
  if (raw === 'actions' || raw === 'all_actions' || raw === 'todos') return 'actions'
  if (raw === 'sessions' || raw === 'history') return 'sessions'
  return null
}

const INSIGHT_TYPE_KEYS: { value: InsightType; key: string; fallback: string }[] = [
  { value: 'meeting', key: 'history.insight_meeting', fallback: 'Meeting' },
  { value: 'tutorial', key: 'history.insight_tutorial', fallback: 'Tutorial / How-to' },
  { value: 'news', key: 'history.insight_news', fallback: 'News / Interview' },
  { value: 'customer', key: 'history.insight_customer', fallback: 'Customer conversation' },
  { value: 'interview', key: 'history.insight_interview', fallback: 'Podcast / Interview' },
  { value: 'lecture', key: 'history.insight_lecture', fallback: 'Lecture / Talk' },
  { value: 'media', key: 'history.insight_media', fallback: 'Media language learning' },
  { value: 'general', key: 'history.insight_general', fallback: 'General / Custom' },
]

export const HistoryPage: React.FC = () => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { confirm, toast } = useFeedback()
  const [searchParams] = useSearchParams()
  const focusSession = searchParams.get('session') || ''
  const focusTab = parseTab(searchParams.get('tab'))
  const viewFromUrl = parseMainView(searchParams.get('view'))
  const [entries, setEntries] = useState<HistoryEntry[]>([])
  const [retryingEntry, setRetryingEntry] = useState<number | null>(null)
  const retryingEntryRef = useRef<number | null>(null)
  const retryTranslation = useCallback(async (entry: HistoryEntry) => {
    if (retryingEntryRef.current !== null || !entry.id) return
    retryingEntryRef.current = entry.id
    setRetryingEntry(entry.id)
    try {
      const result = await api.retryHistoryTranslation(entry.session_id, entry.id)
      setEntries(previous => previous.map(item => item.id === result.id ? { ...item, translated_text: result.text } : item))
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'error')
    } finally {
      retryingEntryRef.current = null
      setRetryingEntry(null)
    }
  }, [toast])

  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState(false)
  const historyOffsetRef = useRef(0)
  const loadGenerationRef = useRef(0)
  const loadingMoreRef = useRef(false)
  const [search, setSearch] = useState('')
  const [mainView, setMainView] = useState<HistoryMainView>(() => viewFromUrl || 'sessions')
  const [actionStatusFilter, setActionStatusFilter] = useState<'all' | 'open' | 'done'>('open')
  const [artifactFilter, setArtifactFilter] = useState<ArtifactFilter>('all')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const renameValueRef = useRef('')
  renameValueRef.current = renameValue
  const [expandedEntries, setExpandedEntries] = useState<Set<string>>(new Set())
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set())
  const collapseStateInitializedRef = useRef(false)
  const focusedSessionRef = useRef<HTMLDivElement | null>(null)
  const [summarizing, setSummarizing] = useState<string | null>(null)
  const summarizingRef = useRef<string | null>(null)
  const [summaries, setSummaries] = useState<Map<string, string>>(() => loadJsonMap<string>(SUMMARIES_LS_KEY))
  const [summaryModes, setSummaryModes] = useState<Map<string, string>>(new Map())
  const [briefing, setBriefing] = useState<string | null>(null)
  const briefingRef = useRef<string | null>(null)
  const [briefs, setBriefs] = useState<Map<string, MeetingBrief>>(() => loadJsonMap<MeetingBrief>(BRIEFS_LS_KEY))
  const briefsRef = useRef(briefs)
  briefsRef.current = briefs
  const [reviewedActions, setReviewedActions] = useState<Map<string, Set<number>>>(() => loadReviewedMap())
  const reviewedActionsRef = useRef(reviewedActions)
  reviewedActionsRef.current = reviewedActions
  const [activeScene, setActiveScene] = useState<SceneId>('meeting')
  /** session_id → recording count (for list chips / filter) */
  const [recordingCounts, setRecordingCounts] = useState<Map<string, number>>(new Map())
  /** force a session into a detail tab (chips / deep-link) */
  const [forcedTabs, setForcedTabs] = useState<Map<string, SessionDetailTab>>(new Map())

  const sceneProfile = useMemo(() => getScene(activeScene), [activeScene])

  useEffect(() => { saveJsonMap(BRIEFS_LS_KEY, briefs) }, [briefs])
  useEffect(() => { saveJsonMap(SUMMARIES_LS_KEY, summaries) }, [summaries])
  useEffect(() => { saveReviewedMap(reviewedActions) }, [reviewedActions])

  const SUMMARY_MODES = useMemo(() => [
    { value: 'meeting', label: t('history.summary_mode_meeting', '📋 Meeting Summary') },
    { value: 'lecture', label: t('history.summary_mode_lecture', '📖 Lecture Notes') },
    { value: 'video', label: t('history.summary_mode_video', '🎬 Video Summary') },
    { value: 'story', label: t('history.summary_mode_story', '🎙️ Story/Interview') },
    { value: 'brief', label: t('history.summary_mode_brief', '✂️ Brief') },
  ], [t])

  const focusSessionRef = useRef(focusSession)
  focusSessionRef.current = focusSession

  const load = useCallback(async () => {
    const generation = ++loadGenerationRef.current
    setLoading(true)
    setLoadError(false)
    setHasMore(false)
    setLoadingMore(false)
    loadingMoreRef.current = false
    try {
      const [data, settings, recs, artifacts] = await Promise.all([
        api.getHistory(HISTORY_BATCH_SIZE),
        api.getSettings().catch(() => null),
        api.getRecordings(300).catch(() => [] as RecordingInfo[]),
        api.getHistoryArtifacts().catch(() => ({ sessions: {} })),
      ])
      if (generation !== loadGenerationRef.current) return
      // Initialize collapsed groups synchronously with entries so the very first
      // render of SessionGroup knows which groups are collapsed (no N+1 burst).
      if (!collapseStateInitializedRef.current && data.length > 0) {
        collapseStateInitializedRef.current = true
        const sessionIds = new Set(data.map((entry) => entry.session_id || 'default'))
        const stored = loadCollapsedGroups()
        const nextCollapsed = stored
          ? new Set(Array.from(stored).filter((id) => sessionIds.has(id)))
          : new Set(sessionIds)
        sessionIds.forEach((id) => {
          if (!stored || !stored.has(id)) nextCollapsed.add(id)
        })
        if (focusSessionRef.current) nextCollapsed.delete(focusSessionRef.current)
        setCollapsedGroups(nextCollapsed)
      }
      setEntries(data)
      historyOffsetRef.current = data.length
      setHasMore(data.length === HISTORY_BATCH_SIZE)
      if (settings) {
        const scene = getScene(settings.active_scene)
        setActiveScene(scene.id)
      }
      const counts = new Map<string, number>()
      for (const r of recs || []) {
        const sid = (r.session_id || '').trim()
        if (!sid) continue
        counts.set(sid, (counts.get(sid) || 0) + 1)
      }
      setRecordingCounts(counts)

      // Merge server artifacts over local cache
      const nextBriefs = new Map(loadJsonMap<MeetingBrief>(BRIEFS_LS_KEY))
      const nextSummaries = new Map(loadJsonMap<string>(SUMMARIES_LS_KEY))
      const nextReviewed = loadReviewedMap()
      const sessions = (artifacts?.sessions || {}) as Record<string, {
        brief?: MeetingBrief
        summary?: string
        reviewed_actions?: number[]
      }>
      Object.entries(sessions).forEach(([sid, row]) => {
        if (row?.brief) nextBriefs.set(sid, row.brief)
        if (row?.summary) nextSummaries.set(sid, String(row.summary))
        if (Array.isArray(row?.reviewed_actions)) {
          nextReviewed.set(sid, new Set(row.reviewed_actions.map((n: number) => Number(n))))
        }
      })
      setBriefs(nextBriefs)
      setSummaries(nextSummaries)
      setReviewedActions(nextReviewed)
    } catch (err) {
      if (generation !== loadGenerationRef.current) return
      console.error('History:', err)
      setLoadError(true)
    } finally {
      if (generation === loadGenerationRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
    return () => { loadGenerationRef.current += 1 }
  }, [load])

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current) return
    const generation = loadGenerationRef.current
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const page = await api.getHistory(HISTORY_BATCH_SIZE, historyOffsetRef.current)
      if (generation !== loadGenerationRef.current) return
      historyOffsetRef.current += page.length
      setHasMore(page.length === HISTORY_BATCH_SIZE)
      setEntries(prev => {
        const ids = new Set(prev.map(e => e.id).filter(id => id != null && id > 0))
        return [...prev, ...page.filter(e => !e.id || !ids.has(e.id))]
      })
      const sessions = new Set(entries.map(e => e.session_id || 'default'))
      const newSessions = page.map(e => e.session_id || 'default').filter(id => !sessions.has(id))
      setCollapsedGroups(prev => new Set([...prev, ...newSessions]))
    } catch {
      if (generation === loadGenerationRef.current) toast(t('history.load_failed', 'Could not load history. Please retry.'), 'error')
    } finally {
      if (generation === loadGenerationRef.current) {
        loadingMoreRef.current = false
        setLoadingMore(false)
      }
    }
  }, [hasMore, entries, t, toast])

  // A library deep-link can point to a session older than the first page.
  useEffect(() => {
    if (focusSession && !loading && hasMore && !loadError && !entries.some(e => e.session_id === focusSession)) void loadMore()
  }, [focusSession, loading, hasMore, loadError, entries, loadMore])

  useEffect(() => {
    const onReload = () => { void load() }
    window.addEventListener('history-reload', onReload)
    return () => window.removeEventListener('history-reload', onReload)
  }, [load])

  // Deep-link: /history?view=actions | /history?session=...&tab=brief|actions|...
  useEffect(() => {
    if (viewFromUrl) setMainView(viewFromUrl)
  }, [viewFromUrl])

  useEffect(() => {
    if (!focusSession || loading) return
    // Jumping to a specific session always shows the sessions list
    setMainView('sessions')
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      next.delete(focusSession)
      return next
    })
    setExpandedEntries((prev) => new Set(prev).add(focusSession))
    if (focusTab) {
      setForcedTabs((prev) => {
        const next = new Map(prev)
        next.set(focusSession, focusTab)
        return next
      })
    }
    const timer = window.setTimeout(() => {
      focusedSessionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 80)
    return () => window.clearTimeout(timer)
  }, [focusSession, focusTab, loading, entries])

  const filtered = useMemo(() => {
    if (!search) return entries
    const kw = search.toLowerCase()
    return entries.filter(
      (e) =>
        e.source_text?.toLowerCase().includes(kw) ||
        e.translated_text?.toLowerCase().includes(kw) ||
        e.session_name?.toLowerCase().includes(kw) ||
        e.session_id?.toLowerCase().includes(kw),
    )
  }, [entries, search])

  const groups = useMemo(() => {
    const m = new Map<string, HistoryEntry[]>()
    for (const e of filtered) {
      const key = e.session_id || 'default'
      if (!m.has(key)) m.set(key, [])
      m.get(key)!.push(e)
    }
    return m
  }, [filtered])

  // A route change remounts this page. Restore the user's choices when
  // available; otherwise start with all session groups closed so returning
  // to History never opens a wall of transcript text unexpectedly.
  useEffect(() => {
    if (loading || collapseStateInitializedRef.current || groups.size === 0) return
    collapseStateInitializedRef.current = true
    const stored = loadCollapsedGroups()
    const next = stored
      ? new Set(Array.from(stored).filter((id) => groups.has(id)))
      : new Set(groups.keys())
    // New sessions default to collapsed while preserving stored choices.
    groups.forEach((_entries, id) => {
      if (!stored || !stored.has(id)) next.add(id)
    })
    if (focusSession) next.delete(focusSession)
    setCollapsedGroups(next)
  }, [loading, groups, focusSession])

  useEffect(() => {
    if (collapseStateInitializedRef.current) saveCollapsedGroups(collapsedGroups)
  }, [collapsedGroups])

  const visibleGroups = useMemo(() => {
    if (artifactFilter === 'all') return groups
    const next = new Map<string, HistoryEntry[]>()
    groups.forEach((ents, sid) => {
      const brief = briefs.get(sid)
      const hasBrief = Boolean(brief?.summary || brief?.decisions?.length || brief?.action_items?.length)
      const hasActions = (brief?.action_items?.length || 0) > 0
      const hasNotes = summaries.has(sid)
      const hasRec = (recordingCounts.get(sid) || 0) > 0
      if (artifactFilter === 'brief' && !hasBrief) return
      if (artifactFilter === 'actions' && !hasActions) return
      if (artifactFilter === 'notes' && !hasNotes) return
      if (artifactFilter === 'recording' && !hasRec) return
      next.set(sid, ents)
    })
    return next
  }, [groups, artifactFilter, briefs, summaries, recordingCounts])

  const openSessionTab = useCallback((sessionId: string, tab: SessionDetailTab) => {
    setMainView('sessions')
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      next.delete(sessionId)
      return next
    })
    setForcedTabs((prev) => {
      const next = new Map(prev)
      next.set(sessionId, tab)
      return next
    })
    window.setTimeout(() => {
      const safe = sessionId.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      const el = document.querySelector(`[data-session-id="${safe}"]`)
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }, 60)
  }, [])

  /** session_id → display name / first timestamp (from full history, not search filter) */
  const sessionMeta = useMemo(() => {
    const map = new Map<string, { name: string; when: string }>()
    for (const e of entries) {
      const sid = e.session_id || 'default'
      if (!map.has(sid)) {
        map.set(sid, {
          name: (e.session_name || '').trim() || sid,
          when: e.timestamp || '',
        })
      }
    }
    return map
  }, [entries])

  const allActions = useMemo(() => {
    const rows: AggregatedAction[] = []
    briefs.forEach((brief, sessionId) => {
      const items = brief.action_items || []
      const meta = sessionMeta.get(sessionId)
      const reviewed = reviewedActions.get(sessionId) ?? new Set<number>()
      items.forEach((item, actionIndex) => {
        rows.push({
          key: `${sessionId}:${actionIndex}`,
          sessionId,
          sessionName: meta?.name || sessionId,
          actionIndex,
          item,
          reviewed: reviewed.has(actionIndex),
          whenLabel: meta?.when ? meta.when.slice(0, 16).replace('T', ' ') : '',
        })
      })
    })
    // Open items first, then by session recency (whenLabel desc)
    rows.sort((a, b) => {
      if (a.reviewed !== b.reviewed) return a.reviewed ? 1 : -1
      return (b.whenLabel || '').localeCompare(a.whenLabel || '')
    })
    return rows
  }, [briefs, reviewedActions, sessionMeta])

  const filteredAllActions = useMemo(() => {
    let rows = allActions
    if (actionStatusFilter === 'open') rows = rows.filter((r) => !r.reviewed)
    if (actionStatusFilter === 'done') rows = rows.filter((r) => r.reviewed)
    if (search.trim()) {
      const kw = search.toLowerCase()
      rows = rows.filter(
        (r) =>
          r.item.text?.toLowerCase().includes(kw) ||
          r.sessionName.toLowerCase().includes(kw) ||
          r.item.owner?.toLowerCase().includes(kw) ||
          r.item.evidence?.toLowerCase().includes(kw),
      )
    }
    return rows
  }, [allActions, actionStatusFilter, search])

  const openActionCount = useMemo(() => allActions.filter((r) => !r.reviewed).length, [allActions])
  const doneActionCount = useMemo(() => allActions.filter((r) => r.reviewed).length, [allActions])

  const toggleExpand = useCallback((sessionId: string) => {
    setExpandedEntries((prev) => {
      const next = new Set(prev)
      if (next.has(sessionId)) next.delete(sessionId)
      else next.add(sessionId)
      return next
    })
  }, [])

  const toggleCollapse = useCallback((sessionId: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(sessionId)) next.delete(sessionId)
      else next.add(sessionId)
      return next
    })
  }, [])

  const handleSummarize = useCallback(async (sessionId: string, mode: string = 'meeting') => {
    if (summarizingRef.current === sessionId) return
    summarizingRef.current = sessionId
    setSummarizing(sessionId)
    setSummaryModes((prev) => { if (prev.get(sessionId) === mode) return prev; const m = new Map(prev); m.set(sessionId, mode); return m })
    try {
      const res = await api.summarizeSession(sessionId, mode)
      if (res.status === 'ok' && res.summary) {
        setSummaries((prev) => { if (prev.get(sessionId) === res.summary) return prev; const m = new Map(prev); m.set(sessionId, res.summary); return m })
        toast(t('history.summary_ready', 'AI 总结已生成'), 'success')
      } else {
        const msg = res.message || t('history.summary_empty', '总结为空')
        setSummaries((prev) => { const m = new Map(prev); m.set(sessionId, `⚠️ ${msg}`); return m })
        toast(msg, 'error')
      }
    } catch (err: any) {
      const msg = err?.message || t('history.summary_failed', 'AI 总结失败')
      setSummaries((prev) => { const m = new Map(prev); m.set(sessionId, `⚠️ ${msg}`); return m })
      toast(msg, 'error')
    } finally {
      summarizingRef.current = null
      setSummarizing(null)
    }
  }, [t, toast])

  const handleMeetingBrief = useCallback(async (sessionId: string) => {
    if (briefingRef.current === sessionId) return
    briefingRef.current = sessionId
    setBriefing(sessionId)
    try {
      const res = await api.getMeetingBrief(sessionId)
      if (res.status === 'ok' && res.brief) {
        setBriefs((prev) => new Map(prev).set(sessionId, res.brief))
        toast(t('history.brief_ready', '会议纪要已生成'), 'success')
      } else {
        toast(t('history.brief_empty_result', '未能生成纪要，请检查 API / 模型配置'), 'error')
      }
    } catch (err: any) {
      console.error('Meeting brief:', err)
      toast(err?.message || t('history.brief_failed', '生成会议纪要失败'), 'error')
    } finally {
      briefingRef.current = null
      setBriefing(null)
    }
  }, [t, toast])

  const toggleActionReview = useCallback((sessionId: string, actionIndex: number) => {
    setReviewedActions((current) => {
      const next = new Map(current)
      const reviewed = new Set(next.get(sessionId) ?? [])

      if (reviewed.has(actionIndex)) {
        reviewed.delete(actionIndex)
      } else {
        reviewed.add(actionIndex)
      }

      next.set(sessionId, reviewed)
      // Persist to daemon (best-effort, but report failure so the user
      // knows their checkbox change might not survive a reload).
      void api.saveReviewedActions(sessionId, Array.from(reviewed))
        .catch((exc: any) => {
          toast(
            exc?.message || t('history.reviewed_save_failed', 'Could not save reviewed actions'),
            'error',
          )
        })
      return next
    })
  }, [t, toast])

  const exportMeetingBrief = useCallback((sessionId: string) => {
    const brief = briefsRef.current.get(sessionId)
    if (!brief) return

    const reviewed = reviewedActionsRef.current.get(sessionId) ?? new Set<number>()
    const itemText = (item: MeetingBriefItem) => {
      const details = [
        item.owner ? `Owner: ${item.owner}` : '',
        item.due_date ? `Due: ${item.due_date}` : '',
        item.evidence ? `Evidence: ${item.evidence}` : '',
      ].filter(Boolean)
      return `${item.text}${details.length ? ` (${details.join(' | ')})` : ''}`
    }
    const list = (items: MeetingBriefItem[], checkbox = false) => items.length
      ? items.map((item, index) => `- ${checkbox ? `[${reviewed.has(index) ? 'x' : ' '}] ` : ''}${itemText(item)}`).join('\n')
      : '- None'
    const markdown = [
      '# Meeting Brief',
      '',
      brief.summary,
      '',
      '## Decisions',
      list(brief.decisions),
      '',
      '## Action Items',
      list(brief.action_items, true),
      '',
      '## Risks',
      list(brief.risks),
      '',
      '## Open Questions',
      list(brief.open_questions),
      '',
    ].join('\n')
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const link = document.createElement('a')
    link.href = url
    link.download = `transcribepro-meeting-brief-${new Date().toISOString().slice(0, 10)}.md`
    link.click()
    URL.revokeObjectURL(url)
  }, [])

  const handleRename = useCallback(async (sessionId: string) => {
    const trimmed = renameValueRef.current.trim()
    if (trimmed) {
      try {
        await api.renameSession(sessionId, trimmed)
        toast(t('history.rename_ok', '会话已重命名'), 'success')
      } catch (err: any) {
        toast(err?.message || t('history.rename_failed', '重命名失败'), 'error')
      }
      setRenaming(null)
      void load()
    }
  }, [load, t, toast])

  const handleExport = async (fmt: 'txt' | 'srt' | 'json' | 'docx') => {
    try {
      const blob = await api.exportHistory(fmt)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `transcribepro_history_${new Date().toISOString().slice(0, 10)}.${fmt}`
      a.click()
      URL.revokeObjectURL(url)
      toast(t('history.export_ok', '导出成功 ({fmt})', { fmt: fmt.toUpperCase() }), 'success')
    } catch (e: any) {
      console.error('Export failed:', e)
      // DOCX requires the server (python-docx); no browser fallback.
      if (fmt === 'docx') {
        toast(t('history.export_docx_failed', 'DOCX 导出失败。请确认 python-docx 已安装且引擎在运行。'), 'error')
        return
      }
      const filename = `transcribepro_${new Date().toISOString().slice(0, 10)}.${fmt}`
      const content = exportLoadedHistory(entries, fmt)
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
      URL.revokeObjectURL(url)
      toast(t('history.export_loaded_only', 'Engine export failed. Exported only {n} loaded records as {fmt}; reconnect for a complete export.', { n: entries.length, fmt: fmt.toUpperCase() }), 'info')
    }
  }

  if (loading) {
    return (
      <div className="hp">
        <div className="hp-loading">
          <div className="hp-spinner" />
          <span>{t('stats.loading')}</span>
        </div>
      </div>
    )
  }

  const filterOptions: { id: ArtifactFilter; label: string }[] = [
    { id: 'all', label: t('history.filter_all', 'All sessions') },
    { id: 'brief', label: t('history.filter_brief', 'Has brief') },
    { id: 'actions', label: t('history.filter_actions', 'Has actions') },
    { id: 'notes', label: t('history.filter_notes', 'Has notes') },
    { id: 'recording', label: t('history.filter_recording', 'Has recording') },
  ]

  return (
    <div className="hp">
      <div className="hp-header">
        <div className="hp-header-left">
          <h2 className="hp-title">{t('history.title')}</h2>
          <span className="hp-count">{hasMore ? t('history.loaded_count', '{n} loaded records', { n: entries.length }) : `${entries.length} ${t('history.count')}`}</span>
          {openActionCount > 0 && (
            <span className="hp-count hp-count--actions">
              {t('history.open_actions_badge', '{n} open actions', { n: openActionCount })}
            </span>
          )}
        </div>
        <div className="hp-header-right">
          <div className="hp-search-wrap">
            <span className="hp-search-icon"><SearchIcon size={12} /></span>
            <input
              className="hp-search"
              type="text"
              placeholder={
                mainView === 'actions'
                  ? t('history.search_actions_ph', 'Search actions or session…')
                  : t('history.search_ph', 'Search transcript or session…')
              }
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button className="hp-search-clear" onClick={() => setSearch('')}><CloseIcon size={10} /></button>
            )}
          </div>
          <div className="hp-actions">
            <select className="hp-btn hp-btn--exp" aria-label={t('subtitle.export')} defaultValue="" disabled={entries.length === 0}
              onChange={event => {
                if (event.target.value) {
                  void handleExport(event.target.value as 'txt' | 'srt' | 'json' | 'docx')
                  event.target.value = ''
                }
              }}>
              <option value="" disabled>{t('subtitle.export')}</option>
              <option value="txt">TXT</option><option value="srt">SRT</option>
              <option value="json">JSON</option><option value="docx">DOCX</option>
            </select>
            <button className="hp-btn hp-btn--del" onClick={async () => {
              const ok = await confirm({
                title: t('subtitle.clear'),
                message: t('common.delete_confirm'),
                danger: true,
                confirmLabel: t('subtitle.clear'),
              })
              if (!ok) return
              await api.clearHistory()
              load()
            }}>
              {t('subtitle.clear')}
            </button>
          </div>
        </div>
      </div>

      {/* Secondary views under History — not a sidebar primary nav item */}
      {loadError && <div role="alert" className="hp-filter-hint">
        {t('history.load_failed', 'Could not load history. Please retry.')}{' '}
        <button type="button" className="hp-btn" onClick={() => void load()}>{t('common.retry', 'Retry')}</button>
      </div>}

      <div className="hp-main-views" role="tablist" aria-label={t('history.main_view_aria', 'History views')}>
        <button
          type="button"
          role="tab"
          aria-selected={mainView === 'sessions'}
          className={`hp-main-view ${mainView === 'sessions' ? 'is-on' : ''}`}
          onClick={() => setMainView('sessions')}
        >
          {t('history.view_sessions', 'Sessions')}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainView === 'actions'}
          className={`hp-main-view ${mainView === 'actions' ? 'is-on' : ''}`}
          onClick={() => setMainView('actions')}
        >
          {t('history.view_all_actions', 'All actions')}
          {openActionCount > 0 ? ` (${openActionCount})` : ''}
        </button>
      </div>

      {mainView === 'sessions' && (
        <>
          <div className="hp-filter-bar" role="tablist" aria-label={t('history.filter_aria', 'Filter by post-session artifacts')}>
            {filterOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={artifactFilter === opt.id}
                className={`hp-filter-chip ${artifactFilter === opt.id ? 'is-on' : ''}`}
                onClick={() => setArtifactFilter(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="hp-filter-hint">
            {t(
              'history.artifact_hint',
              'Briefs, action items, and notes stay with each session — use the tabs inside a session after it ends.',
            )}
          </p>

          {visibleGroups.size === 0 && (
            <EmptyState
              icon={search || artifactFilter !== 'all' ? <SearchEmptyIcon size={28} /> : <HistoryEmptyIcon size={28} />}
              title={
                search || artifactFilter !== 'all'
                  ? t('history.empty_filter', 'No sessions match this filter')
                  : t('history.empty_title')
              }
              hint={
                search || artifactFilter !== 'all'
                  ? t('history.empty_filter_hint', 'Try another filter, generate a brief, or clear search.')
                  : t('history.empty_hint')
              }
              action={
                !search && artifactFilter !== 'all' ? (
                  <button type="button" className="empty-start-btn" onClick={() => setArtifactFilter('all')}>
                    {t('history.filter_all', 'All sessions')}
                  </button>
                ) : !search ? (
                  <button type="button" className="empty-start-btn" onClick={() => void navigate('/')}>
                    {t('history.go_console', 'Start a session')}
                  </button>
                ) : undefined
              }
            />
          )}

          {visibleGroups.size > 0 && (
            <div className="hp-groups">
              {Array.from(visibleGroups.entries()).map(([sessionId, groupEntries]) => (
                <div
                  key={sessionId}
                  data-session-id={sessionId}
                  ref={sessionId === focusSession ? focusedSessionRef : undefined}
                  className={sessionId === focusSession ? 'hp-session-focus' : undefined}
                >
                  <SessionGroup
                    sessionId={sessionId}
                    groupEntries={groupEntries}
                    retryingEntry={retryingEntry}
                    onRetryTranslation={retryTranslation}
                    PAGE_SIZE={PAGE_SIZE}
                    collapsedGroups={collapsedGroups}
                    expandedEntries={expandedEntries}
                    renaming={renaming}
                    renameValue={renameValue}
                    summarizing={summarizing}
                    summaries={summaries}
                    briefing={briefing}
                    briefs={briefs}
                    reviewedActions={reviewedActions}
                    summaryModes={summaryModes}
                    SUMMARY_MODES={SUMMARY_MODES}
                    defaultSummaryMode={getScene(groupEntries[0]?.scene || sceneProfile.id).summaryMode}
                    defaultInsightType={getScene(groupEntries[0]?.scene || sceneProfile.id).insightType}
                    preferBrief={getScene(groupEntries[0]?.scene || sceneProfile.id).preferBrief}
                    sceneName={t(
                      getScene(groupEntries[0]?.scene || sceneProfile.id).nameKey,
                      getScene(groupEntries[0]?.scene || sceneProfile.id).nameFallback,
                    )}
                    sessionScene={groupEntries[0]?.scene || sceneProfile.id}
                    recordingCount={recordingCounts.get(sessionId) || 0}
                    initialTab={forcedTabs.get(sessionId) || (sessionId === focusSession ? focusTab || undefined : undefined)}
                    onOpenTab={openSessionTab}
                    onToggleCollapse={toggleCollapse}
                    onToggleExpand={toggleExpand}
                    onSummarize={handleSummarize}
                    onMeetingBrief={handleMeetingBrief}
                    onToggleActionReview={toggleActionReview}
                    onExportMeetingBrief={exportMeetingBrief}
                    onRename={handleRename}
                    setRenaming={setRenaming}
                    setRenameValue={setRenameValue}
                    setSummaries={setSummaries}
                    setBriefs={setBriefs}
                    setSummaryModes={setSummaryModes}
                    t={t}
                  />
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {mainView === 'actions' && (
        <div className="hp-all-actions">
          <div className="hp-all-actions-head">
            <div>
              <h3 className="hp-all-actions-title">{t('history.all_actions_title', 'Action items across sessions')}</h3>
              <p className="hp-filter-hint" style={{ marginBottom: 0 }}>
                {t(
                  'history.all_actions_hint',
                  'Aggregated from meeting briefs. Each item still belongs to its session — open it to locate the source sentence.',
                )}
              </p>
            </div>
            <div className="hp-all-actions-stats">
              <span>{t('history.actions_open_n', '{n} open', { n: openActionCount })}</span>
              <span>{t('history.actions_done_n', '{n} done', { n: doneActionCount })}</span>
            </div>
          </div>

          <div className="hp-filter-bar" role="tablist" aria-label={t('history.action_status_aria', 'Action status')}>
            {([
              ['open', t('history.actions_filter_open', 'Open')],
              ['done', t('history.actions_filter_done', 'Done')],
              ['all', t('history.actions_filter_all', 'All')],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={actionStatusFilter === id}
                className={`hp-filter-chip ${actionStatusFilter === id ? 'is-on' : ''}`}
                onClick={() => setActionStatusFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredAllActions.length === 0 ? (
            <EmptyState
              icon={<SearchEmptyIcon size={28} />}
              title={
                allActions.length === 0
                  ? t('history.all_actions_empty', 'No action items yet')
                  : t('history.all_actions_empty_filter', 'No actions match')
              }
              hint={
                allActions.length === 0
                  ? t(
                      'history.all_actions_empty_hint',
                      'Generate a Meeting Brief on a session — action items will show up here across meetings.',
                    )
                  : t('history.all_actions_empty_filter_hint', 'Try another status filter or clear search.')
              }
              action={
                <button type="button" className="empty-start-btn" onClick={() => setMainView('sessions')}>
                  {t('history.back_to_sessions', 'Back to sessions')}
                </button>
              }
            />
          ) : (
            <ul className="hp-all-actions-list">
              {filteredAllActions.map((row) => (
                <li key={row.key} className={`hp-all-action-row ${row.reviewed ? 'is-done' : ''}`}>
                  <label className="hp-all-action-check">
                    <input
                      type="checkbox"
                      checked={row.reviewed}
                      onChange={() => toggleActionReview(row.sessionId, row.actionIndex)}
                      aria-label={t('history.mark_reviewed', 'Mark reviewed')}
                    />
                  </label>
                  <div className="hp-all-action-body">
                    <div className={`hp-all-action-text ${row.reviewed ? 'is-done' : ''}`}>{row.item.text}</div>
                    <div className="hp-all-action-meta">
                      <button
                        type="button"
                        className="hp-all-action-session"
                        onClick={() => openSessionTab(row.sessionId, 'actions')}
                        title={row.sessionId}
                      >
                        {row.sessionName}
                      </button>
                      {row.whenLabel && <span>{row.whenLabel}</span>}
                      {row.item.owner && <span>{row.item.owner}</span>}
                      {row.item.due_date && <span>{t('history.due', 'Due')}: {row.item.due_date}</span>}
                    </div>
                    {row.item.evidence && (
                      <div className="hp-all-action-evidence">{row.item.evidence}</div>
                    )}
                  </div>
                  <div className="hp-all-action-ops">
                    {typeof row.item.timestamp_ms === 'number' && (
                      <button
                        type="button"
                        className="hp-btn hp-btn--exp"
                        onClick={() => {
                          openSessionTab(row.sessionId, 'transcript')
                          // SessionGroup listens via forced tab; locate is best-effort after expand
                          window.setTimeout(() => {
                            window.dispatchEvent(new CustomEvent('history-locate', {
                              detail: { sessionId: row.sessionId, timestampMs: row.item.timestamp_ms },
                            }))
                          }, 120)
                        }}
                      >
                        {t('history.locate', 'Locate')}
                      </button>
                    )}
                    <button
                      type="button"
                      className="hp-btn"
                      onClick={() => openSessionTab(row.sessionId, 'actions')}
                    >
                      {t('history.open_session_actions', 'Open session')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {hasMore && <div className="hp-pagination" aria-live="polite">
        <p>{t('history.more_hint', 'Search and filters apply to loaded records. Load earlier records to include older sessions.')}</p>
        <button type="button" className="hp-btn" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? t('common.loading', 'Loading…') : t('history.load_more', 'Load earlier records')}
        </button>
      </div>}
    </div>
  )
}

/**
 * Session group — extracted into a memo'd component so toggling one group
 * does not force React to re-render every other group.
 */
const SessionGroup = React.memo(function SessionGroup({
  sessionId, groupEntries, retryingEntry, onRetryTranslation, PAGE_SIZE,
  collapsedGroups, expandedEntries,
  renaming, renameValue, summarizing,
  summaries, briefing, briefs, reviewedActions, summaryModes, SUMMARY_MODES,
  defaultSummaryMode, defaultInsightType, preferBrief, sceneName, sessionScene,
  recordingCount, initialTab, onOpenTab,
  onToggleCollapse, onToggleExpand,
  onSummarize, onMeetingBrief, onToggleActionReview, onExportMeetingBrief, onRename,
  setRenaming, setRenameValue,
  setSummaries, setBriefs, setSummaryModes, t,
}: {
  sessionId: string
  groupEntries: HistoryEntry[]
  retryingEntry: number | null
  onRetryTranslation: (entry: HistoryEntry) => Promise<void>
  PAGE_SIZE: number
  collapsedGroups: Set<string>
  expandedEntries: Set<string>
  renaming: string | null
  renameValue: string
  summarizing: string | null
  summaries: Map<string, string>
  briefing: string | null
  briefs: Map<string, MeetingBrief>
  reviewedActions: Map<string, Set<number>>
  summaryModes: Map<string, string>
  SUMMARY_MODES: { value: string; label: string }[]
  defaultSummaryMode: string
  defaultInsightType: InsightType
  preferBrief: boolean
  sceneName: string
  sessionScene: string
  recordingCount: number
  initialTab?: SessionDetailTab
  onOpenTab: (sessionId: string, tab: SessionDetailTab) => void
  onToggleCollapse: (id: string) => void
  onToggleExpand: (id: string) => void
  onSummarize: (id: string, mode?: string) => Promise<void>
  onMeetingBrief: (id: string) => Promise<void>
  onToggleActionReview: (id: string, actionIndex: number) => void
  onExportMeetingBrief: (id: string) => void
  onRename: (id: string) => Promise<void>
  setRenaming: React.Dispatch<React.SetStateAction<string | null>>
  setRenameValue: React.Dispatch<React.SetStateAction<string>>
  setSummaries: React.Dispatch<React.SetStateAction<Map<string, string>>>
  setBriefs: React.Dispatch<React.SetStateAction<Map<string, MeetingBrief>>>
  setSummaryModes: React.Dispatch<React.SetStateAction<Map<string, string>>>
  t: (key: string, fallback?: string, params?: Record<string, any>) => string
}) {
  const [detailTab, setDetailTab] = useState<SessionDetailTab>(initialTab || 'transcript')
  const [focusedTimestamp, setFocusedTimestamp] = useState<number | null>(null)

  useEffect(() => {
    if (initialTab) setDetailTab(initialTab)
  }, [initialTab])

  // From "All actions" Locate button
  useEffect(() => {
    const onLocate = (event: Event) => {
      const detail = (event as CustomEvent<{ sessionId?: string; timestampMs?: number }>).detail
      if (!detail || detail.sessionId !== sessionId) return
      if (typeof detail.timestampMs !== 'number') return
      setDetailTab('transcript')
      setFocusedTimestamp(detail.timestampMs)
    }
    window.addEventListener('history-locate', onLocate)
    return () => window.removeEventListener('history-locate', onLocate)
  }, [sessionId])

  const [insightOpen, setInsightOpen] = useState(false)
  const [insightLoading, setInsightLoading] = useState(false)
  const [recommendation, setRecommendation] = useState<InsightRecommendation | null>(null)
  const [insightType, setInsightType] = useState<InsightType>(defaultInsightType)
  const [customGoal, setCustomGoal] = useState('')
  const [insight, setInsight] = useState<string | null>(null)
  const [insightError, setInsightError] = useState<string | null>(null)
  const [packLoading, setPackLoading] = useState(false)
  // Automation run report for this session, lazy-loaded only when the user
  // expands the log. undefined = not yet attempted, null = loaded but no
  // report on disk, object = parsed report.
  const [automationReport, setAutomationReport] = useState<Awaited<ReturnType<typeof api.loadAutomationReport>> | undefined>(undefined)
  const [automationReportOpen, setAutomationReportOpen] = useState(false)
  // Lazy-load the automation report the first time the user opens the log.
  useEffect(() => {
    if (!automationReportOpen || automationReport !== undefined) return
    let cancelled = false
    void api.loadAutomationReport(sessionId)
      .then((r) => { if (!cancelled) setAutomationReport(r) })
      .catch(() => { if (!cancelled) setAutomationReport(null) })
    return () => { cancelled = true }
  }, [automationReportOpen, automationReport, sessionId])
  const insightTypes = INSIGHT_TYPE_KEYS.map((item) => ({
    value: item.value,
    label: t(item.key, item.fallback),
  }))
  const entryRefs = React.useRef(new Map<number, HTMLDivElement>())
  const resolvedSummaryMode = summaryModes.get(sessionId) || defaultSummaryMode

  const runScenePack = async () => {
    if (packLoading) return
    setPackLoading(true)
    try {
      const res = await api.generateScenePack(sessionId, sessionScene)
      if (res.kind === 'brief' && res.brief) {
        setBriefs((prev) => new Map(prev).set(sessionId, res.brief!))
        setDetailTab('brief')
        toast(t('history.brief_ready', '会议纪要已生成'), 'success')
      } else if (res.summary) {
        setSummaries((prev) => new Map(prev).set(sessionId, res.summary!))
        setSummaryModes((prev) => {
          const next = new Map(prev)
          next.set(sessionId, res.summary_mode || defaultSummaryMode)
          return next
        })
        setDetailTab('brief')
        toast(t('history.summary_ready', 'AI 总结已生成'), 'success')
      } else {
        toast(t('scene.pack_empty', '场景笔记未返回内容'), 'error')
      }
    } catch (err: any) {
      console.error('Scene pack:', err)
      toast(err?.message || t('scene.pack_failed', '生成场景笔记失败'), 'error')
    } finally {
      setPackLoading(false)
    }
  }

  const [exporting, setExporting] = useState(false)
  const [artifactDownloading, setArtifactDownloading] = useState(false)
  const artifactDownloadRef = useRef(false)

  const downloadArtifact = async (kind: 'docx' | 'srt') => {
    if (artifactDownloadRef.current) return
    artifactDownloadRef.current = true
    setArtifactDownloading(true)
    let url: string | undefined
    try {
      const { blob, filename } = await api.downloadSessionArtifact(sessionId, kind)
      url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.click()
    } catch (error) {
      toast(error instanceof Error && error.message === 'artifact_not_found'
        ? t('history.artifact_not_found', 'This file has not been generated or is no longer available. Check the automation settings and report.')
        : t('history.artifact_download_failed', 'Could not download this file. Check the engine connection and retry.'), 'error')
    } finally {
      if (url) URL.revokeObjectURL(url)
      artifactDownloadRef.current = false
      setArtifactDownloading(false)
    }
  }
  const [sessionRecordings, setSessionRecordings] = useState<RecordingInfo[]>([])
  const [activeRecording, setActiveRecording] = useState<string | null>(null)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioTimeMs, setAudioTimeMs] = useState(0)
  const [audioLoading, setAudioLoading] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const playerRef = React.useRef<RecordingPlayer | null>(null)
  const playReqIdRef = React.useRef(0)
  const moreRef = React.useRef<HTMLDivElement | null>(null)

  const loadedMetaSessionRef = useRef<string | null>(null)
  const isGroupCollapsed = collapsedGroups.has(sessionId)

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      const p = new RecordingPlayer()
      p.setCallbacks({
        // Throttle time updates to 1s boundaries so WebAudio 60fps ticks do not
        // re-render the full SessionGroup when the display only shows seconds.
        onTimeMs: (ms) => setAudioTimeMs((prev) => (
          Math.floor(prev / 1000) === Math.floor(ms / 1000) ? prev : ms
        )),
        onPlayingChange: (playing) => setAudioPlaying(playing),
        onEnded: () => {
          setAudioPlaying(false)
          setAudioTimeMs(0)
        },
      })
      playerRef.current = p
    }
    return playerRef.current
  }, [])
  const [speakers, setSpeakers] = useState<{ speaker_id: number; count: number; name: string; custom: boolean }[]>([])
  const [speakerDrafts, setSpeakerDrafts] = useState<Record<number, string>>({})
  const [speakerBusy, setSpeakerBusy] = useState(false)
  const [mergeFrom, setMergeFrom] = useState<number | ''>('')
  const [mergeTo, setMergeTo] = useState<number | ''>('')

  const loadSpeakers = useCallback(async () => {
    try {
      const res = await api.getSessionSpeakers(sessionId)
      setSpeakers(res.speakers || [])
      const drafts: Record<number, string> = {}
      for (const s of res.speakers || []) {
        drafts[s.speaker_id] = s.custom ? s.name : ''
      }
      setSpeakerDrafts(drafts)
      if ((res.speakers || []).length >= 2) {
        setMergeFrom(res.speakers[0].speaker_id)
        setMergeTo(res.speakers[1].speaker_id)
      }
    } catch {
      setSpeakers([])
    }
  }, [sessionId])

  useEffect(() => {
    if (isGroupCollapsed || loadedMetaSessionRef.current === sessionId) return
    loadedMetaSessionRef.current = sessionId
    let cancelled = false
    let completed = false
    api.getRecordingsForSession(sessionId)
      .then((list) => {
        if (cancelled) return
        completed = true
        setSessionRecordings(list)
        // Prefer receive/system audio for multi-speaker review; else first file.
        const preferred =
          list.find((r) => r.recording_type === 'receive' || r.recording_type === 'source') || list[0]
        setActiveRecording(preferred?.filename || null)
      })
      .catch(() => {
        if (!cancelled) {
          completed = true
          setSessionRecordings([])
          setActiveRecording(null)
        }
      })
    void loadSpeakers()
    return () => {
      cancelled = true
      if (!completed && loadedMetaSessionRef.current === sessionId) {
        loadedMetaSessionRef.current = null
      }
    }
  }, [isGroupCollapsed, sessionId, loadSpeakers])

  useEffect(() => () => {
    playReqIdRef.current += 1
    playerRef.current?.dispose()
    playerRef.current = null
    setAudioPlaying(false)
    setAudioTimeMs(0)
  }, [sessionId])

  // Close "More" menu on outside click
  useEffect(() => {
    if (!moreOpen) return
    const onDoc = (e: MouseEvent) => {
      if (!moreRef.current?.contains(e.target as Node)) setMoreOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [moreOpen])

  const speakerName = useCallback((id: number) => {
    const row = speakers.find((s) => s.speaker_id === id)
    if (row?.custom && row.name) return row.name
    if (id === 2) return t('subtitle.speaker_me', 'Me')
    if (id === 1 && speakers.length <= 1) return t('subtitle.speaker_other', 'Other')
    return `${t('subtitle.speaker', 'Speaker')} ${id}`
  }, [speakers, t])

  const saveSpeakerLabel = async (speakerId: number) => {
    setSpeakerBusy(true)
    try {
      await api.setSessionSpeakerLabel(sessionId, speakerId, speakerDrafts[speakerId] || '')
      await loadSpeakers()
    } finally {
      setSpeakerBusy(false)
    }
  }

  const { confirm: confirmDialog, toast } = useFeedback()
  const navigate = useNavigate()

  const runMergeSpeakers = async () => {
    if (mergeFrom === '' || mergeTo === '' || mergeFrom === mergeTo) return
    const ok = await confirmDialog({
      title: t('history.speakers_merge', 'Merge'),
      message: t('history.speakers_merge_confirm', 'Merge speaker {from} into {to}? This updates the transcript.', {
        from: speakerName(Number(mergeFrom)),
        to: speakerName(Number(mergeTo)),
      }),
      danger: true,
      confirmLabel: t('history.speakers_merge_btn', 'Apply'),
    })
    if (!ok) return
    setSpeakerBusy(true)
    try {
      await api.mergeSessionSpeakers(sessionId, Number(mergeFrom), Number(mergeTo))
      await loadSpeakers()
      // Reload parent history so entry speaker_ids refresh
      window.dispatchEvent(new CustomEvent('history-reload'))
    } finally {
      setSpeakerBusy(false)
    }
  }

  const resolveRecordingFilename = useCallback(() => {
    if (activeRecording) return activeRecording
    const preferred =
      sessionRecordings.find((r) => r.recording_type === 'receive' || r.recording_type === 'source')
      || sessionRecordings[0]
    return preferred?.filename || null
  }, [activeRecording, sessionRecordings])

  const togglePlayRecording = async () => {
    const filename = resolveRecordingFilename()
    if (!filename) {
      toast(t('history.no_recording', '该会话没有可播放的录音'), 'info')
      return
    }
    const reqId = ++playReqIdRef.current
    const player = getPlayer()
    try {
      // Pause if already playing this file
      if (player.isPlaying() && player.currentFilename === filename) {
        player.pause()
        return
      }
      setAudioLoading(true)
      setActiveRecording(filename)
      // load() already starts playback (HTMLAudio/WebAudio)
      if (player.currentFilename === filename && !player.isPlaying()) {
        await player.play()
      } else {
        const res = await player.load(filename)
        if (res.aborted || reqId !== playReqIdRef.current) return
      }
      if (reqId !== playReqIdRef.current) return
      setAudioPlaying(true)
    } catch (err: any) {
      if (reqId !== playReqIdRef.current) return
      console.error('History play failed:', err)
      setAudioPlaying(false)
      const msg = String(err?.message || '')
      toast(
        msg.includes('supported source') || msg.includes('decode')
          ? t('recordings.play_decode_failed', '录音格式浏览器无法直接播放，已尝试备用解码仍失败')
          : (msg || t('recordings.play_failed', '播放失败')),
        'error',
      )
    } finally {
      if (reqId === playReqIdRef.current) setAudioLoading(false)
    }
  }

  const seekToMs = async (ms: number) => {
    const filename = resolveRecordingFilename()
    if (!filename || typeof ms !== 'number' || ms < 0) return
    const reqId = ++playReqIdRef.current
    const player = getPlayer()
    try {
      setAudioLoading(true)
      setActiveRecording(filename)
      if (player.currentFilename !== filename) {
        const res = await player.load(filename, { autoplay: false })
        if (res.aborted || reqId !== playReqIdRef.current) return
      }
      await player.seekMs(ms, { play: true })
      if (reqId !== playReqIdRef.current) return
      setAudioPlaying(true)
      setFocusedTimestamp(ms)
    } catch (err: any) {
      if (reqId !== playReqIdRef.current) return
      console.error('History seek/play failed:', err)
      setAudioPlaying(false)
      toast(err?.message || t('recordings.play_failed', '播放失败'), 'error')
    } finally {
      if (reqId === playReqIdRef.current) setAudioLoading(false)
    }
  }

  const exportSceneZip = async (includeAi = true) => {
    if (exporting) return
    setExporting(true)
    try {
      const { blob, filename } = await api.exportScenePack(sessionId, sessionScene, includeAi)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename
      link.click()
      URL.revokeObjectURL(url)
      toast(t('history.export_pack_ok', '场景包已导出'), 'success')
    } catch (err: any) {
      console.error('Scene export:', err)
      toast(err?.message || t('history.export_pack_failed', '导出场景包失败'), 'error')
    } finally {
      setExporting(false)
    }
  }

  type TermCandidate = {
    source: string
    target: string
    count: number
    source_lang: string
    target_lang: string
    already_in_glossary: boolean
    selected?: boolean
  }
  const [termsOpen, setTermsOpen] = useState(false)
  const [termsLoading, setTermsLoading] = useState(false)
  const [termsSaving, setTermsSaving] = useState(false)
  const [termsMsg, setTermsMsg] = useState('')
  const [termCandidates, setTermCandidates] = useState<TermCandidate[]>([])

  const loadTermCandidates = async () => {
    setTermsOpen(true)
    setTermsLoading(true)
    setTermsMsg('')
    try {
      const res = await api.getTermCandidates(sessionId, sessionScene, 2, 30)
      setTermCandidates(
        (res.candidates || []).map((c) => ({
          ...c,
          selected: !c.already_in_glossary && Boolean(c.target),
        })),
      )
      if (!(res.candidates || []).length) {
        setTermsMsg(t('history.terms_empty', 'No term candidates found for this session.'))
      }
    } catch (err: any) {
      setTermsMsg(err?.message || t('history.terms_failed', 'Could not extract terms.'))
      setTermCandidates([])
    } finally {
      setTermsLoading(false)
    }
  }

  const saveSelectedTerms = async () => {
    const selected = termCandidates.filter((c) => c.selected && c.source.trim() && c.target.trim())
    if (!selected.length) {
      setTermsMsg(t('history.terms_none_selected', 'Select at least one term with a target translation.'))
      return
    }
    setTermsSaving(true)
    setTermsMsg('')
    try {
      const res = await api.addGlossaryTermsBatch(
        selected.map((c) => ({
          source: c.source.trim(),
          target: c.target.trim(),
          sourceLang: c.source_lang || '',
          targetLang: c.target_lang || '',
        })),
      )
      setTermsMsg(
        t('history.terms_saved', 'Added {added}, skipped {skipped}.', {
          added: res.added,
          skipped: res.skipped,
        }),
      )
      // refresh flags
      setTermCandidates((prev) =>
        prev.map((c) =>
          selected.some((s) => s.source === c.source)
            ? { ...c, already_in_glossary: true, selected: false }
            : c,
        ),
      )
    } catch (err: any) {
      setTermsMsg(err?.message || t('history.terms_save_failed', 'Failed to add terms.'))
    } finally {
      setTermsSaving(false)
    }
  }

  useEffect(() => {
    setInsightType(defaultInsightType)
  }, [defaultInsightType])

  useEffect(() => {
    if (focusedTimestamp !== null) entryRefs.current.get(focusedTimestamp)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [focusedTimestamp])

  const openInsight = async () => {
    setInsightOpen(true)
    setInsight(null)
    setRecommendation(null)
    setInsightError(null)
    setInsightLoading(true)
    setInsightType(defaultInsightType)
    try {
      const result = await api.getInsightRecommendation(sessionId)
      if (result.status === 'ok') {
        setRecommendation(result.recommendation)
        setInsightType(result.recommendation.type)
      }
    } catch (error: any) {
      setInsightError(error.message || 'Could not identify a format.')
    } finally {
      setInsightLoading(false)
    }
  }

  const generateInsight = async () => {
    setInsightLoading(true)
    try {
      const result = await api.generateInsight(sessionId, insightType, customGoal)
      if (result.status === 'ok') setInsight(result.insight)
    } catch (error: any) {
      setInsightError(error.message || 'Could not generate an insight.')
    } finally {
      setInsightLoading(false)
    }
  }

  const brief = briefs.get(sessionId)
  const actionCount = brief?.action_items?.length || 0
  const hasBrief = Boolean(brief && (brief.summary || brief.decisions?.length || actionCount))
  const hasNotes = summaries.has(sessionId)
  const recCount = Math.max(recordingCount, sessionRecordings.length)

  const goTab = (tab: SessionDetailTab) => {
    setDetailTab(tab)
    onOpenTab(sessionId, tab)
    if (collapsedGroups.has(sessionId)) onToggleCollapse(sessionId)
  }

  const locateFromArtifact = (ms: number) => {
    setDetailTab('transcript')
    setFocusedTimestamp(ms)
    if (activeRecording) void seekToMs(ms)
  }

  return (
    <div className={`hp-group ${moreOpen ? 'is-menu-open' : ''}`}>
      {/* header — click to collapse/expand */}
      <div className="hp-group-header" onClick={() => onToggleCollapse(sessionId)} style={{ cursor: 'pointer' }}>
        <div className="hp-group-left">
          <span className="hp-group-fold" aria-hidden>
            {collapsedGroups.has(sessionId) ? <ChevronRightIcon size={12} /> : <ChevronDownIcon size={12} />}
          </span>
          <span className="hp-group-icon"><ChatIcon size={14} /></span>
          {renaming === sessionId ? (
            <input
              className="hp-rename-input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              onBlur={() => onRename(sessionId)}
              onKeyDown={(e) => e.key === 'Enter' && onRename(sessionId)}
              onClick={(e) => e.stopPropagation()}
              autoFocus
            />
          ) : (
            <span
              className="hp-group-name"
              onClick={(e) => { e.stopPropagation(); setRenaming(sessionId); setRenameValue(groupEntries[0]?.session_name || '') }}
            >
              {groupEntries[0]?.session_name || ''}
              <span className="hp-group-edit"><EditIcon size={11} /></span>
            </span>
          )}
          <div className="hp-artifact-chips" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="hp-art-chip" onClick={() => goTab('transcript')} title={t('history.tab_transcript', 'Transcript')}>
              {t('history.chip_lines', '{n} lines', { n: groupEntries.length })}
            </button>
            {hasBrief && (
              <button type="button" className="hp-art-chip is-brief" onClick={() => goTab('brief')}>
                {t('history.chip_brief', 'Brief')}
              </button>
            )}
            {actionCount > 0 && (
              <button type="button" className="hp-art-chip is-actions" onClick={() => goTab('actions')}>
                {t('history.chip_actions', 'Actions · {n}', { n: actionCount })}
              </button>
            )}
            {hasNotes && (
              <button type="button" className="hp-art-chip is-notes" onClick={() => goTab('brief')}>
                {t('history.chip_notes', 'Notes')}
              </button>
            )}
            {recCount > 0 && (
              <button type="button" className="hp-art-chip is-rec" onClick={() => goTab('recordings')}>
                {t('history.chip_rec', 'Rec · {n}', { n: recCount })}
              </button>
            )}
          </div>
        </div>
        <div className="hp-group-right" onClick={(e) => e.stopPropagation()}>
          {groupEntries.every(entry => entry.direction === 'receive') && (
            <span className="hp-scene-badge">{t('console.tab_receive', 'Listen to them')}</span>
          )}
          {groupEntries.every(entry => entry.direction === 'send') && (
            <span className="hp-scene-badge">{t('console.tab_send', 'Speak to them')}</span>
          )}
          <span className="hp-scene-badge" title={t('scene.history_badge_hint', 'Default from Console scene')}>
            {t('scene.label', 'Scene')}: {sceneName}
          </span>
          <button
            className={`hp-btn hp-btn--scene-pack is-primary ${preferBrief ? 'is-preferred' : ''}`}
            onClick={runScenePack}
            disabled={packLoading || briefing === sessionId}
            title={t('scene.pack_generate', 'Generate scene notes')}
          >
            {packLoading || briefing === sessionId
              ? <span className="ui-inline-loader"><LoaderIcon size={12} />{t('history.generating', 'Generating…')}</span>
              : t('history.scene_notes_primary', 'Scene notes')}
          </button>
          {sessionRecordings.length > 0 && (
            <>
              {sessionRecordings.length > 1 && (
                <select
                  className="hp-summary-mode"
                  value={activeRecording || ''}
                  onChange={(e) => {
                    playerRef.current?.stop(true)
                    setAudioPlaying(false)
                    setAudioTimeMs(0)
                    setActiveRecording(e.target.value)
                  }}
                  title={t('history.recording_pick', 'Recording for this session')}
                >
                  {sessionRecordings.map((r) => (
                    <option key={r.filename} value={r.filename}>
                      {r.recording_type} · {Math.round(r.duration)}s
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="hp-btn hp-btn--play"
                onClick={(e) => {
                  e.stopPropagation()
                  void togglePlayRecording()
                }}
                disabled={audioLoading}
                title={t('history.play_recording', 'Play linked recording')}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {audioLoading
                    ? <LoaderIcon size={12} />
                    : audioPlaying ? <PauseIcon size={12} /> : <PlayIcon size={12} />}
                  {audioLoading
                    ? t('history.loading', '加载中…')
                    : audioPlaying
                      ? t('history.pause', 'Pause')
                      : t('history.play', 'Play')}
                </span>
              </button>
              {audioPlaying && (
                <span className="hp-group-count" style={{ minWidth: 42 }}>
                  {Math.floor(audioTimeMs / 60000)}:{String(Math.floor((audioTimeMs % 60000) / 1000)).padStart(2, '0')}
                </span>
              )}
            </>
          )}
          <div className="hp-more" ref={moreRef}>
            <button
              type="button"
              className={`hp-btn hp-btn--more ${moreOpen ? 'active' : ''}`}
              aria-expanded={moreOpen}
              onClick={(e) => {
                e.stopPropagation()
                setMoreOpen((v) => !v)
              }}
            >
              {t('history.more_actions', 'More')}
            </button>
            {moreOpen && (
              <div className="hp-more-menu" role="menu">
                <button
                  type="button"
                  className="hp-btn hp-btn--export-pack"
                  onClick={() => {
                    setMoreOpen(false)
                    void exportSceneZip(true)
                  }}
                  disabled={exporting}
                >
                  {exporting ? '…' : t('history.export_scene_pack', 'Export pack')}
                </button>
                <button
                  type="button"
                  className="hp-btn hp-btn--terms"
                  onClick={() => {
                    setMoreOpen(false)
                    void loadTermCandidates()
                  }}
                  disabled={termsLoading}
                >
                  {termsLoading ? '…' : t('history.terms_btn', 'Terms')}
                </button>
                <label className="hp-more-row">
                  <span>{t('history.summarize', 'AI Summary')}</span>
                  <select
                    className="hp-summary-mode"
                    value={resolvedSummaryMode}
                    onChange={(e) => {
                      const newMode = e.target.value
                      setSummaryModes((prev) => {
                        if (prev.get(sessionId) === newMode) return prev
                        const m = new Map(prev)
                        m.set(sessionId, newMode)
                        return m
                      })
                    }}
                  >
                    {SUMMARY_MODES.map((m) => (
                      <option key={m.value} value={m.value}>{m.label}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  className={`hp-btn hp-btn--ai ${summarizing === sessionId ? 'loading' : ''}`}
                  onClick={() => {
                    setMoreOpen(false)
                    goTab('brief')
                    void onSummarize(sessionId, resolvedSummaryMode)
                  }}
                  disabled={summarizing === sessionId}
                >
                  {summarizing === sessionId ? t('history.generating', 'Generating…') : t('history.summarize', 'AI Summary')}
                </button>
                <button
                  type="button"
                  className="hp-btn hp-btn--brief"
                  onClick={() => {
                    setMoreOpen(false)
                    goTab('brief')
                    void onMeetingBrief(sessionId)
                  }}
                >
                  {briefing === sessionId ? '…' : t('history.meeting_brief', 'Meeting Brief')}
                </button>
                <button
                  type="button"
                  className="hp-btn hp-btn--ai"
                  onClick={() => {
                    setMoreOpen(false)
                    openInsight()
                  }}
                >
                  {t('history.ai_insight', 'AI Insight')}
                </button>
                <button
                  type="button"
                  className="hp-btn hp-btn--export-pack"
                  onClick={() => {
                    setMoreOpen(false)
                    void exportSceneZip(false)
                  }}
                  disabled={exporting}
                >
                  {t('history.export_scene_pack_offline', 'Export pack (no AI)')}
                </button>
              </div>
            )}
          </div>
          <span className="hp-group-count">{groupEntries.length} {t('history.count')}</span>
        </div>
      </div>

      {/* collapsed: only show header */}
      {!collapsedGroups.has(sessionId) && (<>
        {termsOpen && (
          <div className="hp-terms" onClick={(e) => e.stopPropagation()}>
            <div className="hp-summary-actions">
              <span className="hp-summary-badge">{t('history.terms_title', 'Glossary candidates')}</span>
              <button className="hp-summary-close" aria-label={t('common.dismiss', 'Dismiss')} onClick={() => setTermsOpen(false)}><CloseIcon size={12} /></button>
            </div>
            <p className="hp-summary-text">
              {t('history.terms_desc', 'Review suggested terms from this session, edit targets, then add to glossary.')}
            </p>
            {termsLoading ? (
              <p className="hp-summary-text">{t('history.terms_loading', 'Extracting…')}</p>
            ) : (
              <div className="hp-terms-list">
                {termCandidates.map((c, index) => (
                  <label key={`${c.source}-${index}`} className={`hp-terms-row ${c.already_in_glossary ? 'is-existing' : ''}`}>
                    <input
                      type="checkbox"
                      checked={Boolean(c.selected)}
                      disabled={c.already_in_glossary}
                      onChange={(e) => {
                        const checked = e.target.checked
                        setTermCandidates((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, selected: checked } : item)),
                        )
                      }}
                    />
                    <span className="hp-terms-count">×{c.count}</span>
                    <input
                      className="hp-terms-input"
                      value={c.source}
                      onChange={(e) => {
                        const value = e.target.value
                        setTermCandidates((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, source: value } : item)),
                        )
                      }}
                      placeholder={t('glossary.source', 'Source')}
                    />
                    <span className="hp-terms-arrow">→</span>
                    <input
                      className="hp-terms-input"
                      value={c.target}
                      onChange={(e) => {
                        const value = e.target.value
                        setTermCandidates((prev) =>
                          prev.map((item, i) => (i === index ? { ...item, target: value } : item)),
                        )
                      }}
                      placeholder={t('glossary.target', 'Target')}
                    />
                    {c.already_in_glossary && (
                      <span className="hp-terms-badge">{t('history.terms_in_glossary', 'In glossary')}</span>
                    )}
                  </label>
                ))}
              </div>
            )}
            {termsMsg && <p className="hp-summary-text">{termsMsg}</p>}
            <div className="hp-insight-actions">
              <button
                className="hp-btn hp-btn--terms"
                disabled={termsLoading || termsSaving}
                onClick={() => void saveSelectedTerms()}
              >
                {termsSaving
                  ? t('history.terms_saving', 'Adding…')
                  : t('history.terms_add_selected', 'Add selected to glossary')}
              </button>
              <button className="hp-btn" onClick={() => void loadTermCandidates()} disabled={termsLoading}>
                {t('history.terms_refresh', 'Refresh')}
              </button>
              <button className="hp-btn" onClick={() => setTermsOpen(false)}>
                {t('history.not_now', 'Not now')}
              </button>
            </div>
          </div>
        )}
        {insightOpen && (
          <div className="hp-insight" onClick={(event) => event.stopPropagation()}>
            <div className="hp-summary-actions">
              <span className="hp-summary-badge">{t('history.ai_insight', 'AI Insight')}</span>
              <button className="hp-summary-close" aria-label={t('common.dismiss', 'Dismiss')} onClick={() => setInsightOpen(false)}><CloseIcon size={12} /></button>
            </div>
            {insightLoading && !recommendation ? (
              <p className="hp-summary-text">{t('history.insight_loading', 'Identifying the best format…')}</p>
            ) : insightError ? (
              <p className="hp-summary-text">{insightError}</p>
            ) : !insight ? (
              <>
                {recommendation && (
                  <p className="hp-summary-text">
                    {t('history.recommended', 'Recommended')}:{' '}
                    <strong>{insightTypes.find((item) => item.value === recommendation.type)?.label}</strong>
                    {' '}({recommendation.confidence}%). {recommendation.reason}
                  </p>
                )}
                <label className="hp-insight-select">
                  {t('history.format', 'Format')}
                  <select value={insightType} onChange={(event) => setInsightType(event.target.value as InsightType)}>
                    {insightTypes.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                {insightType === 'general' && (
                  <input
                    className="hp-search"
                    value={customGoal}
                    onChange={(event) => setCustomGoal(event.target.value)}
                    placeholder={t('history.custom_goal_ph', 'What do you want to get from this?')}
                  />
                )}
                <div className="hp-insight-actions">
                  <button className="hp-btn hp-btn--ai" disabled={insightLoading} onClick={generateInsight}>
                    {insightLoading ? t('history.generating', 'Generating…') : t('history.generate_insight', 'Generate insight')}
                  </button>
                  <button className="hp-btn" onClick={() => setInsightOpen(false)}>{t('history.not_now', 'Not now')}</button>
                </div>
              </>
            ) : (
              <>
                {insight.split('\n').map((line, index) => {
                  if (line.startsWith('## ')) return <h4 key={index} className="hp-summary-heading">{line.slice(3)}</h4>
                  if (line.startsWith('- ')) return <div key={index} className="hp-summary-item">• {line.slice(2)}</div>
                  if (!line.trim()) return <div key={index} className="hp-summary-gap" />
                  return <p key={index} className="hp-summary-text">{line}</p>
                })}
              </>
            )}
          </div>
        )}
        {/* Post-session artifact tabs — keep results under the session, not a new nav item */}
        <div className="hp-detail-tabs" role="tablist" aria-label={t('history.tabs_aria', 'Session content')}>
          {([
            ['transcript', t('history.tab_transcript', 'Transcript')],
            ['brief', t('history.tab_brief', 'Brief / Notes')],
            ['actions', t('history.tab_actions', 'Actions')],
            ['recordings', t('history.tab_recordings', 'Recordings')],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={detailTab === id}
              className={`hp-detail-tab ${detailTab === id ? 'is-on' : ''}`}
              onClick={() => goTab(id)}
            >
              {label}
              {id === 'actions' && actionCount > 0 ? ` (${actionCount})` : ''}
              {id === 'recordings' && recCount > 0 ? ` (${recCount})` : ''}
            </button>
          ))}
        </div>

        {detailTab === 'brief' && (
          <div className="hp-tab-panel" onClick={(e) => e.stopPropagation()}>
            <div className="hp-tab-toolbar">
              <button
                type="button"
                className="hp-btn hp-btn--brief"
                disabled={briefing === sessionId || packLoading}
                onClick={() => void onMeetingBrief(sessionId)}
              >
                {briefing === sessionId
                  ? t('history.generating', 'Generating…')
                  : hasBrief
                    ? t('history.regenerate_brief', 'Regenerate brief')
                    : t('history.generate_brief', 'Generate meeting brief')}
              </button>
              <button
                type="button"
                className="hp-btn hp-btn--ai"
                disabled={summarizing === sessionId}
                onClick={() => void onSummarize(sessionId, resolvedSummaryMode)}
              >
                {summarizing === sessionId ? '…' : t('history.summarize', 'AI Summary')}
              </button>
              {hasBrief && (
                <button type="button" className="hp-btn hp-btn--exp" onClick={() => onExportMeetingBrief(sessionId)}>
                  {t('history.export_brief_md', 'Export Markdown')}
                </button>
              )}
              <button
                type="button"
                className="hp-btn hp-btn--exp"
                title={t('history.export_docx_hint', 'Download the meeting transcript as a Word document (generated by the post-session automation).')}
                disabled={artifactDownloading}
                onClick={() => void downloadArtifact('docx')}
              >
                {t('history.export_docx', 'Download .docx')}
              </button>
              <button
                type="button"
                className="hp-btn hp-btn--exp"
                title={t('history.export_srt_hint', 'Download the bilingual subtitle track (generated by the post-session automation).')}
                disabled={artifactDownloading}
                onClick={() => void downloadArtifact('srt')}
              >
                {t('history.export_srt', 'Download .srt')}
              </button>
            </div>
            {!hasBrief && !hasNotes && (
              <p className="hp-tab-empty">
                {t(
                  'history.brief_empty',
                  'No brief or notes yet. Generate a meeting brief to get summary, decisions, actions, and risks.',
                )}
              </p>
            )}
            {hasBrief && brief && (
              <MeetingBriefPanel
                brief={brief}
                reviewedActions={reviewedActions.get(sessionId) ?? new Set<number>()}
                onToggleActionReview={(actionIndex) => onToggleActionReview(sessionId, actionIndex)}
                onExport={() => onExportMeetingBrief(sessionId)}
                onClose={() => setBriefs((prev) => { const next = new Map(prev); next.delete(sessionId); return next })}
                onLocate={locateFromArtifact}
                hideActions={false}
              />
            )}
            {hasNotes && (
              <div className="hp-summary">
                <div className="hp-summary-actions">
                  <span className="hp-summary-badge">{t('history.summarize', 'AI Summary')}</span>
                  <button
                    className="hp-summary-close"
                    aria-label={t('common.dismiss', 'Dismiss')}
                    onClick={() => {
                      setSummaries((prev) => {
                        if (!prev.has(sessionId)) return prev
                        const m = new Map(prev)
                        m.delete(sessionId)
                        return m
                      })
                    }}
                  >
                    <CloseIcon size={12} />
                  </button>
                </div>
                {summaries.get(sessionId)?.split('\n').map((line, i) => {
                  if (line.startsWith('## ')) return <h4 key={i} className="hp-summary-heading">{line.replace('## ', '')}</h4>
                  if (line.startsWith('**') && line.endsWith('**')) return <h4 key={i} className="hp-summary-heading">{line.replace(/\*\*/g, '')}</h4>
                  if (line.startsWith('- ')) return <div key={i} className="hp-summary-item">• {line.slice(2)}</div>
                  if (line.trim() === '') return <div key={i} className="hp-summary-gap" />
                  return <p key={i} className="hp-summary-text">{line}</p>
                })}
              </div>
            )}

            {/* Automation log - shows every recipe step the runner executed
                for this session (brief / terms / docx / srt / webhook), with
                per-step ok/error. Collapsed by default; only loads when
                the user opens it. */}
            <div className="hp-auto-log" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="hp-auto-log-toggle"
                aria-expanded={automationReportOpen}
                onClick={() => setAutomationReportOpen((v) => !v)}
              >
                {automationReportOpen
                  ? t('history.auto_log_hide', 'Hide automation log')
                  : t('history.auto_log_show', 'Show automation log')}
              </button>
              {automationReportOpen && (
                <AutomationLogPanel report={automationReport} />
              )}
            </div>
          </div>
        )}

        {detailTab === 'actions' && (
          <div className="hp-tab-panel" onClick={(e) => e.stopPropagation()}>
            {!actionCount ? (
              <div className="hp-tab-empty-wrap">
                <p className="hp-tab-empty">
                  {t(
                    'history.actions_empty',
                    'No action items yet. Generate a meeting brief first — action items are extracted from that session.',
                  )}
                </p>
                <button
                  type="button"
                  className="hp-btn hp-btn--brief"
                  disabled={briefing === sessionId}
                  onClick={() => void onMeetingBrief(sessionId)}
                >
                  {briefing === sessionId
                    ? t('history.generating', 'Generating…')
                    : t('history.generate_brief', 'Generate meeting brief')}
                </button>
              </div>
            ) : (
              <BriefSection
                title={t('history.actions_title', 'Action items')}
                items={brief!.action_items}
                onLocate={locateFromArtifact}
                actionItems
                reviewedActions={reviewedActions.get(sessionId) ?? new Set<number>()}
                onToggleActionReview={(idx) => onToggleActionReview(sessionId, idx)}
              />
            )}
          </div>
        )}

        {detailTab === 'recordings' && (
          <div className="hp-tab-panel" onClick={(e) => e.stopPropagation()}>
            {sessionRecordings.length === 0 ? (
              <p className="hp-tab-empty">
                {t(
                  'history.recordings_empty',
                  'No linked recordings for this session. Enable auto-record on the console for future sessions.',
                )}
              </p>
            ) : (
              <ul className="hp-rec-list">
                {sessionRecordings.map((r) => {
                  const active = activeRecording === r.filename
                  return (
                    <li key={r.filename} className={`hp-rec-row ${active ? 'is-active' : ''}`}>
                      <div className="hp-rec-meta">
                        <strong>{r.recording_type}</strong>
                        <span>{Math.round(r.duration)}s · {(r.size_bytes / 1024).toFixed(0)} KB</span>
                        <span className="hp-rec-fn" title={r.filename}>{r.filename}</span>
                      </div>
                      <button
                        type="button"
                        className="hp-btn hp-btn--play"
                        onClick={() => {
                          void (async () => {
                            const player = getPlayer()
                            try {
                              if (player.isPlaying() && player.currentFilename === r.filename) {
                                player.pause()
                                return
                              }
                              setAudioLoading(true)
                              setActiveRecording(r.filename)
                              await player.load(r.filename)
                              setAudioPlaying(true)
                            } catch (err: any) {
                              setAudioPlaying(false)
                              toast(err?.message || t('recordings.play_failed', '播放失败'), 'error')
                            } finally {
                              setAudioLoading(false)
                            }
                          })()
                        }}
                      >
                        {active && audioPlaying
                          ? t('history.pause', 'Pause')
                          : t('history.play', 'Play')}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <button
              type="button"
              className="hp-btn"
              style={{ marginTop: 8 }}
              onClick={() => {
                void navigate(`/recordings?session=${encodeURIComponent(sessionId)}`)
              }}
            >
              {t('history.open_recordings_lib', 'Open in Recordings library')}
            </button>
          </div>
        )}

        {detailTab === 'transcript' && (
          <>
            {speakers.length > 0 && (
              <div className="hp-speakers" onClick={(e) => e.stopPropagation()}>
                <div className="hp-speakers-title">{t('history.speakers_title', 'Speakers')}</div>
                <div className="hp-speakers-list">
                  {speakers.map((s) => (
                    <div key={s.speaker_id} className="hp-speaker-row">
                      <span className="hp-speaker-id">#{s.speaker_id}</span>
                      <span className="hp-speaker-count">{s.count}</span>
                      <input
                        className="hp-search"
                        style={{ height: 26, flex: 1, minWidth: 100 }}
                        placeholder={speakerName(s.speaker_id)}
                        value={speakerDrafts[s.speaker_id] ?? ''}
                        onChange={(e) => setSpeakerDrafts((prev) => ({ ...prev, [s.speaker_id]: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && void saveSpeakerLabel(s.speaker_id)}
                      />
                      <button
                        type="button"
                        className="hp-btn hp-btn--exp"
                        disabled={speakerBusy}
                        onClick={() => void saveSpeakerLabel(s.speaker_id)}
                      >
                        {t('glossary.save', 'Save')}
                      </button>
                    </div>
                  ))}
                </div>
                {speakers.length >= 2 && (
                  <div className="hp-speaker-merge">
                    <span>{t('history.speakers_merge', 'Merge')}</span>
                    <select className="stb-select" value={mergeFrom} onChange={(e) => setMergeFrom(Number(e.target.value))}>
                      {speakers.map((s) => (
                        <option key={`f-${s.speaker_id}`} value={s.speaker_id}>{speakerName(s.speaker_id)}</option>
                      ))}
                    </select>
                    <span>→</span>
                    <select className="stb-select" value={mergeTo} onChange={(e) => setMergeTo(Number(e.target.value))}>
                      {speakers.map((s) => (
                        <option key={`t-${s.speaker_id}`} value={s.speaker_id}>{speakerName(s.speaker_id)}</option>
                      ))}
                    </select>
                    <button type="button" className="hp-btn hp-btn--exp" disabled={speakerBusy} onClick={() => void runMergeSpeakers()}>
                      {t('history.speakers_merge_btn', 'Apply')}
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="hp-items">
              {(expandedEntries.has(sessionId) || focusedTimestamp !== null ? groupEntries : groupEntries.slice(0, PAGE_SIZE)).map((e, i) => (
                <div
                  key={i}
                  className={`hp-item ${focusedTimestamp === e.start_ms ? 'hp-item--focused' : ''} ${activeRecording && typeof e.start_ms === 'number' ? 'hp-item--seekable' : ''}`}
                  ref={(node) => {
                    if (node && typeof e.start_ms === 'number') entryRefs.current.set(e.start_ms, node)
                  }}
                  onClick={() => {
                    if (activeRecording && typeof e.start_ms === 'number') void seekToMs(e.start_ms)
                    else if (typeof e.start_ms === 'number') setFocusedTimestamp(e.start_ms)
                  }}
                  title={
                    activeRecording && typeof e.start_ms === 'number'
                      ? t('history.seek_hint', 'Click to play recording from this sentence')
                      : undefined
                  }
                  style={activeRecording && typeof e.start_ms === 'number' ? { cursor: 'pointer' } : undefined}
                >
                  <div className="hp-item-meta">
                    <span className="hp-item-time">
                      {typeof e.start_ms === 'number' && e.start_ms > 0
                        ? `${Math.floor(e.start_ms / 60000)}:${String(Math.floor((e.start_ms % 60000) / 1000)).padStart(2, '0')}`
                        : (e.timestamp?.slice(11, 19) || '')}
                    </span>
                    {typeof e.speaker_id === 'number' && e.speaker_id > 0 && (
                      <span className="hp-item-spk">{speakerName(e.speaker_id)}</span>
                    )}
                    {!e.translated_text?.trim() && e.target_lang && e.source_text && e.id && (
                      <button type="button" className="hp-btn hp-item-retry" disabled={retryingEntry !== null}
                        onClick={(event) => { event.stopPropagation(); void onRetryTranslation(e) }}>
                        {retryingEntry === e.id ? <LoaderIcon aria-hidden="true" size={14} /> : <RefreshIcon aria-hidden="true" size={14} />}
                        {retryingEntry === e.id ? t('history.retrying_translation', 'Translating…') : t('history.retry_translation', 'Retry translation')}
                      </button>
                    )}
                  </div>
                  <div className="hp-item-src">{e.source_text}</div>
                  {e.translated_text?.trim() && <div className="hp-item-tgt">{e.translated_text}</div>}
                </div>
              ))}
            </div>

            {groupEntries.length > PAGE_SIZE && (
              <button type="button" className="hp-expand-btn" onClick={(e) => { e.stopPropagation(); onToggleExpand(sessionId) }}>
                {expandedEntries.has(sessionId)
                  ? t('history.collapse', 'Collapse')
                  : t('history.expand_all', 'Expand all ({count} entries)', { count: groupEntries.length })
                }
              </button>
            )}
          </>
        )}
      </>)}
    </div>
  )
})

const AutomationLogPanel: React.FC<{
  report: Awaited<ReturnType<typeof api.loadAutomationReport>> | undefined
}> = React.memo(function AutomationLogPanel({ report }) {
  const { t } = useTranslation()
  if (report === undefined) {
    return (
      <p className="hp-auto-log-empty">
        {t('history.auto_log_loading', 'Loading automation log...')}
      </p>
    )
  }
  // loadAutomationReport returns null when the server returned 404
  // (i.e. no automation report on disk for this session).
  if (report === null) {
    return (
      <p className="hp-auto-log-empty">
        {t('history.auto_log_none', 'No automation log for this session.')}
      </p>
    )
  }
  const failed = report.steps.filter((s) => !s.ok).length
  return (
    <div className="hp-auto-log-panel">
      <div className="hp-auto-log-meta">
        {report.finished_at ? `${t('history.auto_log_finished', 'Finished at')} ${report.finished_at}` : ''}
        {failed > 0
          ? ` · ${t('history.auto_log_failed', '{n} step(s) failed', { n: failed })}`
          : ` · ${t('history.auto_log_all_ok', 'all steps ok')}`}
      </div>
      <ul className="hp-auto-log-steps">
        {report.steps.map((s, i) => (
          <li key={i} className={`hp-auto-log-step ${s.ok ? 'is-ok' : 'is-fail'}`}>
            <span className="hp-auto-log-dot" aria-hidden>{s.ok ? '\u2713' : '\u2717'}</span>
            <span className="hp-auto-log-name">{s.step}</span>
            {typeof s.count === 'number' && <span className="hp-auto-log-sub">x{s.count}</span>}
            {s.file && <span className="hp-auto-log-sub">{s.file.split(/[\\/]/).pop()}</span>}
            {s.files && s.files.length > 0 && (
              <span className="hp-auto-log-sub">{s.files.map((f) => f.split(/[\\/]/).pop()).join(', ')}</span>
            )}
            {s.error && <span className="hp-auto-log-err">{s.error}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
})

const MeetingBriefPanel: React.FC<{
  brief: MeetingBrief
  reviewedActions: Set<number>
  onToggleActionReview: (actionIndex: number) => void
  onExport: () => void
  onClose: () => void
  onLocate: (timestampMs: number) => void
  hideActions?: boolean
}> = ({ brief, reviewedActions, onToggleActionReview, onExport, onClose, onLocate, hideActions }) => {
  const { t } = useTranslation()
  return (
    <div className="hp-brief">
      <div className="hp-brief-head">
        <div className="hp-brief-head-left">
          <span className="hp-summary-badge">{t('history.meeting_brief', '会议纪要')}</span>
          <span className="hp-brief-head-hint">{t('history.brief_panel_hint', '结构化摘要 · 决策 · 待办 · 风险')}</span>
        </div>
        <div className="hp-brief-head-right">
          <button type="button" className="hp-btn hp-btn--exp" onClick={onExport}>
            {t('history.export_brief_md', '导出 Markdown')}
          </button>
          <button
            type="button"
            className="hp-summary-close"
            aria-label={t('common.dismiss', '关闭')}
            onClick={onClose}
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </div>

      {brief.summary?.trim() && (
        <div className="hp-brief-summary">
          <h4 className="hp-brief-section-title">{t('history.brief_summary', '摘要')}</h4>
          <p className="hp-brief-summary-text">{brief.summary}</p>
        </div>
      )}

      <BriefSection
        title={t('history.brief_decisions', '决策')}
        items={brief.decisions}
        onLocate={onLocate}
      />
      {!hideActions && (
        <BriefSection
          title={t('history.actions_title', '待办')}
          items={brief.action_items}
          onLocate={onLocate}
          actionItems
          reviewedActions={reviewedActions}
          onToggleActionReview={onToggleActionReview}
        />
      )}
      <BriefSection
        title={t('history.brief_risks', '风险')}
        items={brief.risks}
        onLocate={onLocate}
      />
      <BriefSection
        title={t('history.brief_open_questions', '待澄清问题')}
        items={brief.open_questions}
        onLocate={onLocate}
      />
    </div>
  )
}

const BriefSection: React.FC<{
  title: string
  items?: MeetingBriefItem[]
  onLocate: (timestampMs: number) => void
  actionItems?: boolean
  reviewedActions?: Set<number>
  onToggleActionReview?: (actionIndex: number) => void
}> = ({ title, items = [], onLocate, actionItems = false, reviewedActions, onToggleActionReview }) => {
  const { t } = useTranslation()
  if (!items.length) return null
  return (
    <section className="hp-brief-section">
      <div className="hp-brief-section-bar">
        <h4 className="hp-brief-section-title">{title}</h4>
        <span className="hp-brief-count">{items.length}</span>
      </div>
      <ul className="hp-brief-list">
        {items.map((item, index) => {
          const timestampMs = item.timestamp_ms
          // Hide locate when model returns missing / garbage timestamps
          const hasLocate = isValidLocateMs(timestampMs)
          const reviewed = reviewedActions?.has(index) ?? false
          return (
            <li
              key={`${item.text}-${index}`}
              className={`hp-brief-item ${actionItems && reviewed ? 'is-reviewed' : ''}`}
            >
              <div className="hp-brief-item-main">
                <p className="hp-brief-item-text">{item.text}</p>
                {actionItems && (item.owner || item.due_date) && (
                  <div className="hp-brief-item-meta">
                    <span>{item.owner || t('history.unassigned', '未指定负责人')}</span>
                    <span className="hp-brief-dot" aria-hidden>·</span>
                    <span>{item.due_date || t('history.no_deadline', '无截止日期')}</span>
                  </div>
                )}
              </div>
              <div className="hp-brief-item-actions">
                {actionItems && onToggleActionReview && (
                  <label className="hp-brief-review">
                    <input
                      type="checkbox"
                      checked={reviewed}
                      onChange={() => onToggleActionReview(index)}
                    />
                    <span>{t('history.reviewed', '已处理')}</span>
                  </label>
                )}
                {hasLocate && (
                  <button
                    type="button"
                    className="hp-brief-locate"
                    onClick={() => onLocate(timestampMs)}
                    title={t('history.locate_in_transcript', '在字幕中定位')}
                  >
                    {t('history.locate_short', '定位字幕')}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
