import React from 'react'
import { EditIcon, PlayIcon, SpeakerIcon, StarIcon, StopIcon, TrashIcon } from '../../components/Icons'
import { useTranslation } from '../../i18n'
import type { PhraseItem, PhrasePlayMode } from './types'

interface PhraseCardProps {
  item: PhraseItem
  compact?: boolean
  playingMode: PhrasePlayMode | null
  onPlay: (id: number, mode: PhrasePlayMode) => void
  onStop: () => void
  onToggleFavorite: (item: PhraseItem) => void
  onEdit?: (item: PhraseItem) => void
  onDelete?: (id: number) => void
}

export const PhraseCard: React.FC<PhraseCardProps> = ({
  item, compact = false, playingMode, onPlay, onStop, onToggleFavorite, onEdit, onDelete,
}) => {
  const { t } = useTranslation()
  const isSending = playingMode === 'send'
  const isPreviewing = playingMode === 'preview'

  return (
    <div className={`ph-card${compact ? ' ph-card--compact' : ''}${playingMode ? ' is-playing' : ''}`}>
      <div className="ph-card-body">
        {!compact && (item.category_name || item.step_group) && (
          <div className="ph-card-meta">
            {item.category_name && <span className="ph-pill">{item.category_name}</span>}
            {item.step_group && <span className="ph-pill is-step">{item.step_group}</span>}
            <span className="ph-pill is-lang">{item.target_lang.toUpperCase()}</span>
          </div>
        )}
        <div className="ph-card-src">{item.source_text || item.target_text}</div>
        {item.target_text && <div className="ph-card-tgt">{item.target_text}</div>}
      </div>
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
    </div>
  )
}
