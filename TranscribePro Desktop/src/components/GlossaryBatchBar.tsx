import React from 'react'

interface GlossaryBatchBarProps {
  selectedCount: number
  allFilteredSelected: boolean
  onToggleSelectAll: () => void
  onBatchDelete: () => void
  onClearSelection: () => void
  t: (key: string, fallback?: string, vars?: Record<string, string | number>) => string
}

export const GlossaryBatchBar: React.FC<GlossaryBatchBarProps> = ({
  selectedCount,
  allFilteredSelected,
  onToggleSelectAll,
  onBatchDelete,
  onClearSelection,
  t,
}) => {
  // Show the selection bar only while rows are selected to keep the list uncluttered at rest.
  if (selectedCount === 0) return null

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
      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
        {t('glossary.selected_count', '{n} selected', { n: selectedCount })}
      </span>
      <button
        type="button"
        className="hp-btn hp-btn--exp"
        onClick={onBatchDelete}
        style={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}
      >
        {t('glossary.delete_selected', 'Delete selected ({n})', { n: selectedCount })}
      </button>
      <button
        type="button"
        className="hp-btn hp-btn--exp"
        onClick={onClearSelection}
        style={{ marginLeft: 'auto' }}
      >
        {t('glossary.clear_selection', 'Cancel selection')}
      </button>
    </div>
  )
}
