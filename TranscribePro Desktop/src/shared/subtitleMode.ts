export const SUBTITLE_MODES = ['bilingual', 'side_by_side', 'source_only', 'target_only'] as const
export type SubtitleMode = typeof SUBTITLE_MODES[number]

export function normalizeSubtitleMode(mode: string | undefined): SubtitleMode {
  if (mode === 'sidebyside') return 'side_by_side'
  return SUBTITLE_MODES.includes(mode as SubtitleMode) ? mode as SubtitleMode : 'bilingual'
}
