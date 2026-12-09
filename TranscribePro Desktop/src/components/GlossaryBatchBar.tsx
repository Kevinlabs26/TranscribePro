import React from 'react'

interface GlossaryBatchBarProps {
  totalCount: number
  selectedCount: number
  allFilteredSelected: boolean
  onToggleSelectAll: () => void
  onBatchDelete: () => void
  onClearAll: () => void
  t: (key: string, fallback?: string, vars?: Record<string, string | number>) => string
}

export const GlossaryBatchBar: React.FC<GlossaryBatchBarProps> = ({
  totalCount,
  selectedCount,
  allFilteredSelected,
  onToggleSelectAll,
  onBatchDelete,
  onClearAll,
  t,
}) => {
  if (totalCount === 0) return null

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        flexWrap: 'wrap',
        padding: '6px 12px',
        marginBottom: 8,
        background: 'var(--bg-card)',
        border: '1px solid var(--border)',
        borderRadius: 8,
      }}
    >
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
        <input type="checkbox" checked={allFilteredSelected} onChange={onToggleSelectAll} />
        <span>{t('glossary.select_all', 'Select all')}</span>
      </label>
      {selectedCount > 0 && (
        <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
          {t('glossary.selected_count', '{n} selected', { n: selectedCount })}
        </span>
      )}
      <button
        type="button"
        className="hp-btn hp-btn--exp"
        disabled={selectedCount === 0}
        onClick={onBatchDelete}
        style={{
          color: selectedCount > 0 ? '#ef4444' : 'var(--text-muted)',
          borderColor: selectedCount > 0 ? 'rgba(239,68,68,0.4)' : undefined,
          cursor: selectedCount > 0 ? 'pointer' : 'not-allowed',
        }}
      >
        {t('glossary.delete_selected', 'Delete selected ({n})', { n: selectedCount })}
      </button>
      <button
        type="button"
        className="hp-btn hp-btn--exp"
        onClick={onClearAll}
        style={{ marginLeft: 'auto', color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}
      >
        {t('glossary.clear_all', 'Clear all')}
      </button>
    </div>
  )
}
