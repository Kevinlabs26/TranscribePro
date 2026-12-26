import React from 'react'
import { useTranslation } from '../i18n'
import { OutputVolumeControl } from './OutputVolumeControl'
import { buildReceiveOutputOptions } from '../shared/receivePlayback'

interface ReceivePlaybackBarProps {
  enabled: boolean
  headphones: boolean
  outputDevice: string
  volume: number
  running: boolean
  routesReady: boolean
  devices: { id: string; name: string }[]
  onToggleEnabled: (nextEnabled: boolean) => void
  onToggleHeadphones: (nextHeadphones: boolean) => void
  onSelectDevice: (nextDevice: string) => void
  onVolumeChange: (nextVolume: number) => void
  onVolumeCommit: (nextVolume: number) => void
}

/** Inline receive-direction translated speech playback toggle, headset selector, and gain control. */
export const ReceivePlaybackBar: React.FC<ReceivePlaybackBarProps> = ({
  enabled,
  headphones,
  outputDevice,
  volume,
  running,
  routesReady,
  devices,
  onToggleEnabled,
  onToggleHeadphones,
  onSelectDevice,
  onVolumeChange,
  onVolumeCommit,
}) => {
  const { t } = useTranslation()
  const options = buildReceiveOutputOptions(
    devices,
    t('console.receive_tts_default_headset', 'Default headphones / speaker'),
  )
  const effectiveDevice = outputDevice || 'system'
  const hasCurrent = options.some((opt) => opt.val === effectiveDevice)

  return (
    <div className="ctrl-field" style={{ flexWrap: 'wrap' }}>
      <label className="ctrl-transcribe-only" style={{ margin: 0 }}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={!routesReady}
          onChange={(event) => onToggleEnabled(event.target.checked)}
        />
        <span>{t('console.receive_tts_toggle', 'Speak translation')}</span>
      </label>
      {enabled && (
        <>
          <select
            className="ctrl-select ctrl-select--compact"
            aria-label={t('console.receive_tts_output', 'Listen output')}
            value={effectiveDevice}
            disabled={!routesReady || running}
            onChange={(event) => onSelectDevice(event.target.value)}
          >
            {!hasCurrent && (
              <option value={effectiveDevice}>
                {t('console.speech_device_missing', 'Saved device unavailable')}
              </option>
            )}
            {options.map((option) => (
              <option key={option.val} value={option.val}>
                {option.label}
              </option>
            ))}
          </select>
          <OutputVolumeControl
            volume={volume}
            muted={!enabled || volume <= 0}
            disabled={!routesReady}
            onToggleMute={() => onToggleEnabled(!enabled)}
            onVolumeChange={onVolumeChange}
            onVolumeCommit={onVolumeCommit}
          />
          <label
            className="ctrl-transcribe-only"
            style={{ margin: 0 }}
            title={t('console.receive_tts_headphones_hint', 'Keeps your microphone on while the translation is read aloud. Turn this off when using speakers, or the other party will hear it translated back.')}
          >
            <input
              type="checkbox"
              checked={headphones}
              disabled={!routesReady}
              onChange={(event) => onToggleHeadphones(event.target.checked)}
            />
            <span>{t('console.receive_tts_headphones', "I'm wearing headphones")}</span>
          </label>
        </>
      )}
    </div>
  )
}
