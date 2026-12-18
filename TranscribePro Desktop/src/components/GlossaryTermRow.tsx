import React from 'react'
import { BookIcon, EditIcon, TrashIcon } from './Icons'

export interface GlossaryTerm {
  source: string
  target: string
  sourceLang?: string
  targetLang?: string
  bidirectional?: boolean
}

interface LangOption {
  code: string
  label: string
}

interface GlossaryTermRowProps {
  term: GlossaryTerm
  realIdx: number
  isEditing: boolean
  editForm: GlossaryTerm
  selected: boolean
  langOptions: LangOption[]
  t: (key: string, fallback?: string) => string
  onToggleSelect: (index: number) => void
  onChangeEditForm: (next: GlossaryTerm) => void
  onSaveEdit: (index: number) => void
  onCancelEdit: () => void
  onStartEdit: (term: GlossaryTerm, index: number) => void
  onDelete: (index: number) => void
  onToggleBidirectional: (term: GlossaryTerm, index: number) => void
}

export const GlossaryTermRow: React.FC<GlossaryTermRowProps> = React.memo(({
  term,
  realIdx,
  isEditing,
  editForm,
  selected,
  langOptions,
  t,
  onToggleSelect,
  onChangeEditForm,
  onSaveEdit,
  onCancelEdit,
  onStartEdit,
  onDelete,
  onToggleBidirectional,
}) => {
  const directionArrow = term.bidirectional ? '↔' : '→'

  return (
    <div className="hp-group">
      {isEditing ? (
        <div style={{ padding: '10px 14px', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input className="hp-search" value={editForm.source}
            onChange={(e) => onChangeEditForm({ ...editForm, source: e.target.value })}
            style={{ width: 140, height: 28, fontSize: 12 }} />
          <input className="hp-search" value={editForm.target}
            onChange={(e) => onChangeEditForm({ ...editForm, target: e.target.value })}
            style={{ width: 140, height: 28, fontSize: 12 }} />
          <select className="stb-select" value={editForm.sourceLang || ''}
            onChange={(e) => onChangeEditForm({ ...editForm, sourceLang: e.target.value })}
            style={{ height: 28, fontSize: 11 }}>
            {langOptions.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <select className="stb-select" value={editForm.targetLang || ''}
            onChange={(e) => onChangeEditForm({ ...editForm, targetLang: e.target.value })}
            style={{ height: 28, fontSize: 11 }}>
            {langOptions.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input type="checkbox" checked={Boolean(editForm.bidirectional)}
              onChange={(e) => onChangeEditForm({ ...editForm, bidirectional: e.target.checked })} />
            <span>{editForm.bidirectional ? `↔ ${t('glossary.bidirectional', 'Bidirectional')}` : `→ ${t('glossary.one_way', 'One-way')}`}</span>
          </label>
          <button className="s-btn s-btn--primary" onClick={() => onSaveEdit(realIdx)} style={{ height: 26, fontSize: 11 }}>{t('glossary.save')}</button>
          <button className="s-btn s-btn--danger" onClick={onCancelEdit} style={{ height: 26, fontSize: 11 }}>{t('glossary.cancel')}</button>
        </div>
      ) : (
        <div className="hp-group-header">
          <div className="hp-group-left">
            <input
              type="checkbox"
              checked={selected}
              onChange={() => onToggleSelect(realIdx)}
              aria-label={t('glossary.select_term', 'Select term')}
              style={{ marginRight: 8, cursor: 'pointer' }}
            />
            <span className="hp-group-icon" style={{ display: 'flex', alignItems: 'center', color: 'var(--accent)' }}>
              <BookIcon size={15} />
            </span>
            <span className="hp-group-name" style={{ fontSize: 13, marginLeft: 6 }}>
              <span style={{ color: 'var(--text-secondary)' }}>{term.source}</span>
              <button
                type="button"
                onClick={() => onToggleBidirectional(term, realIdx)}
                title={t('glossary.toggle_direction_hint', 'Click to switch between bidirectional (↔) and one-way (→)')}
                aria-label={term.bidirectional ? t('glossary.bidirectional', 'Bidirectional') : t('glossary.one_way', 'One-way')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: '0 6px',
                  fontSize: 13,
                  fontWeight: term.bidirectional ? 600 : 400,
                  color: term.bidirectional ? 'var(--accent)' : 'var(--text-muted)',
                }}
              >
                {directionArrow}
              </button>
              <span>{term.target}</span>
            </span>
          </div>
          <div className="hp-group-right">
            {(term.sourceLang || term.targetLang) && (
              <span className="hp-group-count">{term.sourceLang || 'General'} {directionArrow} {term.targetLang || 'General'}</span>
            )}
            <button className="stb-btn" onClick={() => onStartEdit(term, realIdx)} style={{ display: 'flex', alignItems: 'center', padding: 5 }} title="Edit">
              <EditIcon size={14} />
            </button>
            <button className="stb-btn" onClick={() => onDelete(realIdx)} style={{ display: 'flex', alignItems: 'center', padding: 5, color: '#ef4444' }} title="Delete">
              <TrashIcon size={14} />
            </button>
          </div>
        </div>
      )}
    </div>
  )
})
