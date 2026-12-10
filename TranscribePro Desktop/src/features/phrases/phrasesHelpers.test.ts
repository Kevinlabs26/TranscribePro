import { describe, expect, it } from 'vitest'
import {
  computeReorderedIds,
  extractStepGroups,
  filterPhrases,
  groupPhrasesByStep,
  prunePhraseSelection,
  togglePhraseSelection,
  toggleSelectAllPhrases,
} from './helpers'
import type { PhraseItem } from './types'

const SAMPLE: PhraseItem[] = [
  {
    id: 1, category_id: 10, category_name: '开场', step_group: '第1步',
    source_text: '你好', target_text: 'Bonjour', target_lang: 'fr', favorite: true, sort_order: 1, use_count: 3,
  },
  {
    id: 2, category_id: 20, category_name: '告别', step_group: '第2步',
    source_text: '再见', target_text: 'Goodbye', target_lang: 'en', favorite: false, sort_order: 2, use_count: 1,
  },
]

describe('phrase helpers', () => {
  it('filters by category, favorite, language, and search query', () => {
    expect(filterPhrases(SAMPLE, { category: 'all', targetLang: '', query: '' })).toHaveLength(2)
    expect(filterPhrases(SAMPLE, { category: 'favorites', targetLang: '', query: '' }).map(i => i.id)).toEqual([1])
    expect(filterPhrases(SAMPLE, { category: 20, targetLang: '', query: '' }).map(i => i.id)).toEqual([2])
    expect(filterPhrases(SAMPLE, { category: 'all', targetLang: 'fr', query: '' }).map(i => i.id)).toEqual([1])
    expect(filterPhrases(SAMPLE, { category: 'all', targetLang: '', query: 'good' }).map(i => i.id)).toEqual([2])
  })

  it('groups phrases by step and extracts unique step names', () => {
    const groups = groupPhrasesByStep(SAMPLE)
    expect(groups.map(g => g.step)).toEqual(['第1步', '第2步'])
    expect(extractStepGroups(SAMPLE)).toEqual(['第1步', '第2步'])
  })

  it('computes reordered ID lists for drag-and-drop and returns null on no-op', () => {
    expect(computeReorderedIds([10, 20, 30], 30, 10, false)).toEqual([30, 10, 20])
    expect(computeReorderedIds([10, 20, 30], 10, 30, true)).toEqual([20, 30, 10])
    expect(computeReorderedIds([10, 20, 30], 10, 20, false)).toBeNull()
    expect(computeReorderedIds([10, 20, 30], 99, 20, true)).toBeNull()
  })

  it('toggles individual and visible multi-select checkboxes and prunes removed IDs', () => {
    const first = togglePhraseSelection(new Set([99]), 1)
    expect([...first].sort()).toEqual([1, 99])
    expect([...togglePhraseSelection(first, 1)]).toEqual([99])

    const partial = new Set([1, 99])
    const allVisibleSelected = toggleSelectAllPhrases(partial, [1, 2])
    expect([...allVisibleSelected].sort()).toEqual([1, 2, 99])

    const noneVisibleSelected = toggleSelectAllPhrases(allVisibleSelected, [1, 2])
    expect([...noneVisibleSelected]).toEqual([99])

    expect([...prunePhraseSelection(new Set([1, 2, 99]), [1, 2])]).toEqual([1, 2])
  })
})
