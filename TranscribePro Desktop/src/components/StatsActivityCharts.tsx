/**
 * Activity heatmap and 30-day trend bar chart for StatsPage.
 *
 * Isolates hover tooltip state here so moving the pointer across 371 cells
 * never re-renders the parent summary cards or detail table.
 */

import React, { useMemo, useRef, useState } from 'react'

export interface HeatCell {
  key: string
  day: string | null
}

interface HoverPoint {
  day: string
  value: number
  left: number
  top: number
}

interface StatsActivityChartsProps {
  daily: Record<string, number>
  heatCells: HeatCell[]
  weekCount: number
  monthMarkers: { week: number; label: string }[]
  yearMax: number
  trendDays: string[]
  trendMax: number
  t: (key: string, fallback?: string, vars?: Record<string, any>) => string
}

const formatDayLabel = (day: string) => day.slice(5)

export const StatsActivityCharts = React.memo<StatsActivityChartsProps>(function StatsActivityCharts({
  daily,
  heatCells,
  weekCount,
  monthMarkers,
  yearMax,
  trendDays,
  trendMax,
  t,
}) {
  const heatmapRef = useRef<HTMLDivElement>(null)
  const barsRef = useRef<HTMLDivElement>(null)
  const [heatmapHover, setHeatmapHover] = useState<HoverPoint | null>(null)
  const [barHover, setBarHover] = useState<HoverPoint | null>(null)

  const xAxisLabels = useMemo(
    () => trendDays.filter((_, index) => index % 7 === 0 || index === trendDays.length - 1),
    [trendDays],
  )

  const handleHeatmapOver = (event: React.MouseEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-day]')
    if (!cell || !heatmapRef.current) return
    const day = cell.dataset.day
    if (!day) return
    const value = Number(cell.dataset.value || 0)
    const parent = heatmapRef.current.getBoundingClientRect()
    const rect = cell.getBoundingClientRect()
    setHeatmapHover((prev) => {
      const left = rect.left - parent.left + rect.width / 2
      const top = rect.top - parent.top
      if (prev && prev.day === day && prev.value === value && prev.left === left && prev.top === top) {
        return prev
      }
      return { day, value, left, top }
    })
  }

  return (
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
          onMouseOver={handleHeatmapOver}
          onMouseLeave={() => setHeatmapHover(null)}
        >
          {heatCells.map((cell) => {
            if (!cell.day) {
              return <span key={cell.key} className="sp-heat-cell sp-heat-cell--pad" aria-hidden />
            }
            const value = daily[cell.day] || 0
            const active = value > 0
            return (
              <span
                key={cell.key}
                data-day={cell.day}
                data-value={value}
                className={`sp-heat-cell ${active ? 'sp-heat-cell--active' : 'sp-heat-cell--empty'}`}
                style={active ? { opacity: 0.35 + (value / yearMax) * 0.65 } : undefined}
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
          {xAxisLabels.map((day) => (
            <span key={day} className="sp-bar-axis-label">{formatDayLabel(day)}</span>
          ))}
        </div>
      </div>
    </section>
  )
})
