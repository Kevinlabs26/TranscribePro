import React from 'react'
import { useTranslation } from '../i18n'
import { OutputVolumeControl } from './OutputVolumeControl'
import { buildReceiveOutputOptions } from '../shared/receivePlayback'

interface ReceivePlaybackBarProps {
  enabled: boolean
  outputDevice: string
  volume: number
  running: boolean
  routesReady: boolean
  devices: { id: string; name: string }[]
  onToggleEnabled: (nextEnabled: boolean) => void
  onSelectDevice: (nextDevice: string) => void
  onVolumeChange: (nextVolume: number) => void
  onVolumeCommit: (nextVolume: number) => void
}

/** Inline receive-direction translated speech playback toggle, headset selector, and gain control. */
export const ReceivePlaybackBar: React.FC<ReceivePlaybackBarProps> = ({
  enabled,
  outputDevice,
  volume,
  running,
  routesReady,
  devices,
  onToggleEnabled,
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
        </>
      )}
    </div>
  )
}
