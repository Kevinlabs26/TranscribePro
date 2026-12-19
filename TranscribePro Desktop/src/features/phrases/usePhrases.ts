import { useCallback, useEffect, useRef, useState } from 'react'
import { useIsAppBusy } from '../../shared/liveSessionStore'
import { PhraseApiError, phrasesApi } from './api'
import type { CategorySelection, PhraseCategory, PhraseDraft, PhraseItem, PhrasePlayMode } from './types'

const PHRASE_SYNC_CHANNEL = 'transcribepro-phrases'

function notifyPhraseSiblings(): void {
  try {
    if (typeof BroadcastChannel === 'undefined') return
    const ch = new BroadcastChannel(PHRASE_SYNC_CHANNEL)
    ch.postMessage('changed')
    ch.close()
  } catch { /* unsupported in non-browser tests */ }
}

export function usePhrases() {
  const [categories, setCategories] = useState<PhraseCategory[]>([])
  const [phrases, setPhrases] = useState<PhraseItem[]>([])
  const [loading, setLoading] = useState(true)
  const playRequest = useRef(0)
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [playingMode, setPlayingMode] = useState<PhrasePlayMode | null>(null)
  const [prewarmingIds, setPrewarmingIds] = useState<Set<number>>(new Set())
  const [prewarmProgress, setPrewarmProgress] = useState<{ done: number; total: number } | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<CategorySelection>('all')
  const [targetLangFilter, setTargetLangFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const isCallActive = useIsAppBusy()
  const isCallActiveRef = useRef(isCallActive)
  isCallActiveRef.current = isCallActive

  const reload = useCallback(async () => {
    try {
      const [catRes, phrRes] = await Promise.all([phrasesApi.listCategories(), phrasesApi.listPhrases()])
      setCategories(catRes.categories || [])
      setPhrases(phrRes.phrases || [])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void reload() }, [reload])

  useEffect(() => {
    const onWs = (event: Event) => {
      const detail = (event as CustomEvent<{ type?: string }>).detail
      if (detail?.type === 'phrases_changed') void reload()
    }
    const onFocus = () => { void reload() }
    window.addEventListener('transcribepro-ws', onWs)
    window.addEventListener('focus', onFocus)
    let ch: BroadcastChannel | null = null
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel(PHRASE_SYNC_CHANNEL)
        ch.onmessage = () => { void reload() }
      }
    } catch { ch = null }
    return () => {
      window.removeEventListener('transcribepro-ws', onWs)
      window.removeEventListener('focus', onFocus)
      ch?.close()
    }
  }, [reload])

  const stopPlayback = useCallback(async () => {
    playRequest.current++
    setPlayingId(null)
    setPlayingMode(null)
    await phrasesApi.stopPlayback().catch(() => {})
  }, [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && playingId !== null) void stopPlayback()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [playingId, stopPlayback])

  const markPhraseCached = useCallback((id: number) => {
    setPhrases((cur) => cur.map((item) => (item.id === id ? { ...item, audio_cached: true } : item)))
  }, [])

  const play = useCallback(async (id: number, mode: PhrasePlayMode, forceRefresh?: boolean) => {
    const request = ++playRequest.current
    setPlayingId(id)
    setPlayingMode(mode)
    try {
      const result = await phrasesApi.playPhrase(id, mode, undefined, forceRefresh)
      if (result.status === 'ok') markPhraseCached(id)
      if (mode === 'send' && result.status === 'ok') void reload()
    } finally {
      if (request === playRequest.current) {
        setPlayingId(null)
        setPlayingMode(null)
      }
    }
  }, [markPhraseCached, reload])

  const prewarmOne = useCallback(async (id: number) => {
    setPrewarmingIds((prev) => {
      const next = new Set(prev)
      next.add(id)
      return next
    })
    try {
      const res = await phrasesApi.prewarmPhrase(id)
      if (res.audio_cached) {
        markPhraseCached(id)
        notifyPhraseSiblings()
      }
      return res
    } finally {
      setPrewarmingIds((prev) => {
        if (!prev.has(id)) return prev
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }, [markPhraseCached])

  const prewarmAll = useCallback(async (items: PhraseItem[]) => {
    if (isCallActiveRef.current) return { total: 0, ok: 0, failed: 0, pausedForCall: true }
    const pending = items.filter((item) => !item.audio_cached)
    if (pending.length === 0) return { total: 0, ok: 0, failed: 0, pausedForCall: false }
    let ok = 0
    let failed = 0
    let pausedForCall = false
    setPrewarmProgress({ done: 0, total: pending.length })
    try {
      for (let idx = 0; idx < pending.length; idx += 1) {
        if (isCallActiveRef.current) {
          pausedForCall = true
          break
        }
        try {
          await prewarmOne(pending[idx].id)
          ok += 1
        } catch (err) {
          // Stop cleanly when a live call starts mid-batch or from another window.
          if (err instanceof PhraseApiError && (err.code === 'call_active' || err.status === 409)) {
            pausedForCall = true
            break
          }
          failed += 1
        }
        setPrewarmProgress({ done: idx + 1, total: pending.length })
      }
      return { total: pending.length, ok, failed, pausedForCall }
    } finally {
      setPrewarmProgress(null)
    }
  }, [prewarmOne])

  const syncReload = useCallback(async () => {
    notifyPhraseSiblings()
    await reload()
  }, [reload])

  const savePhrase = useCallback(async (draft: PhraseDraft) => {
    const saved = draft.id
      ? await phrasesApi.updatePhrase(draft.id, draft)
      : await phrasesApi.createPhrase(draft)
    await syncReload()
    // Skip background prewarm during live calls; popout mode is also guarded by backend 409.
    if (saved.phrase && !saved.phrase.audio_cached && !isCallActiveRef.current) {
      void prewarmOne(saved.phrase.id).catch(() => {})
    }
  }, [prewarmOne, syncReload])

  const removePhrase = useCallback(async (id: number) => {
    await phrasesApi.deletePhrase(id)
    await syncReload()
  }, [syncReload])

  const batchDeletePhrases = useCallback(async (ids: number[]) => {
    const res = await phrasesApi.batchDeletePhrases(ids)
    await syncReload()
    return res.deleted
  }, [syncReload])

  const batchMovePhrases = useCallback(async (ids: number[], categoryId: number | null) => {
    const res = await phrasesApi.batchUpdatePhrases(ids, { category_id: categoryId })
    await syncReload()
    return res.updated
  }, [syncReload])

  const batchSetFavorite = useCallback(async (ids: number[], favorite: boolean) => {
    const res = await phrasesApi.batchUpdatePhrases(ids, { favorite })
    await syncReload()
    return res.updated
  }, [syncReload])

  const toggleFavorite = useCallback(async (item: PhraseItem) => {
    await phrasesApi.updatePhrase(item.id, { favorite: !item.favorite })
    await syncReload()
  }, [syncReload])

  const addCategory = useCallback(async (name: string) => {
    const res = await phrasesApi.createCategory(name)
    await syncReload()
    return res.category
  }, [syncReload])

  const renameCategory = useCallback(async (id: number, name: string) => {
    await phrasesApi.renameCategory(id, name)
    await syncReload()
  }, [syncReload])

  const removeCategory = useCallback(async (id: number) => {
    await phrasesApi.deleteCategory(id)
    setSelectedCategory((cur) => (cur === id ? 'all' : cur))
    await syncReload()
  }, [syncReload])

  const movePhraseToCategory = useCallback(async (phraseId: number, categoryId: number | null) => {
    await phrasesApi.updatePhrase(phraseId, { category_id: categoryId })
    await syncReload()
  }, [syncReload])

  const pinPhraseFavorite = useCallback(async (phraseId: number) => {
    await phrasesApi.updatePhrase(phraseId, { favorite: true })
    await syncReload()
  }, [syncReload])

  const reorderPhrases = useCallback(async (orderedIds: number[], movedStep?: { id: number; step_group: string }) => {
    const rank = new Map(orderedIds.map((id, idx) => [id, idx]))
    setPhrases((cur) => {
      const next = cur.map((item) => (
        movedStep && item.id === movedStep.id ? { ...item, step_group: movedStep.step_group } : item
      ))
      return next.sort((a, b) => (rank.get(a.id) ?? 999999) - (rank.get(b.id) ?? 999999))
    })
    if (movedStep) {
      await phrasesApi.updatePhrase(movedStep.id, { step_group: movedStep.step_group })
    }
    await phrasesApi.reorderPhrases(orderedIds)
    await syncReload()
  }, [syncReload])

  const reorderCategories = useCallback(async (orderedIds: number[]) => {
    const rank = new Map(orderedIds.map((id, idx) => [id, idx]))
    setCategories((cur) => [...cur].sort((a, b) => (rank.get(a.id) ?? 999999) - (rank.get(b.id) ?? 999999)))
    await phrasesApi.reorderCategories(orderedIds)
    await syncReload()
  }, [syncReload])

  return {
    categories, phrases, loading, playingId, playingMode, isCallActive,
    prewarmingIds, prewarmProgress, prewarmAll,
    selectedCategory, setSelectedCategory,
    targetLangFilter, setTargetLangFilter,
    searchQuery, setSearchQuery,
    reload, play, stopPlayback, savePhrase, removePhrase, toggleFavorite,
    batchDeletePhrases, batchMovePhrases, batchSetFavorite,
    addCategory, renameCategory, removeCategory,
    movePhraseToCategory, pinPhraseFavorite, reorderPhrases, reorderCategories,
  }
}
