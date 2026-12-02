/**
 * TranscribePro Desktop — Recordings library
 * Sticky player + race-safe playback (no flash / blank UI).
 */

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api/client'
import type { RecordingInfo } from '../types'
import { MicEmptyIcon, PlayIcon, PauseIcon, DownloadIcon, TrashIcon, CloseIcon, LoaderIcon, StarIcon } from '../components/Icons'
import { EmptyState } from '../components/EmptyState'
import { useTranslation } from '../i18n'
import { useFeedback } from '../components/AppFeedback'
import {
  RecordingPlayer,
  extractPeaksFromWavPcm,
} from '../shared/recordingAudio'

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

function parseWhen(rec: RecordingInfo): Date | null {
  const when = rec.created_at ? new Date(rec.created_at) : null
  if (when && !Number.isNaN(when.getTime())) return when
  const stem = (rec.filename || '').replace(/\.wav$/i, '')
  const parts = stem.split('_')
  if (parts.length >= 3) {
    const d = parts[1] || ''
    const t = (parts[2] || '').slice(0, 6)
    if (/^\d{8}$/.test(d) && /^\d{6}/.test(t)) {
      return new Date(
        Number(d.slice(0, 4)),
        Number(d.slice(4, 6)) - 1,
        Number(d.slice(6, 8)),
        Number(t.slice(0, 2)),
        Number(t.slice(2, 4)),
        Number(t.slice(4, 6)),
      )
    }
  }
  return null
}

function dayKey(d: Date | null): string {
  if (!d || Number.isNaN(d.getTime())) return 'unknown'
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function isSendType(type: string) {
  return type === 'send' || type === 'translated'
}

/** Decode WAV/blob → normalized peak bars for waveform UI (0..1). */
async function extractPeaks(data: ArrayBuffer, barCount = 96): Promise<number[]> {
  const pcm = extractPeaksFromWavPcm(data, barCount)
  if (pcm.length) return pcm
  const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
  if (!AudioCtx) return []
  const ctx = new AudioCtx()
  try {
    const audioBuffer = await ctx.decodeAudioData(data.slice(0))
    const channel = audioBuffer.numberOfChannels > 0 ? audioBuffer.getChannelData(0) : null
    if (!channel || channel.length === 0) return []
    const block = Math.max(1, Math.floor(channel.length / barCount))
    const peaks: number[] = []
    for (let i = 0; i < barCount; i++) {
      const start = i * block
      let peak = 0
      const end = Math.min(channel.length, start + block)
      for (let j = start; j < end; j++) {
        const v = Math.abs(channel[j])
        if (v > peak) peak = v
      }
      peaks.push(peak)
    }
    const max = Math.max(...peaks, 0.02)
    return peaks.map((p) => Math.max(0.05, Math.pow(p / max, 0.85)))
  } catch {
    return []
  } finally {
    try { void ctx.close() } catch { /* ignore */ }
  }
}

/** Decorative fallback when decode fails — sparse, speech-like envelope */
function syntheticPeaks(seed: string, n = 96): number[] {
  let h = 0
  for (let i = 0; i < seed.length; i++) h = (h * 33 + seed.charCodeAt(i)) >>> 0
  return Array.from({ length: n }, (_, i) => {
    const envelope = 0.35 + 0.55 * Math.sin((i / n) * Math.PI) // louder mid, soft ends
    const a = Math.abs(Math.sin((i + (h % 17)) * 0.55))
    const b = Math.abs(Math.sin((i * 0.19) + (h % 9)))
    const noise = ((h >> (i % 8)) & 3) * 0.04
    return Math.max(0.06, Math.min(1, envelope * (0.25 + a * 0.55 + b * 0.2) + noise))
  })
}

/** Map fetch/audio errors → user-facing copy (401 / 404 / decode / network). */
function mapPlayError(
  err: unknown,
  t: (key: string, fallback: string, vars?: Record<string, string | number>) => string,
): string {
  const anyErr = err as { message?: string; status?: number; code?: string; name?: string } | null
  const msg = String(anyErr?.message || err || '')
  const status = anyErr?.status
  const code = anyErr?.code || ''
  if (code === 'auth' || status === 401 || status === 403 || /\b401\b|\b403\b|unauthorized|token/i.test(msg)) {
    return t(
      'recordings.play_auth',
      'Auth failed (401). Daemon may have restarted — click Retry, or restart the app.',
    )
  }
  if (code === 'not_found' || status === 404 || /\b404\b|not found/i.test(msg)) {
    return t('recordings.play_not_found', 'Recording not found. It may have been deleted or moved.')
  }
  if (code === 'network' || /failed to fetch|networkerror|network error|load failed/i.test(msg)) {
    return t(
      'recordings.play_network',
      'Cannot reach the local engine. Is the daemon running? Click Retry after it reconnects.',
    )
  }
  if (/empty|unreadable|decode|MEDIA_ERR|not supported|format/i.test(msg)) {
    return t('recordings.play_decode', 'Could not decode this file. It may be corrupt or incomplete.')
  }
  if (msg.trim()) return msg
  return t('recordings.play_failed', 'Playback failed')
}

export const RecordingsPage: React.FC = () => {
  const { t, locale } = useTranslation()
  const { confirm, toast } = useFeedback()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [recordings, setRecordings] = useState<RecordingInfo[]>([])
  const [editingTitle, setEditingTitle] = useState<string | null>(null)
  const [savingTitle, setSavingTitle] = useState(false)
  const [loading, setLoading] = useState(true)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [playError, setPlayError] = useState('')
  const [retryFilename, setRetryFilename] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [peaks, setPeaks] = useState<number[]>([])
  const [filter, setFilter] = useState<'all' | 'receive' | 'send' | 'favorites'>('all')
  const favoritesOnly = filter === 'favorites'
  const [savingFavorite, setSavingFavorite] = useState(false)
  const [search, setSearch] = useState(() => searchParams.get('session') || '')
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  /** session_id → friendly name from history (best-effort) */
  const [sessionNames, setSessionNames] = useState<Map<string, string>>(new Map())
  const [sessionIdsKnown, setSessionIdsKnown] = useState<Set<string> | null>(null)

  // Shared player (same path as History) — HTMLAudio + WebAudio PCM fallback
  const playerRef = useRef<RecordingPlayer | null>(null)
  const requestIdRef = useRef(0)
  const peaksCacheRef = useRef<Map<string, number[]>>(new Map())
  const playFileRef = useRef<(filename: string) => Promise<void>>(async () => {})
  const activeIdRef = useRef<string | null>(null)
  const activeRecordingRef = useRef<RecordingInfo | null>(null)
  const deepLinkPlayedRef = useRef(false)
  const loadRequestRef = useRef(0)

  const getPlayer = useCallback(() => {
    if (!playerRef.current) {
      const p = new RecordingPlayer()
      p.setCallbacks({
        onTimeMs: (ms) => setCurrentTime(ms / 1000),
        onDurationMs: (ms) => setDuration(ms / 1000),
        onPlayingChange: (playing) => {
          setIsPlaying(playing)
          if (playing) {
            setIsBuffering(false)
            setPlayError('')
          }
        },
        onEnded: () => {
          setIsPlaying(false)
          setCurrentTime(0)
        },
      })
      playerRef.current = p
    }
    return playerRef.current
  }, [])

  const hardStop = useCallback(() => {
    requestIdRef.current += 1
    playerRef.current?.stop(true)
    setActiveId(null)
    activeIdRef.current = null
    activeRecordingRef.current = null
    setIsPlaying(false)
    setIsBuffering(false)
    setCurrentTime(0)
    setDuration(0)
    setPeaks([])
  }, [])

  useEffect(() => {
    getPlayer()
    return () => {
      requestIdRef.current += 1
      playerRef.current?.dispose()
      playerRef.current = null
    }
  }, [getPlayer])

  const load = useCallback(async () => {
    const requestId = ++loadRequestRef.current
    setLoading(true)
    try {
      const items = await api.getRecordings(favoritesOnly ? 500 : 200, undefined, favoritesOnly)
      if (requestId === loadRequestRef.current) setRecordings(items)
    } catch {
      if (requestId === loadRequestRef.current) {
        setRecordings([])
        if (favoritesOnly) toast(t('recordings.favorites_load_failed', 'Could not load favorites.'), 'error')
      }
    } finally {
      if (requestId === loadRequestRef.current) setLoading(false)
    }
  }, [favoritesOnly, toast, t])

  useEffect(() => {
    void load()
    return () => { loadRequestRef.current += 1 }
  }, [load])

  // Deep-link from post-session hub: /recordings?session=…
  useEffect(() => {
    const sid = searchParams.get('session')
    if (sid) {
      setFilter('all')
      setSearch(sid)
      deepLinkPlayedRef.current = false
    }
  }, [searchParams])

  const openRecordingsFolder = async () => {
    try {
      const { path, exists } = await api.getRecordingsDir()
      if (!path || !exists) {
        setNotice(t('recordings.folder_missing', 'Recordings folder not found yet.'))
        return
      }
      if (window.electronAPI?.openPath) {
        const res = await window.electronAPI.openPath(path)
        if (res && res.ok === false) {
          setNotice(t('recordings.folder_open_failed', 'Could not open folder: {path}', { path }))
        }
      } else {
        setNotice(path)
      }
    } catch (err: any) {
      setNotice(err?.message || t('recordings.folder_open_failed', 'Could not open folder'))
    }
  }

  // Best-effort session names for "View session" labels
  useEffect(() => {
    let cancelled = false
    void api.getHistory(1500).then((entries) => {
      if (cancelled) return
      const names = new Map<string, string>()
      const ids = new Set<string>()
      for (const e of entries || []) {
        const sid = (e as any).session_id as string | undefined
        if (!sid) continue
        ids.add(sid)
        const name = String((e as any).session_name || '').trim()
        if (name && !names.has(sid)) names.set(sid, name)
      }
      setSessionNames(names)
      setSessionIdsKnown(ids)
    }).catch(() => {
      if (!cancelled) setSessionIdsKnown(null)
    })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    activeIdRef.current = activeId
  }, [activeId])

  const playFile = async (filename: string) => {
    setPlayError('')
    setRetryFilename(null)
    setNotice('')
    const player = getPlayer()
    const reqId = ++requestIdRef.current

    // Same track → toggle pause/resume
    if (activeIdRef.current === filename && player.currentFilename === filename) {
      try {
        if (player.isPlaying()) player.pause()
        else await player.play()
      } catch (err: any) {
        setPlayError(mapPlayError(err, t))
        setRetryFilename(filename)
      }
      return
    }

    setActiveId(filename)
    activeIdRef.current = filename
    setIsPlaying(false)
    setIsBuffering(true)
    setCurrentTime(0)
    const listed = recordings.find((r) => r.filename === filename)
    if (listed) activeRecordingRef.current = listed
    setDuration(listed?.duration || 0)
    const cached = peaksCacheRef.current.get(filename)
    setPeaks(cached && cached.length ? cached : syntheticPeaks(filename))

    try {
      const result = await player.load(filename, { autoplay: true })
      if (reqId !== requestIdRef.current) return
      if (result.durationSec > 0) setDuration(result.durationSec)
      const raw = result.rawBuf || player.getLastRawBuffer()
      if (raw && !peaksCacheRef.current.has(filename)) {
        const real = await extractPeaks(raw, 96)
        if (reqId !== requestIdRef.current) return
        if (real.length) {
          peaksCacheRef.current.set(filename, real)
          setPeaks(real)
        }
      }
      setIsPlaying(true)
      setIsBuffering(false)
      setPlayError('')
      setRetryFilename(null)
    } catch (err: any) {
      if (reqId !== requestIdRef.current) return
      setPlayError(mapPlayError(err, t))
      setRetryFilename(filename)
      setIsPlaying(false)
      setIsBuffering(false)
    }
  }

  playFileRef.current = playFile

  // Space = play/pause current track (when not typing)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.key !== ' ') return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'BUTTON') return
      if ((e.target as HTMLElement | null)?.isContentEditable) return
      const id = activeIdRef.current
      if (!id) return
      e.preventDefault()
      void playFileRef.current(id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const seek = (ratio: number) => {
    const player = playerRef.current
    if (!player || !player.currentFilename) return
    const dur = player.getDurationSec()
    if (!Number.isFinite(dur) || dur <= 0) return
    const next = Math.max(0, Math.min(dur, ratio * dur))
    const playing = player.isPlaying()
    void player.seekMs(next * 1000, { play: playing }).then(() => {
      setCurrentTime(next)
    }).catch(() => {
      setCurrentTime(next)
    })
  }

  const handleDelete = async (filename: string) => {
    const ok = await confirm({
      title: t('recordings.delete', 'Delete'),
      message: t('recordings.confirm_delete', 'Confirm delete this recording?'),
      danger: true,
      confirmLabel: t('recordings.delete', 'Delete'),
    })
    if (!ok) return
    if (activeId === filename) hardStop()
    try {
      await api.deleteRecording(filename)
      setRecordings((prev) => prev.filter((r) => r.filename !== filename))
      setSelected((prev) => {
        const next = new Set(prev)
        next.delete(filename)
        return next
      })
      toast(t('recordings.msg_deleted', 'Recording deleted'), 'success')
    } catch (exc: any) {
      const detail = String(exc?.message || exc || 'unknown error')
      toast(
        t('recordings.msg_delete_failed', 'Delete failed: {msg}', { msg: detail }),
        'error',
      )
    }
  }

  const saveDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleDownload = async (filename: string) => {
    try {
      saveDownload(await api.fetchRecordingBlob(filename), filename)
    } catch (error) {
      toast(mapPlayError(error, t), 'error')
    }
  }

  const toggleFavorite = async (rec: RecordingInfo) => {
    setSavingFavorite(true)
    try {
      const { favorite } = await api.setRecordingFavorite(rec.filename, !rec.favorite)
      setRecordings((current) => favoritesOnly && !favorite
        ? current.filter((item) => item.filename !== rec.filename)
        : current.map((item) => item.filename === rec.filename ? { ...item, favorite } : item))
    } catch {
      toast(t('recordings.favorite_save_failed', 'Could not save favorite.'), 'error')
    } finally {
      setSavingFavorite(false)
    }
  }

  const toggleSelect = (filename: string) => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(filename)) next.delete(filename)
      else next.add(filename)
      return next
    })
  }

  const deleteSelected = async () => {
    if (!selected.size) return
    const ok = await confirm({
      title: t('recordings.delete_selected', 'Delete selected'),
      message: t('recordings.confirm_delete_n', 'Delete {n} recordings?', { n: selected.size }),
      danger: true,
      confirmLabel: t('recordings.delete', 'Delete'),
    })
    if (!ok) return
    const names = Array.from(selected)
    if (activeId && selected.has(activeId)) hardStop()
    const failed: string[] = []
    for (const name of names) {
      try {
        await api.deleteRecording(name)
      } catch (exc: any) {
        failed.push(`${name}: ${String(exc?.message || exc || 'unknown error')}`)
      }
    }
    // Optimistic UI: remove the ones that succeeded. Re-fetch in the
    // background so the page reflects reality even if the daemon
    // disagreed with our optimistic update.
    setRecordings((prev) => prev.filter((r) => !selected.has(r.filename)))
    setSelected(new Set())
    setSelectMode(false)
    if (failed.length === 0) {
      toast(
        t('recordings.msg_deleted_n', 'Deleted {n} recordings', { n: names.length }),
        'success',
      )
    } else if (failed.length < names.length) {
      toast(
        t(
          'recordings.msg_deleted_partial',
          'Deleted {ok} of {n} ({fail} failed)',
          { ok: names.length - failed.length, n: names.length, fail: failed.length },
        ),
        'error',
      )
    } else {
      toast(
        t('recordings.msg_delete_failed_all', 'Delete failed for all recordings'),
        'error',
      )
    }
  }

  const downloadSelected = async () => {
    if (!selected.size) return
    try {
      const names = Array.from(selected)
      if (names.length === 1) {
        await handleDownload(names[0])
        return
      }
      toast(t('recordings.zip_working', 'Preparing zip…'), 'info')
      const { blob, filename } = await api.zipRecordings(names)
      saveDownload(blob, filename)
      toast(t('recordings.zip_done', 'Downloaded {n} files as zip', { n: names.length }), 'success')
    } catch (err: any) {
      toast(err?.message || t('recordings.zip_failed', 'Batch download failed'), 'error')
    }
  }

  const openHistory = (sessionId?: string) => {
    setNotice('')
    if (!sessionId) {
      navigate('/history')
      return
    }
    if (sessionIdsKnown && !sessionIdsKnown.has(sessionId)) {
      setNotice(
        t(
          'recordings.session_missing',
          'Linked session not found in history (it may have been cleared). Opening History anyway.',
        ),
      )
    }
    navigate(`/history?session=${encodeURIComponent(sessionId)}`)
  }

  const typeLabel = (type: string) =>
    isSendType(type)
      ? t('recordings.type_send', 'Microphone / Send')
      : t('recordings.type_receive', 'System / Receive')

  const dayPartFor = (when: Date | null): string => {
    if (!when || Number.isNaN(when.getTime())) return t('recordings.unknown_date', 'Unknown date')
    const today = new Date()
    if (
      when.getFullYear() === today.getFullYear() &&
      when.getMonth() === today.getMonth() &&
      when.getDate() === today.getDate()
    ) return t('recordings.today', 'Today')
    const yday = new Date(today)
    yday.setDate(today.getDate() - 1)
    if (
      when.getFullYear() === yday.getFullYear() &&
      when.getMonth() === yday.getMonth() &&
      when.getDate() === yday.getDate()
    ) return t('recordings.yesterday', 'Yesterday')
    return when.toLocaleDateString(locale === 'zh' ? 'zh-CN' : undefined, {
      month: 'short',
      day: 'numeric',
      weekday: 'short',
    })
  }

  const dateTitle = (rec: RecordingInfo) => {
    const when = parseWhen(rec)
    if (when && !Number.isNaN(when.getTime())) {
      const time = when.toLocaleTimeString(locale === 'zh' ? 'zh-CN' : undefined, {
        hour: '2-digit',
        minute: '2-digit',
      })
      return `${dayPartFor(when)} ${time}`
    }
    return isSendType(rec.recording_type)
      ? t('recordings.kind_mic', 'Mic session')
      : t('recordings.kind_system', 'System audio')
  }

  const titleFor = (rec: RecordingInfo) => rec.display_name || dateTitle(rec)

  const saveRecordingTitle = async (rec: RecordingInfo, value: string) => {
    setEditingTitle(null)
    if (value === titleFor(rec) || value.trim() === (rec.display_name || '')) return
    setSavingTitle(true)
    try {
      const { display_name } = await api.renameRecording(rec.filename, value.trim())
      setRecordings(current => current.map(item => item.filename === rec.filename
        ? { ...item, display_name }
        : item))
    } catch {
      toast(t('recordings.rename_failed'), 'error')
    } finally {
      setSavingTitle(false)
    }
  }

  const metaLine = (rec: RecordingInfo) => {
    const parts = [
      formatDuration(rec.duration),
      formatSize(rec.size_bytes),
      typeLabel(rec.recording_type),
    ]
    if (rec.display_name) parts.unshift(dateTitle(rec))
    return parts.join(' · ')
  }

  const sessionLabel = (sessionId?: string) => {
    if (!sessionId) return ''
    const name = sessionNames.get(sessionId)
    if (name) return name
    // Short id fallback
    return sessionId.length > 18 ? `${sessionId.slice(0, 10)}…` : sessionId
  }

  const dateLabel = (rec: RecordingInfo) => dayPartFor(parseWhen(rec))

  const filtered = useMemo(() => {
    return recordings.filter((r) => {
      if (filter === 'receive' && isSendType(r.recording_type)) return false
      if (filter === 'send' && !isSendType(r.recording_type)) return false
      if (favoritesOnly && !r.favorite) return false
      if (search) {
        const q = search.toLowerCase()
        if (!`${r.display_name || ''} ${r.filename} ${r.session_id || ''} ${r.recording_type}`.toLowerCase().includes(q)) return false
      }
      return true
    })
  }, [recordings, filter, favoritesOnly, search])

  const groups = useMemo(() => {
    const map = new Map<string, RecordingInfo[]>()
    for (const rec of filtered) {
      const key = dayKey(parseWhen(rec))
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(rec)
    }
    return Array.from(map.entries())
  }, [filtered])

  // Auto-play first match when arriving from session hub
  useEffect(() => {
    if (loading || deepLinkPlayedRef.current) return
    const sid = searchParams.get('session')
    if (!sid || !filtered.length) return
    const firstOk = filtered.find((r) => !r.suspect && r.duration > 0) || filtered[0]
    if (!firstOk) return
    deepLinkPlayedRef.current = true
    void playFileRef.current(firstOk.filename)
  }, [loading, filtered, searchParams])

  const totalSize = useMemo(
    () => recordings.reduce((sum, r) => sum + (r.size_bytes || 0), 0),
    [recordings],
  )

  const activeRec = useMemo(
    () => recordings.find((r) => r.filename === activeId)
      || (activeRecordingRef.current?.filename === activeId ? activeRecordingRef.current : null),
    [recordings, activeId],
  )

  const prog = duration > 0 ? currentTime / duration : 0

  if (loading) {
    return (
      <div className="rec-page">
        <div className="rec-loading">
          <div className="sp-spinner" />
          <span>{t('recordings.loading', 'Loading recordings...')}</span>
        </div>
      </div>
    )
  }

  return (
    <div className={`rec-page ${activeId ? 'has-player' : ''}`}>
      <header className="rec-hero">
        <div className="rec-hero-text">
          <p className="rec-kicker">{t('recordings.library', 'Library')}</p>
          <h1 className="rec-title">{t('recordings.title', 'Recordings')}</h1>
          <p className="rec-subtitle">
            {recordings.length === 0
              ? t('recordings.subtitle_empty', 'Captured audio from live sessions appears here.')
              : t('recordings.subtitle_stats', '{count} files · {size} on disk', {
                  count: recordings.length,
                  size: formatSize(totalSize),
                })}
          </p>
        </div>
        <div className="rec-hero-actions">
          <button
            type="button"
            className={`rec-ghost-btn ${selectMode ? 'is-on' : ''}`}
            onClick={() => {
              setSelectMode((v) => !v)
              setSelected(new Set())
            }}
          >
            {selectMode ? t('recordings.select_done', 'Done') : t('recordings.select', 'Select')}
          </button>
          <button type="button" className="rec-ghost-btn" disabled={savingFavorite} onClick={() => void load()}>
            {t('recordings.refresh', 'Refresh')}
          </button>
          <button type="button" className="rec-ghost-btn" onClick={() => void openRecordingsFolder()}>
            {t('recordings.open_folder', 'Open folder')}
          </button>
          {recordings.length > 0 && !selectMode && !favoritesOnly && (
            <button
              type="button"
              className="rec-ghost-btn rec-ghost-btn--danger"
              onClick={async () => {
                const ok = await confirm({
                  title: t('recordings.clear_all', 'Clear all'),
                  message: t('recordings.confirm_clear', 'Clear all recordings?'),
                  danger: true,
                  confirmLabel: t('recordings.clear_all', 'Clear all'),
                })
                if (!ok) return
                hardStop()
                for (const r of recordings) await api.deleteRecording(r.filename)
                setRecordings([])
              }}
            >
              {t('recordings.clear_all', 'Clear all')}
            </button>
          )}
        </div>
      </header>

      {playError && (
        <div className="rec-error" role="alert">
          <span className="rec-error-text">{playError}</span>
          <div className="rec-error-actions">
            {retryFilename && (
              <button
                type="button"
                className="rec-error-retry"
                onClick={() => void playFile(retryFilename)}
              >
                {t('recordings.retry', 'Retry')}
              </button>
            )}
            <button
              type="button"
              className="rec-error-dismiss"
              aria-label={t('recordings.dismiss', 'Dismiss')}
              onClick={() => {
                setPlayError('')
                setRetryFilename(null)
              }}
            >
              <CloseIcon size={12} />
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div className="rec-notice" role="status">
          <span>{notice}</span>
          <button type="button" aria-label={t('common.dismiss', 'Dismiss')} onClick={() => setNotice('')}>
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {selectMode && (
        <div className="rec-bulk">
          <label className="rec-bulk-check">
            <input
              type="checkbox"
              checked={filtered.length > 0 && filtered.every((r) => selected.has(r.filename))}
              onChange={(e) => {
                if (e.target.checked) setSelected(new Set(filtered.map((r) => r.filename)))
                else setSelected(new Set())
              }}
            />
            {t('recordings.select_all', 'Select all visible')} ({selected.size})
          </label>
          <button
            type="button"
            className="rec-ghost-btn"
            disabled={!selected.size}
            onClick={() => void downloadSelected()}
          >
            {t('recordings.download_selected', 'Download selected')}
          </button>
          <button
            type="button"
            className="rec-ghost-btn rec-ghost-btn--danger"
            disabled={!selected.size}
            onClick={() => void deleteSelected()}
          >
            {t('recordings.delete_selected', 'Delete selected')}
          </button>
        </div>
      )}

      <div className="rec-bar">
        <div className="rec-segment">
          {([
            ['all', t('recordings.filter_all', 'All')],
            ['receive', t('recordings.filter_receive', 'Receive')],
            ['send', t('recordings.filter_send', 'Send')],
            ['favorites', t('recordings.filter_favorites', 'Favorites')],
          ] as const).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className={`rec-seg ${filter === value ? 'is-on' : ''}`}
              aria-pressed={filter === value}
              disabled={savingFavorite}
              onClick={() => {
                if (filter === value) return
                setSelected(new Set())
                setFilter(value)
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="rec-search-wrap">
          <span className="rec-search-ico" aria-hidden>⌕</span>
          <input
            className="rec-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('recordings.search', 'Search filename or session…')}
          />
        </label>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          className="rec-empty-wrap"
          icon={favoritesOnly ? <StarIcon size={28} /> : <MicEmptyIcon size={28} />}
          title={!search && favoritesOnly
            ? t('recordings.empty_favorites', 'No favorite recordings yet')
            : search || filter !== 'all'
              ? t('recordings.empty_filter', 'No recordings match')
              : t('recordings.empty_title', 'No recordings yet')}
          hint={!search && (favoritesOnly
            ? t('recordings.favorites_hint', 'Select the star next to a recording to save it here.')
            : t('recordings.empty_hint', 'Turn on auto-record, start a console session, then come back here.')) || undefined}
          action={
            !search && filter === 'all' ? (
              <button type="button" className="empty-start-btn" onClick={() => navigate('/')}>
                {t('recordings.go_console', 'Go to Console')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="rec-stream">
          {groups.map(([day, items]) => (
            <section key={day} className="rec-section">
              <div className="rec-section-head">
                <h2>{day === 'unknown' ? t('recordings.unknown_date', 'Unknown date') : dateLabel(items[0])}</h2>
                <span>{items.length}</span>
              </div>
              <ul className="rec-tracklist">
                {items.map((rec) => {
                  const active = activeId === rec.filename
                  const send = isSendType(rec.recording_type)
                  const checked = selected.has(rec.filename)
                  return (
                    <li
                      key={rec.filename}
                      className={`rec-track ${active ? 'is-active' : ''} ${active && isPlaying ? 'is-playing' : ''} ${send ? 'is-send' : 'is-recv'} ${checked ? 'is-checked' : ''}`}
                      title={rec.filename}
                      onDoubleClick={(e) => {
                        if (selectMode) return
                        const target = e.target as HTMLElement
                        if (target.closest('button, a, input, label')) return
                        void playFile(rec.filename)
                      }}
                    >
                      {selectMode ? (
                        <label className="rec-check">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelect(rec.filename)}
                          />
                        </label>
                      ) : (
                        <button
                          type="button"
                          className={`rec-cover ${active ? 'is-active' : ''}`}
                          onClick={() => void playFile(rec.filename)}
                          aria-label={active && isPlaying ? t('recordings.pause', 'Pause') : t('recordings.play', 'Play')}
                        >
                          <span className="rec-cover-glyph">
                            {active && isBuffering
                              ? <LoaderIcon size={14} />
                              : active && isPlaying
                                ? <PauseIcon size={14} />
                                : <PlayIcon size={14} />}
                          </span>
                        </button>
                      )}

                      <div className="rec-track-mid">
                        <div className="rec-track-top">
                          <div className="rec-track-titles">
                            <strong>
                              {selectMode ? titleFor(rec) : editingTitle === rec.filename ? (
                                <input
                                  className="rec-track-name-input"
                                  aria-label={t('history.rename')}
                                  maxLength={120}
                                  defaultValue={titleFor(rec)}
                                  autoFocus
                                  onFocus={(event) => event.currentTarget.select()}
                                  onBlur={(event) => void saveRecordingTitle(rec, event.currentTarget.value)}
                                  onKeyDown={(event) => {
                                    if (event.nativeEvent.isComposing || event.keyCode === 229) return
                                    if (event.key === 'Enter') {
                                      event.preventDefault()
                                      void saveRecordingTitle(rec, event.currentTarget.value)
                                    }
                                    if (event.key === 'Escape') setEditingTitle(null)
                                  }}
                                />
                              ) : (
                                <button
                                  type="button"
                                  className="rec-track-name"
                                  title={t('history.rename')}
                                  aria-label={`${t('history.rename')} ${titleFor(rec)}`}
                                  disabled={savingTitle}
                                  onClick={() => setEditingTitle(rec.filename)}
                                >{titleFor(rec)}</button>
                              )}
                            </strong>
                            <span className={`rec-pill ${send ? 'send' : 'recv'}`}>{typeLabel(rec.recording_type)}</span>
                            {active && (
                              <span className="rec-now">
                                {isBuffering
                                  ? t('recordings.loading_play', 'Loading…')
                                  : isPlaying
                                    ? t('recordings.now_playing', 'Now playing')
                                    : t('recordings.paused', 'Paused')}
                              </span>
                            )}
                            {(rec.suspect || rec.duration <= 0.05 || (rec.size_bytes || 0) < 44) && (
                              <span className="rec-pill rec-pill--warn" title={t('recordings.suspect_hint', 'Empty or possibly corrupt')}>
                                {t('recordings.suspect', '0s / bad')}
                              </span>
                            )}
                          </div>
                          <span className="rec-dur">{formatDuration(rec.duration)}</span>
                        </div>
                        <div className="rec-track-meta">
                          <span>{metaLine(rec)}</span>
                          {rec.session_id ? (
                            <button
                              type="button"
                              className="rec-session"
                              title={rec.session_id}
                              onClick={(e) => {
                                e.stopPropagation()
                                openHistory(rec.session_id)
                              }}
                            >
                              {t('recordings.open_session', 'View session')}
                              {sessionNames.get(rec.session_id)
                                ? ` · ${sessionLabel(rec.session_id)}`
                                : ''}
                            </button>
                          ) : (
                            <span className="rec-session-muted">{t('recordings.no_session', 'No linked session')}</span>
                          )}
                        </div>
                      </div>

                      {!selectMode && (
                        <div className="rec-track-actions">
                          <button
                            type="button"
                            className={`rec-icon-btn ${rec.favorite ? 'rec-icon-btn--favorite' : ''}`}
                            title={rec.favorite ? t('recordings.remove_favorite', 'Remove from favorites') : t('recordings.add_favorite', 'Add to favorites')}
                            aria-label={t('recordings.favorite', 'Favorite')}
                            aria-pressed={Boolean(rec.favorite)}
                            disabled={savingFavorite}
                            onClick={() => void toggleFavorite(rec)}
                          >
                            <StarIcon size={14} />
                          </button>
                          <button type="button" className="rec-icon-btn" title={t('recordings.download', 'Download')} aria-label={t('recordings.download', 'Download')} onClick={() => void handleDownload(rec.filename)}>
                            <DownloadIcon size={14} />
                          </button>
                          <button type="button" className="rec-icon-btn rec-icon-btn--danger" title={t('recordings.delete', 'Delete')} aria-label={t('recordings.delete', 'Delete')} onClick={() => void handleDelete(rec.filename)}>
                            <TrashIcon size={14} />
                          </button>
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}

      {/* Floating dock — high contrast, fixed to viewport bottom */}
      {activeRec && (
        <div className={`rec-sticky-player ${isSendType(activeRec.recording_type) ? 'is-send' : ''}`}>
          <button
            type="button"
            className="rec-cover rec-cover--sm"
            onClick={() => void playFile(activeRec.filename)}
            aria-label={isPlaying ? t('recordings.pause', 'Pause') : t('recordings.play', 'Play')}
          >
            <span className="rec-cover-glyph">
              {isBuffering ? <LoaderIcon size={14} /> : isPlaying ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
            </span>
          </button>
          <div className="rec-sticky-mid">
            <div className="rec-sticky-label">
              {isBuffering
                ? t('recordings.loading_play', 'Loading…')
                : isPlaying
                  ? t('recordings.now_playing', 'Now playing')
                  : t('recordings.paused', 'Paused')}
            </div>
            <div className="rec-sticky-title">{titleFor(activeRec)}</div>
            <div className="rec-sticky-progress">
              <span>{formatClock(currentTime)}</span>
              <div
                className="rec-wave"
                role="slider"
                tabIndex={0}
                aria-label={t('recordings.seek', 'Seek')}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(Math.max(0, Math.min(1, prog)) * 100)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect()
                  seek((e.clientX - rect.left) / Math.max(1, rect.width))
                }}
                onKeyDown={(e) => {
                  if (e.key === 'ArrowRight') seek(Math.min(1, prog + 0.03))
                  if (e.key === 'ArrowLeft') seek(Math.max(0, prog - 0.03))
                }}
              >
                <div className="rec-wave-bars" aria-hidden>
                  {(peaks.length ? peaks : syntheticPeaks(activeRec.filename)).map((p, i) => {
                    const played = i / Math.max(1, (peaks.length || 72) - 1) <= prog
                    return (
                      <i
                        key={i}
                        className={played ? 'is-played' : ''}
                        style={{ height: `${Math.round(18 + p * 82)}%` }}
                      />
                    )
                  })}
                </div>
                <div className="rec-wave-playhead" style={{ left: `${Math.max(0, Math.min(100, prog * 100))}%` }} />
              </div>
              <span>{formatClock(duration || activeRec.duration)}</span>
            </div>
          </div>
          <button type="button" className="rec-sticky-stop" onClick={hardStop}>
            {t('recordings.stop', 'Stop')}
          </button>
        </div>
      )}
    </div>
  )
}
