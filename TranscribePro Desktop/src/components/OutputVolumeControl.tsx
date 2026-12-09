import React from 'react'
import { useTranslation } from '../i18n'

interface OutputVolumeControlProps {
  volume: number
  muted: boolean
  disabled?: boolean
  onToggleMute: () => void
  onVolumeChange: (nextVolume: number) => void
  onVolumeCommit: (nextVolume: number) => void
}

/** Compact inline speaker mute + gain slider for outgoing voice playback. */
export const OutputVolumeControl: React.FC<OutputVolumeControlProps> = ({
  volume,
  muted,
  disabled = false,
  onToggleMute,
  onVolumeChange,
  onVolumeCommit,
}) => {
  const { t } = useTranslation()
  const effectiveMuted = muted || volume <= 0
  const muteLabel = effectiveMuted
    ? t('console.output_unmute', 'Unmute voice output')
    : t('console.output_mute', 'Mute voice output')

  return (
    <div className="ctrl-volume-group" aria-label={t('console.output_volume', 'Output volume')}>
      <button
        type="button"
        className={`ctrl-volume-mute${effectiveMuted ? ' is-muted' : ''}`}
        aria-label={muteLabel}
        aria-pressed={effectiveMuted}
        title={muteLabel}
        disabled={disabled}
        onClick={onToggleMute}
      >
        <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
          <path
            d="M11 5L6 9H2v6h4l5 4V5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          {effectiveMuted ? (
            <path
              d="M22 9l-6 6M16 9l6 6"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          ) : (
            <path
              d="M15.5 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
          )}
        </svg>
      </button>
      <input
        type="range"
        className="ctrl-volume-slider"
        min={0}
        max={100}
        step={5}
        value={effectiveMuted ? 0 : volume}
        disabled={disabled}
        aria-label={t('console.output_volume', 'Output volume')}
        onChange={(event) => onVolumeChange(Number(event.target.value))}
        onMouseUp={(event) => onVolumeCommit(Number((event.target as HTMLInputElement).value))}
        onKeyUp={(event) => onVolumeCommit(Number((event.target as HTMLInputElement).value))}
      />
      <span className="ctrl-volume-value">
        {effectiveMuted ? t('console.output_muted_short', 'Muted') : `${volume}%`}
      </span>
    </div>
  )
}
