import React, { useEffect, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { CloseIcon } from '../../components/Icons'
import { useFeedback } from '../../components/AppFeedback'
import { useTranslation } from '../../i18n'
import { PhraseCard } from './PhraseCard'
import { filterPhrases } from './helpers'
import { usePhrases } from './usePhrases'
import './phrases.css'

interface PhraseDrawerProps {
  open: boolean
  onClose: () => void
}

/** Compact in-call slide-over drawer so users can trigger phrases alongside live subtitles. */
export const PhraseDrawer: React.FC<PhraseDrawerProps> = ({ open, onClose }) => {
  const { t } = useTranslation()
  const { toast } = useFeedback()
  const navigate = useNavigate()
  const store = usePhrases()

  useEffect(() => {
    if (open) void store.reload()
  }, [open, store.reload])

  const visible = useMemo(
    () => filterPhrases(store.phrases, {
      category: store.selectedCategory,
      targetLang: store.targetLangFilter,
      query: store.searchQuery,
    }),
    [store.phrases, store.selectedCategory, store.targetLangFilter, store.searchQuery],
  )

  if (!open) return null

  const handlePlay = async (id: number, mode: 'send' | 'preview') => {
    try {
      await store.play(id, mode)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  return (
    <aside className="ph-drawer" aria-label={t('sidebar.phrases', 'Phrases')}>
      <div className="ph-drawer-head">
        <strong>{t('sidebar.phrases', 'Phrases')}</strong>
        <div className="ph-drawer-head-actions">
          {store.playingId !== null && (
            <button type="button" className="ph-btn ph-btn--danger" onClick={() => { void store.stopPlayback() }}>
              {t('phrases.stop_short', 'Stop')}
            </button>
          )}
          {window.electronAPI?.togglePhraseWindow && (
            <button type="button" className="ph-btn ph-btn--ghost" onClick={() => window.electronAPI?.togglePhraseWindow?.()}>
              {t('phrases.popout', '2nd screen')}
            </button>
          )}
          <button type="button" className="ph-icon-btn" aria-label={t('common.close', 'Close')} onClick={onClose}>
            <CloseIcon size={14} />
          </button>
        </div>
      </div>
      <div className="ph-drawer-filters">
        <input
          className="ph-input"
          placeholder={t('phrases.search_placeholder', 'Search phrases…')}
          value={store.searchQuery}
          onChange={(e) => store.setSearchQuery(e.target.value)}
        />
        <div className="ph-drawer-chips">
          <button type="button" className={`ph-chip${store.selectedCategory === 'all' ? ' is-active' : ''}`} onClick={() => store.setSelectedCategory('all')}>
            {t('phrases.all', 'All')}
          </button>
          <button type="button" className={`ph-chip${store.selectedCategory === 'favorites' ? ' is-active' : ''}`} onClick={() => store.setSelectedCategory('favorites')}>
            ★
          </button>
          {store.categories.map((cat) => (
            <button key={cat.id} type="button" className={`ph-chip${store.selectedCategory === cat.id ? ' is-active' : ''}`} onClick={() => store.setSelectedCategory(cat.id)}>
              {cat.name}
            </button>
          ))}
        </div>
      </div>
      <div className="ph-drawer-list">
        {visible.length === 0 ? (
          <div className="ph-empty ph-empty--compact">
            <p>{t('phrases.empty_short', 'No phrases found')}</p>
            <button type="button" className="ph-btn ph-btn--ghost" onClick={() => { onClose(); navigate('/phrases') }}>
              {t('phrases.manage', 'Manage phrases')}
            </button>
          </div>
        ) : (
          visible.map((item) => (
            <PhraseCard
              key={item.id}
              item={item}
              compact
              playingMode={store.playingId === item.id ? store.playingMode : null}
              onPlay={(id, mode) => { void handlePlay(id, mode) }}
              onStop={() => { void store.stopPlayback() }}
              onToggleFavorite={(target) => { void store.toggleFavorite(target) }}
            />
          ))
        )}
      </div>
    </aside>
  )
}
