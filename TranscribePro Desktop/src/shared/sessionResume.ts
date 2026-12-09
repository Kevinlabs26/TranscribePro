import type { SubtitleEntry } from '../types'

/** Sessions stopped longer than 2 hours default to starting a new session. */
export const RESUME_STALE_MS = 2 * 60 * 60 * 1000

export interface ResumableSession {
  sessionId: string
  sessionName: string
  endedAt: number
  sentenceCount: number
}

export type ResumePrimaryMode = 'fresh' | 'resume_primary' | 'new_primary'

export function isResumeDivider(entry: Pick<SubtitleEntry, 'entryKind'>): boolean {
  return entry.entryKind === 'resume_divider'
}

export function countRealSubtitles(entries: SubtitleEntry[]): number {
  let total = 0
  for (const entry of entries) {
    if (!isResumeDivider(entry)) total += 1
  }
  return total
}

export function resolveResumeActionMode(
  session: ResumableSession | null | undefined,
  hasSubtitles: boolean,
  nowMs: number = Date.now(),
): ResumePrimaryMode {
  if (!session?.sessionId || !hasSubtitles) return 'fresh'
  const ageMs = nowMs - session.endedAt
  return ageMs <= RESUME_STALE_MS ? 'resume_primary' : 'new_primary'
}
