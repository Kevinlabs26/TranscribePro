import React, { useState } from 'react'
import { EditIcon, StarIcon, TrashIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import type { CategorySelection, PhraseCategory } from './types'

interface CategorySidebarProps {
  categories: PhraseCategory[]
  totalCount: number
  favoriteCount: number
  selected: CategorySelection
  onSelect: (selection: CategorySelection) => void
  onAdd: (name: string) => Promise<void>
  onRename: (id: number, name: string) => Promise<void>
  onDelete: (id: number) => Promise<void>
}

export const CategorySidebar: React.FC<CategorySidebarProps> = ({
  categories, totalCount, favoriteCount, selected, onSelect, onAdd, onRename, onDelete,
}) => {
  const { t } = useTranslation()
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')

  const handleCreate = async (event: React.FormEvent) => {
    event.preventDefault()
    const clean = newName.trim()
    if (!clean) return
    setNewName('')
    await onAdd(clean)
  }

  const commitRename = async (id: number) => {
    const clean = editName.trim()
    setEditingId(null)
    if (clean) await onRename(id, clean)
  }

  return (
    <aside className="ph-sidebar" aria-label={t('phrases.categories', 'Categories')}>
      <div className="ph-cat-list">
        <button type="button" className={`ph-cat-item${selected === 'all' ? ' is-active' : ''}`} onClick={() => onSelect('all')}>
          <span>{t('phrases.all', 'All')}</span>
          <span className="ph-badge">{totalCount}</span>
        </button>
        <button type="button" className={`ph-cat-item${selected === 'favorites' ? ' is-active' : ''}`} onClick={() => onSelect('favorites')}>
          <span className="ph-cat-label"><StarIcon size={12} /> {t('phrases.favorites', 'Favorites')}</span>
          <span className="ph-badge">{favoriteCount}</span>
        </button>
        <div className="ph-cat-divider" />
        {categories.map((cat) => (
          <div key={cat.id} className={`ph-cat-row${selected === cat.id ? ' is-active' : ''}`}>
            {editingId === cat.id ? (
              <input
                className="ph-cat-edit"
                value={editName}
                autoFocus
                onChange={(e) => setEditName(e.target.value)}
                onBlur={() => { void commitRename(cat.id) }}
                onKeyDown={(e) => { if (e.key === 'Enter') void commitRename(cat.id); if (e.key === 'Escape') setEditingId(null) }}
              />
            ) : (
              <button type="button" className="ph-cat-item" onClick={() => onSelect(cat.id)}>
                <span className="ph-cat-name">{cat.name}</span>
                <span className="ph-badge">{cat.phrase_count}</span>
              </button>
            )}
            <div className="ph-cat-ops">
              <button type="button" className="ph-icon-btn" title={t('phrases.rename_category', 'Rename')} onClick={() => { setEditingId(cat.id); setEditName(cat.name) }}>
                <EditIcon size={12} />
              </button>
              <button type="button" className="ph-icon-btn is-danger" title={t('phrases.delete_category', 'Delete category')} onClick={() => { void onDelete(cat.id) }}>
                <TrashIcon size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <form className="ph-cat-add" onSubmit={(e) => { void handleCreate(e) }}>
        <input
          className="ph-input"
          placeholder={t('phrases.new_category_placeholder', 'New category…')}
          value={newName}
          maxLength={60}
          onChange={(e) => setNewName(e.target.value)}
        />
        <button type="submit" className="ph-btn ph-btn--ghost" disabled={!newName.trim()}>+</button>
      </form>
    </aside>
  )
}
