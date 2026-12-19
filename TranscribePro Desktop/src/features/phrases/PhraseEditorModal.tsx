import React, { useEffect, useRef, useState } from 'react'
import { SparklesIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import { languageOptions } from '../../shared/constants'
import { phrasesApi } from './api'
import type { PhraseCategory, PhraseDraft } from './types'

const MAX_PHRASE_TEXT_CHARS = 2000

interface PhraseEditorModalProps {
  open: boolean
  initial: PhraseDraft | null
  categories: PhraseCategory[]
  stepSuggestions: string[]
  onClose: () => void
  onSave: (draft: PhraseDraft) => Promise<void>
}

export const PhraseEditorModal: React.FC<PhraseEditorModalProps> = ({
  open, initial, categories, stepSuggestions, onClose, onSave,
}) => {
  const { t } = useTranslation()
  const langOpts = languageOptions(t, { includeAuto: false })
  const [draft, setDraft] = useState<PhraseDraft>({
    category_id: null, step_group: '', source_text: '', target_text: '', target_lang: 'fr', favorite: false,
  })
  const [translating, setTranslating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const submitLockRef = useRef(false)

  useEffect(() => {
    if (open && initial) {
      setDraft(initial)
      setError('')
      submitLockRef.current = false
    }
  }, [open, initial])

  if (!open) return null

  const handleAiTranslate = async () => {
    if (!draft.source_text.trim() || translating) return
    setTranslating(true)
    setError('')
    try {
      const res = await phrasesApi.translateDraft(draft.source_text.trim(), draft.target_lang)
      setDraft((cur) => ({ ...cur, target_text: res.translated_text }))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setTranslating(false)
    }
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (saving || submitLockRef.current) return
    if (!draft.source_text.trim() && !draft.target_text.trim()) {
      setError(t('phrases.text_required', 'Please enter prompt or translation text.'))
      return
    }
    submitLockRef.current = true
    setSaving(true)
    setError('')
    try {
      await onSave(draft)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      submitLockRef.current = false
      setSaving(false)
    }
  }

  return (
    <div className="ph-modal-backdrop" role="dialog" aria-modal="true" onClick={onClose}>
      <form className="ph-modal" onClick={(e) => e.stopPropagation()} onSubmit={(e) => { void handleSubmit(e) }}>
        <h3>{draft.id ? t('phrases.edit_phrase', 'Edit phrase') : t('phrases.add_phrase', 'Add phrase')}</h3>
        <div className="ph-modal-grid">
          <label>
            {t('phrases.category', 'Category')}
            <select className="ph-input" value={draft.category_id ?? ''} onChange={(e) => setDraft({ ...draft, category_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">{t('phrases.uncategorized', 'Uncategorized')}</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label>
            {t('phrases.target_lang', 'Target language')}
            <select className="ph-input" value={draft.target_lang} onChange={(e) => setDraft({ ...draft, target_lang: e.target.value })}>
              {langOpts.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          </label>
        </div>
        <label>
          {t('phrases.step_group', 'Step / Sub-group (optional)')}
          <input
            className="ph-input"
            list="ph-step-suggestions"
            placeholder={t('phrases.step_group_hint', 'e.g. Step 1 · Intro')}
            value={draft.step_group}
            onChange={(e) => setDraft({ ...draft, step_group: e.target.value })}
          />
          <datalist id="ph-step-suggestions">
            {stepSuggestions.map((s) => <option key={s} value={s} />)}
          </datalist>
        </label>
        <label>
          <span className="ph-label-head">
            <span>{t('phrases.source_text', 'Prompt text (your language)')}</span>
            <span className="ph-char-count">{draft.source_text.length} / {MAX_PHRASE_TEXT_CHARS}</span>
          </span>
          <textarea className="ph-input" rows={3} maxLength={MAX_PHRASE_TEXT_CHARS} value={draft.source_text} onChange={(e) => setDraft({ ...draft, source_text: e.target.value })} />
        </label>
        <div className="ph-translate-bar">
          <label className="ph-fav-check">
            <input type="checkbox" checked={draft.favorite} onChange={(e) => setDraft({ ...draft, favorite: e.target.checked })} />
            <span>{t('phrases.mark_favorite', 'Pin to favorites')}</span>
          </label>
          <button type="button" className="ph-btn ph-btn--ghost" disabled={translating || !draft.source_text.trim()} onClick={() => { void handleAiTranslate() }}>
            <SparklesIcon size={13} /> {translating ? t('history.generating', 'Generating…') : t('phrases.ai_translate', 'AI translate')}
          </button>
        </div>
        <label>
          <span className="ph-label-head">
            <span>{t('phrases.target_text', 'Spoken text (proofread translation)')}</span>
            <span className="ph-char-count">{draft.target_text.length} / {MAX_PHRASE_TEXT_CHARS}</span>
          </span>
          <textarea className="ph-input" rows={4} maxLength={MAX_PHRASE_TEXT_CHARS} value={draft.target_text} onChange={(e) => setDraft({ ...draft, target_text: e.target.value })} />
        </label>
        {error && <p className="ph-error" role="alert">{error}</p>}
        <div className="ph-modal-footer">
          <button type="button" className="ph-btn ph-btn--ghost" onClick={onClose}>{t('glossary.cancel', 'Cancel')}</button>
          <button type="submit" className="ph-btn ph-btn--primary" disabled={saving}>{t('glossary.save', 'Save')}</button>
        </div>
      </form>
    </div>
  )
}
