import React, { useEffect, useMemo, useState } from 'react'
import { api } from '../../api/client'
import { useFeedback } from '../../components/AppFeedback'
import { CloseIcon, LogoIcon, MaximizeIcon, MinusIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import { APP_DISPLAY_NAME } from '../../shared/product'
import { applyTheme, type AppThemePreference } from '../../shared/theme'
import { CategorySidebar } from './CategorySidebar'
import { PhraseBatchBar } from './PhraseBatchBar'
import { PhraseCard } from './PhraseCard'
import { PhraseEditorModal } from './PhraseEditorModal'
import { PhraseToolbar } from './PhraseToolbar'
import { phrasesApi } from './api'
import { computeReorderedIds, extractStepGroups, filterPhrases, groupPhrasesByStep } from './helpers'
import { usePhraseBatch } from './usePhraseBatch'
import { usePhrases } from './usePhrases'
import type { PhraseDragState, PhraseDraft, PhraseItem } from './types'
import './phrases.css'

/** Custom dark window chrome matching the main window for frameless popout mode. */
const PopoutTitleBar: React.FC = () => {
  const { t } = useTranslation()
  return (
    <div className="title-bar">
      <div className="tb-left">
        <LogoIcon size={16} />
        <span className="tb-name">{APP_DISPLAY_NAME}</span>
        <span className="ph-popout-sub">· {t('sidebar.phrases', 'Phrases')}</span>
      </div>
      <div className="tb-spacer" />
      <div className="tb-right">
        <button type="button" className="tb-win-btn" aria-label={t('window.minimize', 'Minimize')} title={t('window.minimize', 'Minimize')} onClick={() => { window.electronAPI?.minimize?.() }}><MinusIcon size={10} /></button>
        <button type="button" className="tb-win-btn" aria-label={t('window.maximize', 'Maximize or restore')} title={t('window.maximize', 'Maximize or restore')} onClick={() => { window.electronAPI?.maximize?.() }}><MaximizeIcon size={10} /></button>
        <button type="button" className="tb-win-btn tb-close" aria-label={t('window.close', 'Close window')} title={t('window.close', 'Close window')} onClick={() => { if (window.electronAPI?.close) window.electronAPI.close(); else window.close() }}><CloseIcon size={10} /></button>
      </div>
    </div>
  )
}

export const PhrasesPage: React.FC<{ popout?: boolean }> = ({ popout = false }) => {
  const { t, setLocale } = useTranslation()
  const { toast } = useFeedback()
  const store = usePhrases()
  const [editorDraft, setEditorDraft] = useState<PhraseDraft | null>(null)
  const [alwaysOnTop, setAlwaysOnTop] = useState(
    () => popout && new URLSearchParams(window.location.hash.split('?')[1] || '').get('pin') === '1',
  )
  const [dragState, setDragState] = useState<PhraseDragState>(null)
  const [cardDropTarget, setCardDropTarget] = useState<{ id: number; pos: 'before' | 'after' } | null>(null)

  useEffect(() => {
    if (!popout) return
    api.getSettings().then((s) => {
      applyTheme((s.app_theme || 'dark') as AppThemePreference)
      const lang = s.app_language || 'zh'
      if (['zh', 'en', 'ja', 'ko', 'fr', 'es'].includes(lang)) setLocale(lang as any)
    }).catch(() => {})
  }, [popout, setLocale])

  const visiblePhrases = useMemo(
    () => filterPhrases(store.phrases, {
      category: store.selectedCategory,
      targetLang: store.targetLangFilter,
      query: store.searchQuery,
    }),
    [store.phrases, store.selectedCategory, store.targetLangFilter, store.searchQuery],
  )
  const grouped = useMemo(() => groupPhrasesByStep(visiblePhrases), [visiblePhrases])
  const stepSuggestions = useMemo(() => extractStepGroups(store.phrases), [store.phrases])
  const favoriteCount = useMemo(() => store.phrases.filter((p) => p.favorite).length, [store.phrases])
  const batch = usePhraseBatch({
    allPhrases: store.phrases,
    visiblePhrases,
    onDeleteBatch: store.batchDeletePhrases,
    onMoveBatch: store.batchMovePhrases,
    onSetFavoriteBatch: store.batchSetFavorite,
  })

  const handlePlay = async (id: number, mode: 'send' | 'preview', forceRefresh?: boolean) => {
    try {
      await store.play(id, mode, forceRefresh)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const handleImportFile = async (file: File) => {
    try {
      const content = await file.text()
      const res = await phrasesApi.importText(content, 'merge')
      toast(t('phrases.import_done', 'Imported {n} phrases', { n: res.imported }), 'info')
      await store.reload()
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const handleExport = async (fmt: 'json' | 'csv') => {
    try {
      const content = await phrasesApi.exportText(fmt)
      const blob = new Blob([content], { type: fmt === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' })
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `phrases.${fmt}`
      link.click()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast(err instanceof Error ? err.message : String(err), 'error')
    }
  }

  const openNewDraft = () => setEditorDraft({
    category_id: typeof store.selectedCategory === 'number' ? store.selectedCategory : null,
    step_group: '',
    source_text: '',
    target_text: '',
    target_lang: store.targetLangFilter || 'fr',
    favorite: false,
  })

  const openEditDraft = (item: PhraseItem) => setEditorDraft({
    id: item.id,
    category_id: item.category_id,
    step_group: item.step_group,
    source_text: item.source_text,
    target_text: item.target_text,
    target_lang: item.target_lang,
    favorite: item.favorite,
  })

  const clearDrag = () => {
    setDragState(null)
    setCardDropTarget(null)
  }

  const handleCardDrop = async (targetId: number, placeAfter: boolean, e: React.DragEvent) => {
    e.preventDefault()
    const dragged = dragState
    clearDrag()
    if (!dragged || dragged.kind !== 'phrase' || dragged.id === targetId) return
    const srcItem = store.phrases.find((p) => p.id === dragged.id)
    const tgtItem = store.phrases.find((p) => p.id === targetId)
    if (!srcItem || !tgtItem) return
    const reordered = computeReorderedIds(store.phrases.map((p) => p.id), dragged.id, targetId, placeAfter)
    const movedStep = srcItem.step_group !== tgtItem.step_group
      ? { id: srcItem.id, step_group: tgtItem.step_group }
      : undefined
    if (reordered || movedStep) {
      await store.reorderPhrases(reordered ?? store.phrases.map((p) => p.id), movedStep)
    }
  }

  const handleCategoryReorder = (draggedCatId: number, targetCatId: number, placeAfter: boolean) => {
    const reordered = computeReorderedIds(store.categories.map((c) => c.id), draggedCatId, targetCatId, placeAfter)
    if (reordered) void store.reorderCategories(reordered)
  }

  const uncachedCount = useMemo(() => store.phrases.filter((p) => !p.audio_cached).length, [store.phrases])

  const handlePrewarmAll = async () => {
    const res = await store.prewarmAll(store.phrases)
    if (res.pausedForCall) {
      toast(t('phrases.prewarm_paused_in_call', 'Audio pre-generation pauses during an active call to protect live translation'), 'info')
      return
    }
    if (res.total === 0) return
    toast(t('phrases.prewarm_done', 'Pre-generated {ok} phrase audio files ({failed} failed)', { ok: res.ok, failed: res.failed }), res.failed > 0 ? 'info' : 'success')
  }

  return (
    <div className={`ph-page${popout ? ' ph-page--popout' : ''}`}>
      {popout && <PopoutTitleBar />}
      <div className="ph-body">
        <PhraseToolbar
          popout={popout}
          alwaysOnTop={alwaysOnTop}
          onToggleAlwaysOnTop={() => {
            const next = !alwaysOnTop
            setAlwaysOnTop(next)
            window.electronAPI?.setPhraseWindowAlwaysOnTop?.(next)
          }}
          search={store.searchQuery}
          onSearchChange={store.setSearchQuery}
          targetLang={store.targetLangFilter}
          onTargetLangChange={store.setTargetLangFilter}
          onAdd={openNewDraft}
          onImportFile={(file) => { void handleImportFile(file) }}
          onExport={(fmt) => { void handleExport(fmt) }}
          isPlaying={store.playingId !== null}
          onStopPlayback={() => { void store.stopPlayback() }}
          batchMode={batch.batchMode}
          selectedCount={batch.selectedIds.size}
          hasPhrases={store.phrases.length > 0}
          onToggleBatchMode={batch.toggleBatchMode}
          uncachedCount={uncachedCount}
          prewarmProgress={store.prewarmProgress}
          isCallActive={store.isCallActive}
          onPrewarmAll={() => { void handlePrewarmAll() }}
        />
        <div className="ph-layout">
          <CategorySidebar
            categories={store.categories}
            totalCount={store.phrases.length}
            favoriteCount={favoriteCount}
            selected={store.selectedCategory}
            dragState={dragState}
            onSelect={store.setSelectedCategory}
            onAdd={async (name) => { await store.addCategory(name) }}
            onRename={store.renameCategory}
            onDelete={store.removeCategory}
            onStartCategoryDrag={(id) => { setCardDropTarget(null); setDragState({ kind: 'category', id }) }}
            onEndDrag={clearDrag}
            onDropPhraseToCategory={(pid, cid) => { void store.movePhraseToCategory(pid, cid) }}
            onDropPhraseToFavorites={(pid) => { void store.pinPhraseFavorite(pid) }}
            onReorderCategory={handleCategoryReorder}
          />
          <main className="ph-content">
            <PhraseBatchBar
              visible={batch.batchVisible}
              selectedCount={batch.selectedIds.size}
              allVisibleSelected={batch.allVisibleSelected}
              busy={batch.batchBusy}
              categories={store.categories}
              onToggleSelectAll={batch.toggleSelectAll}
              onBatchMove={(categoryId) => { void batch.runBatchMove(categoryId) }}
              onBatchFavorite={(favorite) => { void batch.runBatchFavorite(favorite) }}
              onBatchDelete={() => { void batch.runBatchDelete() }}
              onExitBatch={batch.exitBatchMode}
            />
            {!store.loading && grouped.length === 0 ? (
              <div className="ph-empty">
                <p>{t('phrases.empty', 'No phrases yet. Add pre-written scripts or import CSV/JSON.')}</p>
                <button type="button" className="ph-btn ph-btn--primary" onClick={openNewDraft}>
                  + {t('phrases.add_phrase', 'Add phrase')}
                </button>
              </div>
            ) : (
              grouped.map((group) => (
                <section key={group.step || '_default'} className="ph-step-section">
                  {group.step && <h4 className="ph-step-title">{group.step}</h4>}
                  <div className="ph-card-list">
                    {group.items.map((item) => (
                      <PhraseCard
                        key={item.id}
                        item={item}
                        playingMode={store.playingId === item.id ? store.playingMode : null}
                        prewarming={store.prewarmingIds.has(item.id)}
                        selected={batch.selectedIds.has(item.id)}
                        selectionMode={batch.batchVisible}
                        dragActive={dragState?.kind === 'phrase' && dragState.id === item.id}
                        dropPosition={cardDropTarget?.id === item.id ? cardDropTarget.pos : null}
                        onPlay={(id, mode, forceRefresh) => { void handlePlay(id, mode, forceRefresh) }}
                        onStop={() => { void store.stopPlayback() }}
                        onToggleFavorite={(target) => { void store.toggleFavorite(target) }}
                        onToggleSelect={batch.toggleSelectPhrase}
                        onEdit={openEditDraft}
                        onDelete={(id) => { void store.removePhrase(id) }}
                        onDragStartCard={(id, e) => {
                          e.dataTransfer.effectAllowed = 'move'
                          e.dataTransfer.setData('text/plain', `phrase:${id}`)
                          setDragState({ kind: 'phrase', id })
                        }}
                        onDragOverCard={(id, placeAfter, e) => {
                          if (dragState?.kind !== 'phrase' || dragState.id === id) return
                          e.preventDefault()
                          e.dataTransfer.dropEffect = 'move'
                          const nextPos = placeAfter ? 'after' : 'before'
                          setCardDropTarget((prev) => (
                            prev && prev.id === id && prev.pos === nextPos ? prev : { id, pos: nextPos }
                          ))
                        }}
                        onDropOnCard={(id, placeAfter, e) => { void handleCardDrop(id, placeAfter, e) }}
                        onDragEndCard={clearDrag}
                      />
                    ))}
                  </div>
                </section>
              ))
            )}
          </main>
        </div>
      </div>
      <PhraseEditorModal
        open={editorDraft !== null}
        initial={editorDraft}
        categories={store.categories}
        stepSuggestions={stepSuggestions}
        onClose={() => setEditorDraft(null)}
        onSave={store.savePhrase}
      />
    </div>
  )
}
