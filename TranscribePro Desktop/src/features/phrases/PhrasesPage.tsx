import React, { useEffect, useMemo, useState } from 'react'
import { api } from '../../api/client'
import { useFeedback } from '../../components/AppFeedback'
import { CloseIcon, LogoIcon, MaximizeIcon, MinusIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import { APP_DISPLAY_NAME } from '../../shared/product'
import { applyTheme, type AppThemePreference } from '../../shared/theme'
import { CategorySidebar } from './CategorySidebar'
import { PhraseCard } from './PhraseCard'
import { PhraseEditorModal } from './PhraseEditorModal'
import { PhraseToolbar } from './PhraseToolbar'
import { phrasesApi } from './api'
import { extractStepGroups, filterPhrases, groupPhrasesByStep } from './helpers'
import { usePhrases } from './usePhrases'
import type { PhraseDraft, PhraseItem } from './types'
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
  const [alwaysOnTop, setAlwaysOnTop] = useState(false)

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

  const handlePlay = async (id: number, mode: 'send' | 'preview') => {
    try {
      await store.play(id, mode)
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
        />
        <div className="ph-layout">
          <CategorySidebar
            categories={store.categories}
            totalCount={store.phrases.length}
            favoriteCount={favoriteCount}
            selected={store.selectedCategory}
            onSelect={store.setSelectedCategory}
            onAdd={async (name) => { await store.addCategory(name) }}
            onRename={store.renameCategory}
            onDelete={store.removeCategory}
          />
          <main className="ph-content">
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
                        onPlay={(id, mode) => { void handlePlay(id, mode) }}
                        onStop={() => { void store.stopPlayback() }}
                        onToggleFavorite={(target) => { void store.toggleFavorite(target) }}
                        onEdit={openEditDraft}
                        onDelete={(id) => { void store.removePhrase(id) }}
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
