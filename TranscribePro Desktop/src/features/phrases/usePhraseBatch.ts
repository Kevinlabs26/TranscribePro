import { useEffect, useMemo, useState } from 'react'
import { useFeedback } from '../../components/AppFeedback'
import { useTranslation } from '../../i18n'
import { prunePhraseSelection, togglePhraseSelection, toggleSelectAllPhrases } from './helpers'
import type { PhraseItem } from './types'

interface UsePhraseBatchParams {
  allPhrases: PhraseItem[]
  visiblePhrases: PhraseItem[]
  onDeleteBatch: (ids: number[]) => Promise<number>
  onMoveBatch: (ids: number[], categoryId: number | null) => Promise<number>
  onSetFavoriteBatch: (ids: number[], favorite: boolean) => Promise<number>
}

/** Coordinates multi-select checkboxes and confirmed batch mutations for PhrasesPage. */
export function usePhraseBatch({
  allPhrases,
  visiblePhrases,
  onDeleteBatch,
  onMoveBatch,
  onSetFavoriteBatch,
}: UsePhraseBatchParams) {
  const { t } = useTranslation()
  const { confirm, toast } = useFeedback()
  const [batchMode, setBatchMode] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set())
  const [batchBusy, setBatchBusy] = useState(false)

  useEffect(() => {
    setSelectedIds((prev) => prunePhraseSelection(prev, allPhrases.map((phrase) => phrase.id)))
  }, [allPhrases])

  const visibleIds = useMemo(() => visiblePhrases.map((phrase) => phrase.id), [visiblePhrases])
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id))

  const toggleBatchMode = () => {
    if (batchMode || selectedIds.size > 0) {
      setBatchMode(false)
      setSelectedIds(new Set())
    } else {
      setBatchMode(true)
    }
  }

  const exitBatchMode = () => {
    setBatchMode(false)
    setSelectedIds(new Set())
  }

  const toggleSelectPhrase = (phraseId: number) => {
    setSelectedIds((prev) => togglePhraseSelection(prev, phraseId))
  }

  const toggleSelectAll = () => {
    setSelectedIds((prev) => toggleSelectAllPhrases(prev, visibleIds))
  }

  const runBatchDelete = async () => {
    if (selectedIds.size === 0 || batchBusy) return
    const targetIds = [...selectedIds]
    const approved = await confirm({
      title: t('phrases.confirm_batch_delete_title', 'Delete selected phrases'),
      message: t('phrases.confirm_batch_delete', 'Delete {n} selected phrases? This cannot be undone.', { n: targetIds.length }),
      confirmLabel: t('phrases.delete', 'Delete'),
      danger: true,
    })
    if (!approved) return
    setBatchBusy(true)
    try {
      const removedCount = await onDeleteBatch(targetIds)
      setSelectedIds(new Set())
      setBatchMode(false)
      toast(t('phrases.batch_deleted', 'Deleted {n} phrases', { n: removedCount }), 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBatchBusy(false)
    }
  }

  const runBatchMove = async (categoryId: number | null) => {
    if (selectedIds.size === 0 || batchBusy) return
    const targetIds = [...selectedIds]
    setBatchBusy(true)
    try {
      const updatedCount = await onMoveBatch(targetIds, categoryId)
      setSelectedIds(new Set())
      toast(t('phrases.batch_moved', 'Moved {n} phrases', { n: updatedCount }), 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBatchBusy(false)
    }
  }

  const runBatchFavorite = async (favorite: boolean) => {
    if (selectedIds.size === 0 || batchBusy) return
    const targetIds = [...selectedIds]
    setBatchBusy(true)
    try {
      const updatedCount = await onSetFavoriteBatch(targetIds, favorite)
      setSelectedIds(new Set())
      toast(t('phrases.batch_updated', 'Updated {n} phrases', { n: updatedCount }), 'info')
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    } finally {
      setBatchBusy(false)
    }
  }

  return {
    batchVisible: batchMode || selectedIds.size > 0,
    batchMode,
    selectedIds,
    batchBusy,
    allVisibleSelected,
    toggleBatchMode,
    exitBatchMode,
    toggleSelectPhrase,
    toggleSelectAll,
    runBatchDelete,
    runBatchMove,
    runBatchFavorite,
  }
}
