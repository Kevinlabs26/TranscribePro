/**
 * Sticky bottom audio player for RecordingsPage.
 *
 * Subscribes to playback time via useSyncExternalStore so 10-60Hz progress
 * ticks only re-render this compact bar instead of the full recordings list.
 */

import React, { useSyncExternalStore } from 'react'
import { useTranslation } from '../i18n'
import type { RecordingInfo } from '../types'
import { LoaderIcon, PauseIcon, PlayIcon } from './Icons'

export function formatPlaybackClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

export function syntheticPeaks(seed: string, barCount = 96): number[] {
  let h = 2166136261
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  const out: number[] = []
  for (let i = 0; i < barCount; i += 1) {
    h = Math.imul(h ^ (i + 1), 1664525) + 1013904223
    const n = ((h >>> 0) % 1000) / 1000
    const env = Math.sin(((i + 0.5) / barCount) * Math.PI)
    out.push(0.14 + (0.28 + 0.72 * n) * (0.45 + 0.55 * env) * 0.8)
  }
  return out
}

interface RecordingStickyPlayerProps {
  activeRec: RecordingInfo
  title: string
  isSend: boolean
  isPlaying: boolean
  isBuffering: boolean
  duration: number
  peaks: number[]
  subscribeTime: (listener: () => void) => () => void
  getTimeSec: () => number
  onTogglePlay: (filename: string) => void
  onSeek: (ratio: number) => void
  onStop: () => void
}

export const RecordingStickyPlayer: React.FC<RecordingStickyPlayerProps> = React.memo(({
  activeRec,
  title,
  isSend,
  isPlaying,
  isBuffering,
  duration,
  peaks,
  subscribeTime,
  getTimeSec,
  onTogglePlay,
  onSeek,
  onStop,
}) => {
  const { t } = useTranslation()
  const currentTime = useSyncExternalStore(subscribeTime, getTimeSec, getTimeSec)
  const effectiveDuration = duration || activeRec.duration
  const progress = duration > 0 ? currentTime / duration : 0
  const bars = peaks.length ? peaks : syntheticPeaks(activeRec.filename)

  return (
    <div className={`rec-sticky-player ${isSend ? 'is-send' : ''}`}>
      <button
        type="button"
        className="rec-cover rec-cover--sm"
        onClick={() => onTogglePlay(activeRec.filename)}
        aria-label={isPlaying ? t('recordings.pause', 'Pause') : t('recordings.play', 'Play')}
      >
        <span className="rec-cover-glyph">
          {isBuffering ? <LoaderIcon size={14} /> : isPlaying ? <PauseIcon size={14} /> : <PlayIcon size={14} />}
        </span>
      </button>
      <div className="rec-sticky-mid">
        <div className="rec-sticky-label">
          {isBuffering
            ? t('recordings.loading_play', 'Loading…')
            : isPlaying
              ? t('recordings.now_playing', 'Now playing')
              : t('recordings.paused', 'Paused')}
        </div>
        <div className="rec-sticky-title">{title}</div>
        <div className="rec-sticky-progress">
          <span>{formatPlaybackClock(currentTime)}</span>
          <div
            className="rec-wave"
            role="slider"
            tabIndex={0}
            aria-label={t('recordings.seek', 'Seek')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.max(0, Math.min(1, progress)) * 100)}
            onClick={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              onSeek((e.clientX - rect.left) / Math.max(1, rect.width))
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') onSeek(Math.min(1, progress + 0.03))
              if (e.key === 'ArrowLeft') onSeek(Math.max(0, progress - 0.03))
            }}
          >
            <div className="rec-wave-bars" aria-hidden>
              {bars.map((peak, index) => {
                const played = index / Math.max(1, (peaks.length || 72) - 1) <= progress
                return (
                  <i
                    key={index}
                    className={played ? 'is-played' : ''}
                    style={{ height: `${Math.round(18 + peak * 82)}%` }}
                  />
                )
              })}
            </div>
            <div className="rec-wave-playhead" style={{ left: `${Math.max(0, Math.min(100, progress * 100))}%` }} />
          </div>
          <span>{formatPlaybackClock(effectiveDuration)}</span>
        </div>
      </div>
      <button type="button" className="rec-sticky-stop" onClick={onStop}>
        {t('recordings.stop', 'Stop')}
      </button>
    </div>
  )
})
