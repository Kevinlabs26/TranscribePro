import React from 'react'
import { EditIcon, PlayIcon, RefreshIcon, SpeakerIcon, StarIcon, StopIcon, TrashIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import type { PhraseItem, PhrasePlayMode } from './types'

interface PhraseCardProps {
  item: PhraseItem
  compact?: boolean
  playingMode: PhrasePlayMode | null
  selected?: boolean
  selectionMode?: boolean
  dragActive?: boolean
  dropPosition?: 'before' | 'after' | null
  onPlay: (id: number, mode: PhrasePlayMode, forceRefresh?: boolean) => void
  onStop: () => void
  onToggleFavorite: (item: PhraseItem) => void
  onToggleSelect?: (id: number) => void
  onEdit?: (item: PhraseItem) => void
  onDelete?: (id: number) => void
  onDragStartCard?: (id: number, e: React.DragEvent) => void
  onDragOverCard?: (id: number, placeAfter: boolean, e: React.DragEvent) => void
  onDropOnCard?: (id: number, placeAfter: boolean, e: React.DragEvent) => void
  onDragEndCard?: () => void
}

export const PhraseCard: React.FC<PhraseCardProps> = ({
  item, compact = false, playingMode, selected = false, selectionMode = false, dragActive = false, dropPosition = null,
  onPlay, onStop, onToggleFavorite, onToggleSelect, onEdit, onDelete,
  onDragStartCard, onDragOverCard, onDropOnCard, onDragEndCard,
}) => {
  const { t } = useTranslation()
  const isSending = playingMode === 'send'
  const isPreviewing = playingMode === 'preview'
  const canDrag = !compact && Boolean(onDragStartCard)
  const calcAfter = (e: React.DragEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return e.clientY >= rect.top + rect.height / 2
  }
  const dropCls = dropPosition === 'before' ? ' is-drop-before' : dropPosition === 'after' ? ' is-drop-after' : ''

  const actionControls = (
    <div className="ph-card-actions">
      <button
        type="button"
        className={`ph-play-btn${isSending ? ' is-stop' : ''}`}
        title={isSending ? t('phrases.stop_esc', 'Stop (Esc)') : t('phrases.play_send', 'Speak to call')}
        onClick={() => (isSending ? onStop() : onPlay(item.id, 'send'))}
      >
        {isSending ? <StopIcon size={13} /> : <PlayIcon size={13} />}
        <span>{isSending ? t('phrases.stop_short', 'Stop') : t('phrases.play_send_short', 'Play')}</span>
      </button>
      <button
        type="button"
        className={`ph-icon-btn${isPreviewing ? ' is-active' : ''}`}
        title={t('phrases.preview_local', 'Preview in headphones')}
        onClick={() => (isPreviewing ? onStop() : onPlay(item.id, 'preview'))}
      >
        {isPreviewing ? <StopIcon size={13} /> : <SpeakerIcon size={13} />}
      </button>
      {!compact && (
        <>
          <button
            type="button"
            className="ph-icon-btn"
            title={t('phrases.regenerate_audio', 'Regenerate voice')}
            onClick={() => onPlay(item.id, 'preview', true)}
          >
            <RefreshIcon size={12} />
          </button>
          <button
            type="button"
            className={`ph-icon-btn${item.favorite ? ' is-fav' : ''}`}
            title={t('phrases.favorites', 'Favorites')}
            onClick={() => onToggleFavorite(item)}
          >
            <StarIcon size={13} />
          </button>
          {onEdit && (
            <button type="button" className="ph-icon-btn" title={t('phrases.edit', 'Edit')} onClick={() => onEdit(item)}>
              <EditIcon size={13} />
            </button>
          )}
          {onDelete && (
            <button type="button" className="ph-icon-btn is-danger" title={t('phrases.delete', 'Delete')} onClick={() => onDelete(item.id)}>
              <TrashIcon size={13} />
            </button>
          )}
        </>
      )}
    </div>
  )

  return (
    <div
      className={`ph-card${compact ? ' ph-card--compact' : ''}${selected ? ' is-selected' : ''}${playingMode ? ' is-playing' : ''}${dragActive ? ' is-dragging' : ''}${dropCls}`}
      draggable={canDrag}
      onDragStart={(e) => onDragStartCard?.(item.id, e)}
      onDragOver={(e) => onDragOverCard?.(item.id, calcAfter(e), e)}
      onDrop={(e) => onDropOnCard?.(item.id, calcAfter(e), e)}
      onDragEnd={() => onDragEndCard?.()}
    >
      {!compact && (
        <div className="ph-card-head">
          <div className="ph-card-head-left">
            {canDrag && <span className="ph-drag-handle" aria-hidden="true">⋮⋮</span>}
            {selectionMode && onToggleSelect && (
              <input
                type="checkbox"
                className="ph-card-check is-visible"
                checked={selected}
                aria-label={t('phrases.select_phrase', 'Select phrase')}
                onChange={() => onToggleSelect(item.id)}
                onClick={(e) => e.stopPropagation()}
              />
            )}
            <div className="ph-card-meta">
              {item.category_name && <span className="ph-pill">{item.category_name}</span>}
              {item.step_group && <span className="ph-pill is-step">{item.step_group}</span>}
              <span className="ph-pill is-lang">{item.target_lang.toUpperCase()}</span>
            </div>
          </div>
          {actionControls}
        </div>
      )}
      <div className="ph-card-body">
        <div className="ph-card-src">{item.source_text || item.target_text}</div>
        {item.target_text && <div className="ph-card-tgt">{item.target_text}</div>}
      </div>
      {compact && actionControls}
    </div>
  )
}
