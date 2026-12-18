import React, { useEffect, useState } from 'react'
import { EditIcon, StarIcon, TrashIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import type { CategorySelection, PhraseCategory, PhraseDragState } from './types'

type SidebarHover =
  | { type: 'favorites' }
  | { type: 'folder'; id: number }
  | { type: 'reorder'; id: number; placeAfter: boolean }
  | null

interface CategorySidebarProps {
  categories: PhraseCategory[]
  totalCount: number
  favoriteCount: number
  selected: CategorySelection
  dragState?: PhraseDragState
  onSelect: (selection: CategorySelection) => void
  onAdd: (name: string) => Promise<void>
  onRename: (id: number, name: string) => Promise<void>
  onDelete: (id: number) => Promise<void>
  onStartCategoryDrag?: (catId: number) => void
  onEndDrag?: () => void
  onDropPhraseToCategory?: (phraseId: number, categoryId: number) => void
  onDropPhraseToFavorites?: (phraseId: number) => void
  onReorderCategory?: (draggedCatId: number, targetCatId: number, placeAfter: boolean) => void
}

export const CategorySidebar: React.FC<CategorySidebarProps> = ({
  categories, totalCount, favoriteCount, selected, dragState = null,
  onSelect, onAdd, onRename, onDelete,
  onStartCategoryDrag, onEndDrag, onDropPhraseToCategory, onDropPhraseToFavorites, onReorderCategory,
}) => {
  const { t } = useTranslation()
  const [newName, setNewName] = useState('')
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editName, setEditName] = useState('')
  const [hoverTarget, setHoverTarget] = useState<SidebarHover>(null)

  useEffect(() => {
    if (!dragState) setHoverTarget(null)
  }, [dragState])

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

  const calcAfter = (e: React.DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientY >= rect.top + rect.height / 2
  }

  const clearLeave = (e: React.DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setHoverTarget(null)
  }

  const handleRowDragOver = (catId: number, e: React.DragEvent<HTMLDivElement>) => {
    if (!dragState) return
    if (dragState.kind === 'phrase') {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      setHoverTarget((prev) => (prev?.type === 'folder' && prev.id === catId ? prev : { type: 'folder', id: catId }))
    } else if (dragState.kind === 'category' && dragState.id !== catId) {
      e.preventDefault()
      e.dataTransfer.dropEffect = 'move'
      const nextAfter = calcAfter(e)
      setHoverTarget((prev) => (
        prev?.type === 'reorder' && prev.id === catId && prev.placeAfter === nextAfter
          ? prev
          : { type: 'reorder', id: catId, placeAfter: nextAfter }
      ))
    }
  }

  const handleRowDrop = (catId: number, e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    const placeAfter = calcAfter(e)
    setHoverTarget(null)
    if (dragState?.kind === 'phrase') onDropPhraseToCategory?.(dragState.id, catId)
    else if (dragState?.kind === 'category' && dragState.id !== catId) onReorderCategory?.(dragState.id, catId, placeAfter)
    onEndDrag?.()
  }

  return (
    <aside className="ph-sidebar" aria-label={t('phrases.categories', 'Categories')}>
      <div className="ph-cat-list">
        <button type="button" className={`ph-cat-item${selected === 'all' ? ' is-active' : ''}`} onClick={() => onSelect('all')}>
          <span>{t('phrases.all', 'All')}</span>
          <span className="ph-badge">{totalCount}</span>
        </button>
        <button
          type="button"
          className={`ph-cat-item${selected === 'favorites' ? ' is-active' : ''}${hoverTarget?.type === 'favorites' ? ' is-drop-target' : ''}`}
          onClick={() => onSelect('favorites')}
          onDragOver={(e) => {
            if (dragState?.kind !== 'phrase') return
            e.preventDefault()
            e.dataTransfer.dropEffect = 'move'
            setHoverTarget((prev) => (prev?.type === 'favorites' ? prev : { type: 'favorites' }))
          }}
          onDragLeave={clearLeave}
          onDrop={(e) => {
            e.preventDefault()
            setHoverTarget(null)
            if (dragState?.kind === 'phrase') onDropPhraseToFavorites?.(dragState.id)
            onEndDrag?.()
          }}
        >
          <span className="ph-cat-label"><StarIcon size={12} /> {t('phrases.favorites', 'Favorites')}</span>
          <span className="ph-badge">{favoriteCount}</span>
        </button>
        <div className="ph-cat-divider" />
        {categories.map((cat) => {
          const isFolderDrop = hoverTarget?.type === 'folder' && hoverTarget.id === cat.id
          const reorderCls = hoverTarget?.type === 'reorder' && hoverTarget.id === cat.id
            ? (hoverTarget.placeAfter ? ' is-drop-after' : ' is-drop-before') : ''
          const isDragging = dragState?.kind === 'category' && dragState.id === cat.id
          return (
            <div
              key={cat.id}
              draggable={editingId !== cat.id && Boolean(onStartCategoryDrag)}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move'
                e.dataTransfer.setData('text/plain', `category:${cat.id}`)
                onStartCategoryDrag?.(cat.id)
              }}
              onDragOver={(e) => handleRowDragOver(cat.id, e)}
              onDragLeave={clearLeave}
              onDrop={(e) => handleRowDrop(cat.id, e)}
              onDragEnd={() => { setHoverTarget(null); onEndDrag?.() }}
              className={`ph-cat-row${selected === cat.id ? ' is-active' : ''}${isDragging ? ' is-dragging' : ''}${isFolderDrop ? ' is-drop-target' : ''}${reorderCls}`}
            >
              {editingId !== cat.id && onStartCategoryDrag && (
                <span className="ph-drag-handle ph-drag-handle--cat" aria-hidden="true">⋮⋮</span>
              )}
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
          )
        })}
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
