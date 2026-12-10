import React, { useEffect, useState } from 'react'
import { useTranslation } from '../../i18n'
import type { PhraseCategory } from './types'

interface PhraseBatchBarProps {
  visible: boolean
  selectedCount: number
  allVisibleSelected: boolean
  busy: boolean
  categories: PhraseCategory[]
  onToggleSelectAll: () => void
  onBatchMove: (categoryId: number | null) => void
  onBatchFavorite: (favorite: boolean) => void
  onBatchDelete: () => void
  onExitBatch: () => void
}

/** Multi-select action bar for deleting, categorizing, or favoriting selected phrases. */
export const PhraseBatchBar: React.FC<PhraseBatchBarProps> = ({
  visible,
  selectedCount,
  allVisibleSelected,
  busy,
  categories,
  onToggleSelectAll,
  onBatchMove,
  onBatchFavorite,
  onBatchDelete,
  onExitBatch,
}) => {
  const { t } = useTranslation()
  const [targetCategoryValue, setTargetCategoryValue] = useState('')

  useEffect(() => {
    if (!targetCategoryValue) return
    const exists = categories.some((category) => String(category.id) === targetCategoryValue)
    if (!exists) setTargetCategoryValue('')
  }, [categories, targetCategoryValue])

  if (!visible) return null

  const noneSelected = selectedCount === 0 || busy

  return (
    <div className="ph-batch-bar">
      <label className="ph-batch-selectall">
        <input type="checkbox" checked={allVisibleSelected} onChange={onToggleSelectAll} />
        <span>{t('phrases.select_all', 'Select all')}</span>
      </label>
      <span className="ph-batch-count">
        {t('phrases.batch_selected_count', '{n} selected', { n: selectedCount })}
      </span>
      <div className="ph-batch-group">
        <select
          className="ph-select ph-batch-select"
          aria-label={t('phrases.batch_move_to', 'Target category')}
          value={targetCategoryValue}
          disabled={busy}
          onChange={(e) => setTargetCategoryValue(e.target.value)}
        >
          <option value="">{t('phrases.uncategorized', 'Uncategorized')}</option>
          {categories.map((category) => (
            <option key={category.id} value={String(category.id)}>{category.name}</option>
          ))}
        </select>
        <button
          type="button"
          className="ph-btn ph-btn--ghost"
          disabled={noneSelected}
          onClick={() => onBatchMove(targetCategoryValue ? Number(targetCategoryValue) : null)}
        >
          {t('phrases.batch_move', 'Move')}
        </button>
      </div>
      <button
        type="button"
        className="ph-btn ph-btn--ghost"
        disabled={noneSelected}
        onClick={() => onBatchFavorite(true)}
      >
        {t('phrases.batch_favorite', 'Favorite')}
      </button>
      <button
        type="button"
        className="ph-btn ph-btn--ghost"
        disabled={noneSelected}
        onClick={() => onBatchFavorite(false)}
      >
        {t('phrases.batch_unfavorite', 'Unfavorite')}
      </button>
      <button
        type="button"
        className="ph-btn ph-btn--danger"
        disabled={noneSelected}
        onClick={onBatchDelete}
      >
        {t('phrases.batch_delete', 'Delete ({n})', { n: selectedCount })}
      </button>
      <button type="button" className="ph-btn ph-btn--ghost ph-batch-done" onClick={onExitBatch}>
        {t('phrases.batch_done', 'Done')}
      </button>
    </div>
  )
}
