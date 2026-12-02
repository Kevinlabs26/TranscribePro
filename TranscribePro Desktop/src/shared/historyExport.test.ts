import { expect, it } from 'vitest'
import type { HistoryEntry } from '../types'
import { exportLoadedHistory } from './historyExport'

it('exports loaded history chronologically with real SRT times beyond a minute', () => {
  const older: HistoryEntry = { id: 1, timestamp: '2026-10-04 12:00:00', source_text: 'hello', translated_text: '你好', source_lang: 'en', target_lang: 'zh', direction: 'receive', session_id: 'test', session_name: 'test', start_ms: 61234, end_ms: 65789 }
  const newer = { ...older, id: 2, timestamp: '2026-10-04 12:00:10', source_text: 'bye', translated_text: '再见', start_ms: 3600123, end_ms: 3604123 }
  expect(exportLoadedHistory([newer, older], 'srt')).toBe('1\n00:01:01,234 --> 00:01:05,789\n你好\nhello\n\n2\n01:00:00,123 --> 01:00:04,123\n再见\nbye\n\n')
  expect(JSON.parse(exportLoadedHistory([newer, older], 'json')).map((e: HistoryEntry) => e.id)).toEqual([1, 2])
  expect(exportLoadedHistory([older], 'txt')).toContain('hello\n你好\n---')
  expect(exportLoadedHistory([older, { ...newer, start_ms: undefined, end_ms: undefined }], 'srt')).toContain('00:01:05,789 --> 00:01:08,789')
})
