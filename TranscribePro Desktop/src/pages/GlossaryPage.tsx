/**
 * TranscribePro Desktop - Glossary management page
 *
 * CRUD glossary management, supports csv/txt/json import & export
 */

import React, { useState, useEffect, useCallback } from 'react'
import { api } from '../api/client'
import { SearchEmptyIcon, BookIcon, EditIcon, TrashIcon, SearchIcon, CloseIcon, BookEmptyIcon } from '../components/Icons'
import { EmptyState } from '../components/EmptyState'
import { useTranslation } from '../i18n'
import { languageOptions } from '../shared/constants'
import { useFeedback } from '../components/AppFeedback'

interface GlossaryTerm {
  source: string
  target: string
  sourceLang?: string
  targetLang?: string
}

export const GlossaryPage: React.FC = () => {
  const { t } = useTranslation()
  const { toast, confirm } = useFeedback()
  const LANG_OPTIONS = languageOptions(t, { includeAuto: false, includeGeneral: true })
  const [terms, setTerms] = useState<GlossaryTerm[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [editingIndex, setEditingIndex] = useState<number | null>(null)
  const [editForm, setEditForm] = useState<GlossaryTerm>({ source: '', target: '' })
  const [newForm, setNewForm] = useState<GlossaryTerm>({ source: '', target: '', sourceLang: '', targetLang: '' })
  const [showAdd, setShowAdd] = useState(false)
  const [message, setMessage] = useState('')
  // Track whether the inline banner is showing a success or a failure,
  // so the colour reflects reality (the old code painted every message
  // green, including errors, which made "Add error: ..." look like a
  // success notification).
  const [messageKind, setMessageKind] = useState<'ok' | 'err' | 'info'>('ok')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await api.getGlossary()
      setTerms(Array.isArray(list) ? list : [])
    } catch {
      setTerms([])
    }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])

  const filtered = terms.filter((t) => {
    if (!search) return true
    const kw = search.toLowerCase()
    return t.source.toLowerCase().includes(kw) || t.target.toLowerCase().includes(kw)
  })

  const handleAdd = async () => {
    if (!newForm.source.trim() || !newForm.target.trim()) return
    try {
      const res = await api.addGlossaryTerm(newForm)
      if (res.status !== 'ok') throw new Error(t('glossary.msg_failed', 'Could not save term'))
      toast(t('glossary.msg_added', 'Term added — it will highlight in live subtitles.'), 'success')
      setMessage(t('glossary.msg_added_short', 'Added'))
      setMessageKind('ok')
      setNewForm({ source: '', target: '', sourceLang: '', targetLang: '' })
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
        const res = await api.importGlossaryContent(text, { format, mode: importMode })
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
    setEditForm({ ...term })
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
            <label className="hp-btn hp-btn--exp" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', margin: 0 }}>
              {t('glossary.import', 'Import')}
              <input type="file" accept=".csv,.txt,.tsv,.json" onChange={handleImport} style={{ display: 'none' }} />
            </label>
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
          <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>→</span>
          <select className="stb-select" value={newForm.targetLang} onChange={(e) => setNewForm({ ...newForm, targetLang: e.target.value })} style={{ height: 30 }}>
            {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <button className="s-btn s-btn--primary" onClick={handleAdd} style={{ height: 30 }}>{t('glossary.save')}</button>
        </div>
      )}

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
          {filtered.map((term, displayIdx) => {
            const realIdx = terms.indexOf(term)
            const isEditing = editingIndex === realIdx
            return (
              <div key={realIdx} className="hp-group">
                {isEditing ? (
                  <div style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <input className="hp-search" value={editForm.source}
                      onChange={(e) => setEditForm({ ...editForm, source: e.target.value })}
                      style={{ width: 140, height: 28, fontSize: 12 }} />
                    <input className="hp-search" value={editForm.target}
                      onChange={(e) => setEditForm({ ...editForm, target: e.target.value })}
                      style={{ width: 140, height: 28, fontSize: 12 }} />
                    <select className="stb-select" value={editForm.sourceLang || ''}
                      onChange={(e) => setEditForm({ ...editForm, sourceLang: e.target.value })}
                      style={{ height: 28, fontSize: 11 }}>
                      {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                    </select>
                    <select className="stb-select" value={editForm.targetLang || ''}
                      onChange={(e) => setEditForm({ ...editForm, targetLang: e.target.value })}
                      style={{ height: 28, fontSize: 11 }}>
                      {LANG_OPTIONS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                    </select>
                    <button className="s-btn s-btn--primary" onClick={() => handleEdit(realIdx)} style={{ height: 26, fontSize: 11 }}>{t('glossary.save')}</button>
                    <button className="s-btn s-btn--danger" onClick={() => setEditingIndex(null)} style={{ height: 26, fontSize: 11 }}>{t('glossary.cancel')}</button>
                  </div>
                ) : (
                  <div className="hp-group-header">
                    <div className="hp-group-left">
                      <span className="hp-group-icon" style={{ display: 'flex', alignItems: 'center', color: 'var(--accent)' }}>
                        <BookIcon size={15} />
                      </span>
                      <span className="hp-group-name" style={{ fontSize: 13, marginLeft: 6 }}>
                        <span style={{ color: 'var(--text-secondary)' }}>{term.source}</span>
                        <span style={{ color: 'var(--text-muted)', margin: '0 6px' }}>→</span>
                        <span>{term.target}</span>
                      </span>
                    </div>
                    <div className="hp-group-right">
                      {(term.sourceLang || term.targetLang) && (
                        <span className="hp-group-count">{term.sourceLang || 'General'} → {term.targetLang || 'General'}</span>
                      )}
                      <button className="stb-btn" onClick={() => startEdit(term, realIdx)} style={{ display: 'flex', alignItems: 'center', padding: 5 }} title="Edit">
                        <EditIcon size={14} />
                      </button>
                      <button className="stb-btn" onClick={() => handleDelete(realIdx)} style={{ display: 'flex', alignItems: 'center', padding: 5, color: '#ef4444' }} title="Delete">
                        <TrashIcon size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
