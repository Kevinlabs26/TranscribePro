/**
 * TranscribePro Desktop - Glossary management page
 *
 * CRUD glossary management, supports csv/txt/json import & export
 */

import React, { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { SearchEmptyIcon, SearchIcon, CloseIcon, BookEmptyIcon } from '../components/Icons'
import { GlossaryBatchBar } from '../components/GlossaryBatchBar'
import { GlossaryTermRow, type GlossaryTerm } from '../components/GlossaryTermRow'
import { EmptyState } from '../components/EmptyState'
import { useTranslation } from '../i18n'
import { languageOptions } from '../shared/constants'
import { useFeedback } from '../components/AppFeedback'

export const GlossaryPage: React.FC = () => {
  const { t } = useTranslation()
  const { toast, confirm } = useFeedback()
  const LANG_OPTIONS = languageOptions(t, { includeAuto: false, includeGeneral: true })
  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<GlossaryTerm>({ source: '', target: '', bidirectional: false })
  const [newForm, setNewForm] = useState<GlossaryTerm>({
    source: '', target: '', sourceLang: '', targetLang: '', bidirectional: true,
  })
  const [importBidirectional, setImportBidirectional] = useState(true)
  const [showAdd, setShowAdd] = useState(false)
  const [message, setMessage] = useState('')
  // Track whether the inline banner is showing a success or a failure,
  // so the colour reflects reality (the old code painted every message
  // green, including errors, which made "Add error: ..." look like a
  // success notification).
  const [messageKind, setMessageKind] = useState<'ok' | 'err' | 'info'>('ok')
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set())

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.getGlossary()
      setTerms(Array.isArray(list) ? list : [])
    } catch {
      setTerms([])
    }
    setSelectedIndices(new Set())
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = terms.filter((t) => {
    if (!search) return true
    const kw = search.toLowerCase()
    return t.source.toLowerCase().includes(kw) || t.target.toLowerCase().includes(kw)
  })
  const filteredIndices = filtered.map((item) => terms.indexOf(item))
  const allFilteredSelected = filteredIndices.length > 0 && filteredIndices.every((idx) => selectedIndices.has(idx))

  const handleToggleSelect = (index: number) => {
    setSelectedIndices((prev) => {
      const next = new Set(prev)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const handleToggleSelectAll = () => {
    setSelectedIndices((prev) => {
      const next = new Set(prev)
      if (allFilteredSelected) {
        filteredIndices.forEach((idx) => next.delete(idx))
      } else {
        filteredIndices.forEach((idx) => next.add(idx))
      }
      return next
    })
  }

  const handleBatchDelete = async () => {
    if (selectedIndices.size === 0) return
    const count = selectedIndices.size
    const ok = await confirm({
      title: t('glossary.confirm_batch_delete_title', 'Delete selected terms'),
      message: t('glossary.confirm_batch_delete', 'Delete {n} selected terms?', { n: count }),
      danger: true,
      confirmLabel: t('common.delete', 'Delete'),
    })
    if (!ok) return
    try {
      const res = await api.deleteGlossaryTermsBatch([...selectedIndices])
      const label = t('glossary.msg_batch_deleted', 'Deleted {n} terms', { n: res.deleted })
      toast(label, 'success')
      setMessage(label)
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const handleClearAll = async () => {
    if (terms.length === 0) return
    const ok = await confirm({
      title: t('glossary.confirm_clear_all_title', 'Clear all terms'),
      message: t('glossary.confirm_clear_all', 'Remove all {n} terms? This cannot be undone.', { n: terms.length }),
      danger: true,
      confirmLabel: t('glossary.clear_all', 'Clear all'),
    })
    if (!ok) return
    try {
      await api.clearGlossary()
      const label = t('glossary.msg_cleared', 'All terms cleared')
      toast(label, 'success')
      setMessage(label)
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const handleAdd = async () => {
    if (!newForm.source.trim() || !newForm.target.trim()) return
    try {
      const res = await api.addGlossaryTerm(newForm)
      if (res.status !== 'ok') throw new Error(t('glossary.msg_failed', 'Could not save term'))
      toast(t('glossary.msg_added', 'Term added — it will highlight in live subtitles.'), 'success')
      setMessage(t('glossary.msg_added_short', 'Added'))
      setMessageKind('ok')
      setNewForm({ source: '', target: '', sourceLang: '', targetLang: '', bidirectional: true })
      setShowAdd(false)
      load()
    } catch (e: any) {
      toast(t('glossary.msg_add_error', 'Add error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_add_error', 'Add error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const handleEdit = async (index: number) => {
    if (!editForm.source.trim() || !editForm.target.trim()) return
    try {
      const { status } = await api.updateGlossaryTerm(index, editForm)
      if (status !== 'ok') throw new Error(t('glossary.msg_failed', 'Could not save term'))
      setEditingIndex(null)
      toast(t('glossary.msg_updated', 'Term updated'), 'success')
      setMessage(t('glossary.msg_updated', 'Updated'))
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const handleDelete = async (index: number) => {
    const ok = await confirm({
      title: t('glossary.confirm_delete_title', 'Delete term'),
      message: t('glossary.confirm_delete') || 'Delete this term?',
      danger: true,
      confirmLabel: t('common.delete', 'Delete'),
    })
    if (!ok) return
    try {
      await api.deleteGlossaryTerm(index)
      toast(t('glossary.msg_deleted', 'Term deleted'), 'success')
      setMessage(t('glossary.msg_deleted', 'Deleted'))
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_delete_error', 'Delete error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const [importMode, setImportMode] = useState<'skip' | 'merge' | 'replace'>('merge')

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = async (evt) => {
      const text = evt.target?.result as string
      if (!text) return
      const format: 'auto' | 'csv' | 'json' = file.name.toLowerCase().endsWith('.json') ? 'json' : 'auto'
      try {
        const res = await api.importGlossaryContent(text, {
          format,
          mode: importMode,
          default_bidirectional: importBidirectional,
        })
        setMessage(
          t(
            'glossary.import_result',
            'Imported {imported} (added {added}, updated {updated}, skipped {skipped})',
            {
              imported: res.imported,
              added: res.added,
              updated: res.updated,
              skipped: res.skipped,
            },
          ),
        )
        setMessageKind('info')
        await load()
      } catch (err: any) {
        const msg = String(err?.message || err || '')
        if (format === 'json' || msg.toLowerCase().includes('json')) {
          toast(t('glossary.invalid_json', 'Invalid JSON format'), 'error')
          setMessage(t('glossary.invalid_json', 'Invalid JSON format'))
          setMessageKind('err')
        } else {
          toast(t('glossary.import_failed', 'Import failed: {msg}', { msg }), 'error')
          setMessage(t('glossary.import_failed', 'Import failed: {msg}', { msg }))
          setMessageKind('err')
        }
      }
      setTimeout(() => setMessage(''), 4000)
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  const handleExport = async (fmt: 'csv' | 'json' = 'csv') => {
    if (terms.length === 0) {
      toast(t('glossary.export_empty', 'No terms to export'), 'info')
      return
    }
    try {
      const blob = await api.exportGlossary(fmt)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `transcribepro_glossary_${new Date().toISOString().slice(0, 10)}.${fmt}`
      a.click()
      URL.revokeObjectURL(url)
      setMessage(t('glossary.export_success', 'Exported successfully'))
      setMessageKind('ok')
    } catch (err: any) {
      setMessage(t('glossary.export_failed', 'Export failed: {msg}', { msg: err?.message || err }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const startEdit = (term: GlossaryTerm, idx: number) => {
    setEditingIndex(idx)
    setEditForm({ ...term, bidirectional: Boolean(term.bidirectional) })
  }

  const handleToggleBidirectional = async (term: GlossaryTerm, index: number) => {
    const nextBidirectional = !term.bidirectional
    try {
      const { status } = await api.updateGlossaryTerm(index, { ...term, bidirectional: nextBidirectional })
      if (status !== 'ok') throw new Error(t('glossary.msg_failed', 'Could not save term'))
      setMessage(nextBidirectional ? t('glossary.bidirectional', 'Bidirectional') : t('glossary.one_way', 'One-way'))
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  const allBidirectional = terms.length > 0 && terms.every((item) => Boolean(item.bidirectional))

  const handleSetAllBidirectional = async (enabled: boolean) => {
    try {
      await api.setAllGlossaryBidirectional(enabled)
      const label = enabled
        ? t('glossary.msg_all_bidirectional', 'All terms set to bidirectional (↔)')
        : t('glossary.msg_all_one_way', 'All terms set to one-way (→)')
      toast(label, 'success')
      setMessage(label)
      setMessageKind('ok')
      load()
    } catch (e: any) {
      toast(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }), 'error')
      setMessage(t('glossary.msg_update_error', 'Update error: {msg}', { msg: e.message }))
      setMessageKind('err')
    }
    setTimeout(() => setMessage(''), 2000)
  }

  if (loading) {
    return (
      <div className="sp">
        <div className="sp-loading">
          <div className="sp-spinner" />
          <span>{t('settings.loading')}</span>
        </div>
      </div>
    )
  }

  return (
    <div className="hp">
      <div className="hp-header">
        <div className="hp-header-left">
          <h2 className="hp-title">{t('glossary.title')}</h2>
          <span className="hp-count">{terms.length} {t('glossary.count')}</span>
        </div>
        <div className="hp-header-right">
          <div className="hp-search-wrap">
            <span className="hp-search-icon"><SearchIcon size={12} /></span>
            <input className="hp-search" placeholder={t('glossary.search_placeholder')} value={search}
              onChange={(e) => setSearch(e.target.value)} />
            {search && (
              <button type="button" className="hp-search-clear" aria-label={t('common.dismiss', 'Dismiss')} onClick={() => setSearch('')}>
                <CloseIcon size={10} />
              </button>
            )}
          </div>
          <div className="hp-actions" style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
            <select
              className="stb-select"
              value={importMode}
              onChange={(e) => setImportMode(e.target.value as 'skip' | 'merge' | 'replace')}
              title={t('glossary.import_mode_hint', 'How to handle existing terms on import')}
              style={{ height: 28 }}
            >
              <option value="merge">{t('glossary.import_mode_merge', 'Import: update existing')}</option>
              <option value="skip">{t('glossary.import_mode_skip', 'Import: skip duplicates')}</option>
              <option value="replace">{t('glossary.import_mode_replace', 'Import: replace all')}</option>
            </select>
            <label
              title={t('glossary.import_bidirectional_hint', 'Enable bidirectional translation when imported entries do not specify a direction')}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}
            >
              <input
                type="checkbox"
                checked={importBidirectional}
                onChange={(e) => setImportBidirectional(e.target.checked)}
              />
              <span>{t('glossary.import_bidirectional', 'Import bidirectional')}</span>
            </label>
            <label className="hp-btn hp-btn--exp" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', margin: 0 }}>
              {t('glossary.import', 'Import')}
              <input type="file" accept=".csv,.txt,.tsv,.json" onChange={handleImport} style={{ display: 'none' }} />
            </label>
            {terms.length > 0 && (
              <button
                className="hp-btn hp-btn--exp"
                type="button"
                onClick={() => void handleSetAllBidirectional(!allBidirectional)}
              >
                {allBidirectional
                  ? t('glossary.set_all_one_way', 'Set all one-way')
                  : t('glossary.set_all_bidirectional', 'Set all bidirectional')}
              </button>
            )}
            <button className="hp-btn hp-btn--exp" type="button" onClick={() => void handleExport('csv')}>
              {t('glossary.export_csv', 'Export CSV')}
            </button>
            <button className="hp-btn hp-btn--exp" type="button" onClick={() => void handleExport('json')}>
              {t('glossary.export_json', 'Export JSON')}
            </button>
            <button className="hp-btn hp-btn--exp" type="button" onClick={() => setShowAdd(!showAdd)}>
              {showAdd ? t('glossary.cancel') : t('glossary.add')}
            </button>
          </div>
        </div>
      </div>

      <p className="hp-filter-hint">
        {t(
          'glossary.live_hint',
          'Terms you add here are highlighted in live subtitles (source & translation). Import packs for domain meetings.',
        )}
      </p>

      {message && (
        <div
          role="status"
          aria-live="polite"
          style={{
            padding: '6px 14px',
            marginBottom: 8,
            fontSize: 12,
            color: messageKind === 'err' ? '#ef4444' : messageKind === 'info' ? '#3b82f6' : '#22c55e',
            background: messageKind === 'err'
              ? 'rgba(239,68,68,0.06)'
              : messageKind === 'info'
                ? 'rgba(59,130,246,0.06)'
                : 'rgba(34,197,94,0.06)',
            borderRadius: 6,
          }}
        >
          {message}
        </div>
      )}

      {/* Add Form */}
      {showAdd && (
        <div style={{ background: 'var(--bg-card)', border: '1px solid var(--border)', borderRadius: 12, padding: '12px 16px', marginBottom: 12, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="hp-search" placeholder={t('glossary.source')} value={newForm.source}
            onChange={(e) => setNewForm({ ...newForm, source: e.target.value })}
            style={{ width: 160, height: 30 }} />
          <input className="hp-search" placeholder={t('glossary.target')} value={newForm.target}
            onChange={(e) => setNewForm({ ...newForm, target: e.target.value })}
            style={{ width: 160, height: 30 }} />
          <select className="stb-select" value={newForm.sourceLang} onChange={(e) => setNewForm({ ...newForm, sourceLang: e.target.value })} style={{ height: 30 }}>
            {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <span style={{ color: newForm.bidirectional ? 'var(--accent)' : 'var(--text-muted)', fontSize: 12 }}>
            {newForm.bidirectional ? '↔' : '→'}
          </span>
          <select className="stb-select" value={newForm.targetLang} onChange={(e) => setNewForm({ ...newForm, targetLang: e.target.value })} style={{ height: 30 }}>
            {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(newForm.bidirectional)}
              onChange={(e) => setNewForm({ ...newForm, bidirectional: e.target.checked })}
            />
            <span>{newForm.bidirectional ? `↔ ${t('glossary.bidirectional', 'Bidirectional')}` : `→ ${t('glossary.one_way', 'One-way')}`}</span>
          </label>
          <button className="s-btn s-btn--primary" onClick={handleAdd} style={{ height: 30 }}>{t('glossary.save')}</button>
        </div>
      )}

      <GlossaryBatchBar
        totalCount={terms.length}
        selectedCount={selectedIndices.size}
        allFilteredSelected={allFilteredSelected}
        onToggleSelectAll={handleToggleSelectAll}
        onBatchDelete={() => void handleBatchDelete()}
        onClearAll={() => void handleClearAll()}
        t={t}
      />

      {/* Term List */}
      {filtered.length === 0 ? (
        <EmptyState
          icon={search ? <SearchEmptyIcon size={28} /> : <BookEmptyIcon size={28} />}
          title={search ? t('glossary.empty_search') : t('glossary.empty_title')}
          hint={search ? t('glossary.empty_search_hint', 'Try another keyword.') : t('glossary.empty_hint')}
          action={
            !search ? (
              <button type="button" className="empty-start-btn" onClick={() => setShowAdd(true)}>
                {t('glossary.add')}
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="hp-groups">
          {filtered.map((term) => {
            const realIdx = terms.indexOf(term)
            return (
              <GlossaryTermRow
                key={realIdx}
                term={term}
                realIdx={realIdx}
                isEditing={editingIndex === realIdx}
                editForm={editForm}
                selected={selectedIndices.has(realIdx)}
                langOptions={LANG_OPTIONS}
                t={t}
                onToggleSelect={handleToggleSelect}
                onChangeEditForm={setEditForm}
                onSaveEdit={handleEdit}
                onCancelEdit={() => setEditingIndex(null)}
                onStartEdit={startEdit}
                onDelete={handleDelete}
                onToggleBidirectional={handleToggleBidirectional}
              />
            )
          })}
        </div>
      )}
    </div>
  )
}
