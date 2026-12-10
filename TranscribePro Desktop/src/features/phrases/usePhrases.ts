import { useCallback, useEffect, useState } from 'react'
import { phrasesApi } from './api'
import type { CategorySelection, PhraseCategory, PhraseDraft, PhraseItem, PhrasePlayMode } from './types'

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

  const play = useCallback(async (id: number, mode: PhrasePlayMode) => {
    setPlayingId(id)
    setPlayingMode(mode)
    try {
      await phrasesApi.playPhrase(id, mode)
      if (mode === 'send') void reload()
    } finally {
      setPlayingId((cur) => (cur === id ? null : cur))
      setPlayingMode((cur) => (cur === mode ? null : cur))
    }
  }, [reload])

  const savePhrase = useCallback(async (draft: PhraseDraft) => {
    if (draft.id) await phrasesApi.updatePhrase(draft.id, draft)
    else await phrasesApi.createPhrase(draft)
    await reload()
  }, [reload])

  const removePhrase = useCallback(async (id: number) => {
    await phrasesApi.deletePhrase(id)
    await reload()
  }, [reload])

  const toggleFavorite = useCallback(async (item: PhraseItem) => {
    await phrasesApi.updatePhrase(item.id, { favorite: !item.favorite })
    await reload()
  }, [reload])

  const addCategory = useCallback(async (name: string) => {
    const res = await phrasesApi.createCategory(name)
    await reload()
    return res.category
  }, [reload])

  const renameCategory = useCallback(async (id: number, name: string) => {
    await phrasesApi.renameCategory(id, name)
    await reload()
  }, [reload])

  const removeCategory = useCallback(async (id: number) => {
    await phrasesApi.deleteCategory(id)
    setSelectedCategory((cur) => (cur === id ? 'all' : cur))
    await reload()
  }, [reload])

  return {
    categories, phrases, loading, playingId, playingMode,
    selectedCategory, setSelectedCategory,
    targetLangFilter, setTargetLangFilter,
    searchQuery, setSearchQuery,
    reload, play, stopPlayback, savePhrase, removePhrase, toggleFavorite,
    addCategory, renameCategory, removeCategory,
  }
}
