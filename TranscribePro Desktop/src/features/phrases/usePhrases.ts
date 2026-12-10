import { useCallback, useEffect, useState } from 'react'
import { phrasesApi } from './api'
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
  const [playingId, setPlayingId] = useState<number | null>(null)
  const [playingMode, setPlayingMode] = useState<PhrasePlayMode | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<CategorySelection>('all')
  const [targetLangFilter, setTargetLangFilter] = useState('')
  const [searchQuery, setSearchQuery] = useState('')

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

  const play = useCallback(async (id: number, mode: PhrasePlayMode, forceRefresh?: boolean) => {
    setPlayingId(id)
    setPlayingMode(mode)
    try {
      await phrasesApi.playPhrase(id, mode, undefined, forceRefresh)
      if (mode === 'send') void reload()
    } finally {
      setPlayingId((cur) => (cur === id ? null : cur))
      setPlayingMode((cur) => (cur === mode ? null : cur))
    }
  }, [reload])

  const syncReload = useCallback(async () => {
    notifyPhraseSiblings()
    await reload()
  }, [reload])

  const savePhrase = useCallback(async (draft: PhraseDraft) => {
    if (draft.id) await phrasesApi.updatePhrase(draft.id, draft)
    else await phrasesApi.createPhrase(draft)
    await syncReload()
  }, [syncReload])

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
    categories, phrases, loading, playingId, playingMode,
    selectedCategory, setSelectedCategory,
    targetLangFilter, setTargetLangFilter,
    searchQuery, setSearchQuery,
    reload, play, stopPlayback, savePhrase, removePhrase, toggleFavorite,
    batchDeletePhrases, batchMovePhrases, batchSetFavorite,
    addCategory, renameCategory, removeCategory,
    movePhraseToCategory, pinPhraseFavorite, reorderPhrases, reorderCategories,
  }
}
