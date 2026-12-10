import type { CategorySelection, PhraseItem } from './types'

export interface PhraseFilterOptions {
  category: CategorySelection
  targetLang: string
  query: string
}

export interface PhraseStepGroup {
  step: string
  items: PhraseItem[]
}

/** Filter phrases by sidebar category, target language, and free-text query. */
export function filterPhrases(phrases: PhraseItem[], opts: PhraseFilterOptions): PhraseItem[] {
  const q = opts.query.trim().toLowerCase()
  const lang = opts.targetLang.trim().toLowerCase()
  return phrases.filter((item) => {
    if (opts.category === 'favorites' && !item.favorite) return false
    if (typeof opts.category === 'number' && item.category_id !== opts.category) return false
    if (lang && item.target_lang.toLowerCase() !== lang) return false
    if (q) {
      const hay = `${item.source_text}\n${item.target_text}\n${item.step_group}\n${item.category_name}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
}

/** Group visible phrases by their optional step_group preserving insertion order. */
export function groupPhrasesByStep(phrases: PhraseItem[]): PhraseStepGroup[] {
  const buckets = new Map<string, PhraseItem[]>()
  for (const phrase of phrases) {
    const key = phrase.step_group.trim()
    const list = buckets.get(key)
    if (list) list.push(phrase)
    else buckets.set(key, [phrase])
  }
  return Array.from(buckets.entries()).map(([step, items]) => ({ step, items }))
}

/** Collect unique non-empty step_group labels for quick autocomplete suggestions. */
export function extractStepGroups(phrases: PhraseItem[]): string[] {
  const seen = new Set<string>()
  for (const phrase of phrases) {
    const clean = phrase.step_group.trim()
    if (clean) seen.add(clean)
  }
  return Array.from(seen)
}

/** Compute a new ID order when moving draggedId before or after targetId. */
export function computeReorderedIds(
  ids: number[],
  draggedId: number,
  targetId: number,
  placeAfter: boolean,
): number[] | null {
  if (draggedId === targetId || !ids.includes(draggedId) || !ids.includes(targetId)) return null
  const remaining = ids.filter((id) => id !== draggedId)
  const targetIdx = remaining.indexOf(targetId)
  if (targetIdx < 0) return null
  remaining.splice(placeAfter ? targetIdx + 1 : targetIdx, 0, draggedId)
  if (remaining.every((id, idx) => id === ids[idx])) return null
  return remaining
}
