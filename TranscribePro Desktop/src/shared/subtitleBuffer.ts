import type { SubtitleEntry } from '../types'

export const MAX_LIVE_SUBTITLE_ENTRIES = 600

/** Insert or update one live subtitle while bounding map growth for long sessions. */
export function upsertBoundedSubtitle(
  map: Map<number, SubtitleEntry>,
  entry: SubtitleEntry,
  maxEntries: number = MAX_LIVE_SUBTITLE_ENTRIES,
): void {
  map.set(entry.sentenceId, entry)
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value
    if (oldestKey === undefined) break
    map.delete(oldestKey)
  }
}
