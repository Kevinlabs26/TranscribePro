import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import type { UsageStats } from '../types'
import { useTranslation } from '../i18n'
import { ChartEmptyIcon } from '../components/Icons'
import { EmptyState } from '../components/EmptyState'

/** Local calendar date YYYY-MM-DD (avoid UTC off-by-one from toISOString). */
const toLocalDate = (d: Date) => {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

const recentDays = (count: number) => Array.from({ length: count }, (_, index) => {
  const date = new Date()
  date.setHours(12, 0, 0, 0)
  date.setDate(date.getDate() - count + index + 1)
  return toLocalDate(date)
})

type HeatCell = { key: string; day: string | null }

/**
 * Build a full rectangle: Mon-start padding + days + end padding.
 * Always length % 7 === 0 so no jagged left/right columns.
 */
const buildHeatmapCells = (days: string[]): { cells: HeatCell[]; weekPad: number; weekCount: number } => {
  if (!days.length) return { cells: [], weekPad: 0, weekCount: 0 }
  const first = new Date(`${days[0]}T12:00:00`)
  const dow = first.getDay() // 0=Sun … 6=Sat
  const weekPad = dow === 0 ? 6 : dow - 1 // Monday-first
  const cells: HeatCell[] = [
    ...Array.from({ length: weekPad }, (_, i) => ({ key: `pad-s-${i}`, day: null as string | null })),
    ...days.map((day) => ({ key: day, day })),
  ]
  const rem = cells.length % 7
  if (rem !== 0) {
    const endPad = 7 - rem
    for (let i = 0; i < endPad; i++) cells.push({ key: `pad-e-${i}`, day: null })
  }
  return { cells, weekPad, weekCount: cells.length / 7 }
}

export const StatsPage: React.FC = () => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  const [stats, setStats] = useState<UsageStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const heatmapRef = useRef<HTMLDivElement>(null)
  const [heatmapHover, setHeatmapHover] = useState<{ day: string; value: number; left: number; top: number } | null>(null)
  const [barHover, setBarHover] = useState<{ day: string; value: number; left: number; top: number } | null>(null)
  const barsRef = useRef<HTMLDivElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(false)
    try {
      const data = await api.getStats()
      setStats(data)
    } catch {
      setStats(null)
      setError(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const days = useMemo(() => recentDays(365), [])
  const trendDays = useMemo(() => recentDays(30), [])

  const daily = stats?.daily_stats || {}
  const { cells: heatCells, weekPad, weekCount } = useMemo(() => buildHeatmapCells(days), [days])

  const yearMax = useMemo(
    () => Math.max(1, ...days.map((day) => daily[day] || 0)),
    [days, daily],
  )
  const trendMax = useMemo(
    () => Math.max(1, ...trendDays.map((day) => daily[day] || 0)),
    [trendDays, daily],
  )

  const totalRequests = stats
    ? stats.asr_calls + stats.mt_calls + stats.tts_calls
    : 0

  /** usage_time like "0h 33m" counts as activity even if ASR/MT counters are still 0 */
  const hasUsageTime = (() => {
    if (!stats?.usage_time) return false
    const m = String(stats.usage_time).match(/(\d+)\s*h\s*(\d+)\s*m/i)
    if (!m) return false
    return Number(m[1]) > 0 || Number(m[2]) > 0
  })()

  /**
   * Empty only when there is truly nothing to show.
   * Note: Recordings library is separate — a WAV can exist without ASR/MT counters.
   */
  const isEmpty = stats
    && totalRequests === 0
    && Object.keys(daily).length === 0
    && !hasUsageTime

  const insights = useMemo(() => {
    if (!stats || isEmpty) return [] as string[]
    const lines: string[] = []
    const last7 = recentDays(7).reduce((s, d) => s + (daily[d] || 0), 0)
    const prev7 = recentDays(14).slice(0, 7).reduce((s, d) => s + (daily[d] || 0), 0)
    if (last7 > 0) {
      lines.push(t('stats.insight_week', 'Last 7 days activity score: {n}.', { n: last7 }))
    }
    if (prev7 > 0 && last7 > prev7 * 1.2) {
      lines.push(t('stats.insight_up', 'Usage is up vs the previous week — keep models warm / offline ASR ready.'))
    } else if (prev7 > 0 && last7 < prev7 * 0.6) {
      lines.push(t('stats.insight_down', 'Quieter week than before — a good time to clean old recordings in the library.'))
    }
    if (stats.asr_calls > 0 && stats.mt_calls > 0) {
      const ratio = Math.round((stats.mt_calls / Math.max(1, stats.asr_calls)) * 100)
      lines.push(t('stats.insight_ratio', 'MT/ASR call ratio ≈ {ratio}% — healthy if near 80–120%.', { ratio }))
    }
    if (stats.days_used > 0) {
      lines.push(t('stats.insight_days', 'Active on {n} calendar days so far.', { n: stats.days_used }))
    }
    if (!lines.length) {
      lines.push(t('stats.insight_generic', 'Keep using listen/speak sessions — richer insights appear after a few days.'))
    }
    return lines.slice(0, 3)
  }, [stats, isEmpty, daily, t])

  const formatDayLabel = (day: string) => day.slice(5)
  const monthLabel = (day: string) => day.slice(5, 7)

  // Month markers on first of each month → week column (1-based gridColumn)
  const monthMarkers = useMemo(() => {
    const markers: { week: number; label: string }[] = []
    days.forEach((day, i) => {
      if (day.slice(8, 10) === '01' || i === 0) {
        const week = Math.floor((weekPad + i) / 7) + 1
        if (!markers.length || markers[markers.length - 1].week !== week) {
          markers.push({ week, label: monthLabel(day) })
        }
      }
    })
    return markers
  }, [days, weekPad])

  if (loading) {
    return (
      <div className="sp">
        <div className="sp-loading">{t('stats.loading', 'Loading statistics...')}</div>
      </div>
    )
  }

  if (error || !stats) {
    return (
      <div className="sp">
        <div className="sp-error">
          <p>{t('stats.load_error', 'Could not load statistics. Is the engine running?')}</p>
          <button type="button" className="sp-refresh" onClick={load}>
            {t('stats.retry', 'Retry')}
          </button>
        </div>
      </div>
    )
  }

  const cards = [
    { labelKey: 'stats.time_active', value: stats.usage_time, hintKey: 'stats.time_active_hint' },
    { labelKey: 'stats.asr_calls', value: stats.asr_calls.toLocaleString(), hintKey: 'stats.asr_calls_unit' },
    { labelKey: 'stats.mt_calls', value: stats.mt_calls.toLocaleString(), hintKey: 'stats.mt_calls_unit' },
    { labelKey: 'stats.tts_calls', value: stats.tts_calls.toLocaleString(), hintKey: 'stats.tts_calls_unit' },
  ]

  return (
    <div className="sp sp-usage">
      <div className="sp-head">
        <div>
          <h2 className="sp-title">{t('stats.title', 'Usage Stats')}</h2>
          <p className="sp-desc">{t('stats.local_data_desc', 'Only counts data processed locally on this device')}</p>
        </div>
        <div className="sp-head-actions">
          {!isEmpty && <span className="sp-period">{t('stats.period_year', 'Past year')}</span>}
          <button type="button" className="sp-refresh" onClick={load} title={t('stats.refresh', 'Refresh')}>
            {t('stats.refresh', 'Refresh')}
          </button>
        </div>
      </div>

      {isEmpty ? (
        <EmptyState
          className="sp-empty-solo"
          icon={<ChartEmptyIcon size={32} />}
          title={t('stats.empty_title', 'No activity yet')}
          hint={t(
            'stats.empty_hint',
            'No recognition/translation activity yet. Start a listen or speak session and get subtitles — totals and charts appear here. (Saved recordings alone do not count as usage stats.)',
          )}
          action={
            <button type="button" className="empty-start-btn" onClick={() => void navigate('/')}>
              {t('stats.go_console', 'Open Console')}
            </button>
          }
        />
      ) : (
        <>
      {insights.length > 0 && (
        <div className="sp-insight">
          <strong>{t('stats.insights_title', 'Insights')}</strong>
          <ul className="sp-insight-list">
            {insights.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="sp-grid sp-grid--usage">
        {cards.map((card) => (
          <div key={card.labelKey} className="sp-card sp-card--usage">
            <span className="sp-card-label">{t(card.labelKey)}</span>
            <strong className="sp-card-value">{card.value}</strong>
            <span className="sp-card-sub">{t(card.hintKey)}</span>
          </div>
        ))}
      </div>

      <section className="sp-chart-card">
        <div className="sp-chart-head">
          <h3>{t('stats.heatmap_title', 'Activity heatmap')}</h3>
          <div className="sp-heat-legend">
            <span>{t('stats.heatmap_less', 'Less')}</span>
            {[.12, .3, .48, .68, .9].map((opacity) => (
              <i key={opacity} style={{ opacity }} />
            ))}
            <span>{t('stats.heatmap_more', 'More')}</span>
          </div>
        </div>

        <div ref={heatmapRef} className="sp-heatmap-wrap">
          <div
            className="sp-heatmap-months"
            style={{ gridTemplateColumns: `repeat(${Math.max(weekCount, 1)}, minmax(0, 1fr))` }}
          >
            {monthMarkers.map((m) => (
              <span
                key={`${m.week}-${m.label}`}
                className="sp-heat-month-label"
                style={{ gridColumn: m.week }}
              >
                {m.label}
              </span>
            ))}
          </div>
          <div
            className="sp-heatmap"
            style={{ gridTemplateColumns: `repeat(${Math.max(weekCount, 1)}, minmax(0, 1fr))` }}
          >
            {heatCells.map((cell) => {
              if (!cell.day) {
                // Out-of-range pad — solid muted cell so rectangle has no holes
                return <span key={cell.key} className="sp-heat-cell sp-heat-cell--pad" aria-hidden />
              }
              const value = daily[cell.day] || 0
              const active = value > 0
              return (
                <span
                  key={cell.key}
                  className={`sp-heat-cell ${active ? 'sp-heat-cell--active' : 'sp-heat-cell--empty'}`}
                  style={active ? { opacity: 0.35 + (value / yearMax) * 0.65 } : undefined}
                  onMouseEnter={(event) => {
                    const parent = heatmapRef.current?.getBoundingClientRect()
                    const rect = event.currentTarget.getBoundingClientRect()
                    if (parent) {
                      setHeatmapHover({
                        day: cell.day!,
                        value,
                        left: rect.left - parent.left + rect.width / 2,
                        top: rect.top - parent.top,
                      })
                    }
                  }}
                  onMouseLeave={() => setHeatmapHover(null)}
                />
              )
            })}
          </div>
          {heatmapHover && (
            <div
              className="sp-heat-tooltip"
              style={{ left: heatmapHover.left, top: heatmapHover.top }}
            >
              {t('stats.heatmap_tooltip', '{date} · {value} calls', {
                date: heatmapHover.day,
                value: heatmapHover.value,
              })}
            </div>
          )}
        </div>

        <div className="sp-chart-head sp-chart-head--trend">
          <h3>{t('stats.trend_title', 'Daily trend')}</h3>
          <span>{t('stats.trend_label', 'Process count')} · {t('stats.period_30d', 'Last 30 days')}</span>
        </div>
        <div className="sp-bars-wrap" ref={barsRef}>
          <div className="sp-bars">
            {trendDays.map((day) => {
              const value = daily[day] || 0
              const height = Math.max(value ? 8 : 2, (value / trendMax) * 100)
              return (
                <div
                  key={day}
                  className="sp-bar-wrap"
                  onMouseEnter={(event) => {
                    const parent = barsRef.current?.getBoundingClientRect()
                    const rect = event.currentTarget.getBoundingClientRect()
                    if (parent) {
                      setBarHover({
                        day,
                        value,
                        left: rect.left - parent.left + rect.width / 2,
                        top: rect.top - parent.top,
                      })
                    }
                  }}
                  onMouseLeave={() => setBarHover(null)}
                >
                  <span className="sp-bar" style={{ height: `${height}%` }} />
                </div>
              )
            })}
          </div>
          {barHover && (
            <div
              className="sp-heat-tooltip sp-bar-tooltip"
              style={{ left: barHover.left, top: barHover.top }}
            >
              {t('stats.bar_tooltip', '{date}: {value} calls', {
                date: barHover.day,
                value: barHover.value,
              })}
            </div>
          )}
          <div className="sp-bars-xaxis">
            {trendDays
              .filter((_, i) => i % 7 === 0 || i === trendDays.length - 1)
              .map((day) => (
                <span key={day} className="sp-bar-axis-label">{formatDayLabel(day)}</span>
              ))}
          </div>
        </div>
      </section>

      <section className="sp-detail">
        <div className="sp-detail-header">
          <h3>{t('stats.detail_title', 'Detail')}</h3>
          <span className="sp-detail-badge">{t('stats.local_data', 'Local data')}</span>
        </div>
        <div className="sp-detail-grid">
          <span>{t('stats.detail_first_use', 'First use')}</span>
          <strong>{stats.first_use || '—'}</strong>
          <span>{t('stats.days_used', 'Days used')}</span>
          <strong>{t('stats.days_unit', '{count} days', { count: stats.days_used ?? 0 })}</strong>
          <span>{t('stats.detail_src_chars', 'Source characters')}</span>
          <strong>{stats.source_chars.toLocaleString()}</strong>
          <span>{t('stats.detail_tgt_chars', 'Translated characters')}</span>
          <strong>{stats.translated_chars.toLocaleString()}</strong>
          <span>{t('stats.detail_calls', 'Total API calls')}</span>
          <strong>{totalRequests.toLocaleString()}</strong>
        </div>
      </section>
        </>
      )}
    </div>
  )
}
