import type { HistoryEntry } from '../types'

/** Emergency export of loaded rows only; the daemon handles complete exports. */
export function exportLoadedHistory(entries: HistoryEntry[], format: 'txt' | 'json' | 'srt'): string {
  const rows = [...entries].sort((a, b) => a.timestamp.localeCompare(b.timestamp) || (a.id ?? 0) - (b.id ?? 0))
  if (format === 'json') return JSON.stringify(rows, null, 2)
  if (format === 'txt') return rows.map(e => `[${e.timestamp}] ${e.source_lang || '?'} → ${e.target_lang || '?'}\n${e.source_text}\n${e.translated_text}\n---`).join('\n')
  const time = (value: number) => {
    const ms = Math.max(0, Math.round(value))
    return `${String(Math.floor(ms / 3600000)).padStart(2, '0')}:${String(Math.floor(ms % 3600000 / 60000)).padStart(2, '0')}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`
  }
  const base = Date.parse(rows[0]?.timestamp.replace(' ', 'T') || '')
  let previousEnd = 0
  return rows.map((entry, i) => {
    const hasTiming = Number.isFinite(entry.start_ms) && Number.isFinite(entry.end_ms) && entry.start_ms! >= 0 && entry.end_ms! > entry.start_ms!
    const elapsed = Date.parse(entry.timestamp.replace(' ', 'T')) - base
    const start = hasTiming ? entry.start_ms! : Math.max(previousEnd, Number.isFinite(elapsed) ? elapsed : 0)
    const end = hasTiming ? entry.end_ms! : start + 3000
    previousEnd = end
    const text = Array.from(new Set([entry.translated_text, entry.source_text].filter(Boolean))).join('\n')
    return `${i + 1}\n${time(start)} --> ${time(end)}\n${text}\n\n`
  }).join('')
}
