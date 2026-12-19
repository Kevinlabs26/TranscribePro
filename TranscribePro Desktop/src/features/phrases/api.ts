import { DAEMON_BASE } from '../../shared/constants'
import type { PhraseCategory, PhraseDraft, PhraseItem, PhrasePlayMode } from './types'

function daemonHeaders(): Record<string, string> {
  const token = window.electronAPI?.getDaemonToken?.()
    ?? (window.electronAPI as { daemonToken?: string } | undefined)?.daemonToken
    ?? ''
  return token ? { 'X-TranscribePro-Token': token } : {}
}

export class PhraseApiError extends Error {
  readonly status: number
  readonly code?: string

  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'PhraseApiError'
    this.status = status
    this.code = code
  }
}

async function phraseRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${DAEMON_BASE}${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...daemonHeaders(), ...(init.headers as Record<string, string> | undefined) },
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({})) as { error?: string; code?: string }
    throw new PhraseApiError(String(data.error || `Request failed (${res.status})`), res.status, data.code)
  }
  return res.json() as Promise<T>
}

export const phrasesApi = {
  listCategories: () => phraseRequest<{ categories: PhraseCategory[] }>('/api/phrases/categories'),
  createCategory: (name: string) =>
    phraseRequest<{ category: PhraseCategory }>('/api/phrases/categories', { method: 'POST', body: JSON.stringify({ name }) }),
  renameCategory: (id: number, name: string) =>
    phraseRequest<{ category: PhraseCategory }>(`/api/phrases/categories/${id}`, { method: 'PUT', body: JSON.stringify({ name }) }),
  deleteCategory: (id: number) =>
    phraseRequest<{ status: string }>(`/api/phrases/categories/${id}`, { method: 'DELETE' }),
  reorderCategories: (ids: number[]) =>
    phraseRequest<{ status: string; updated: number }>('/api/phrases/categories/reorder', { method: 'POST', body: JSON.stringify({ ids }) }),

  listPhrases: () => phraseRequest<{ phrases: PhraseItem[] }>('/api/phrases'),
  createPhrase: (draft: PhraseDraft) =>
    phraseRequest<{ phrase: PhraseItem }>('/api/phrases', { method: 'POST', body: JSON.stringify(draft) }),
  updatePhrase: (id: number, draft: Partial<PhraseDraft>) =>
    phraseRequest<{ phrase: PhraseItem }>(`/api/phrases/${id}`, { method: 'PUT', body: JSON.stringify(draft) }),
  deletePhrase: (id: number) =>
    phraseRequest<{ status: string }>(`/api/phrases/${id}`, { method: 'DELETE' }),
  batchDeletePhrases: (ids: number[]) =>
    phraseRequest<{ status: string; deleted: number }>('/api/phrases/batch-delete', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    }),
  batchUpdatePhrases: (ids: number[], patch: { category_id?: number | null; favorite?: boolean }) =>
    phraseRequest<{ status: string; updated: number }>('/api/phrases/batch-update', {
      method: 'POST',
      body: JSON.stringify({ ids, ...patch }),
    }),
  reorderPhrases: (ids: number[]) =>
    phraseRequest<{ status: string; updated: number }>('/api/phrases/reorder', { method: 'POST', body: JSON.stringify({ ids }) }),

  translateDraft: (source_text: string, target_lang: string, source_lang = 'zh') =>
    phraseRequest<{ translated_text: string }>('/api/phrases/translate', {
      method: 'POST',
      body: JSON.stringify({ source_text, source_lang, target_lang }),
    }),

  playPhrase: (id: number, mode: PhrasePlayMode, output_device?: string, forceRefresh?: boolean) =>
    phraseRequest<{ status: string; cached: boolean; mode: PhrasePlayMode }>(`/api/phrases/${id}/play`, {
      method: 'POST',
      body: JSON.stringify({
        mode,
        interrupt: true,
        ...(output_device ? { output_device } : {}),
        ...(forceRefresh ? { force_refresh: true } : {}),
      }),
    }),

  prewarmPhrase: (id: number, forceRefresh?: boolean) =>
    phraseRequest<{ status: string; cached: boolean; audio_cached: boolean }>(`/api/phrases/${id}/prewarm`, {
      method: 'POST',
      body: JSON.stringify({ force_refresh: Boolean(forceRefresh) }),
    }),

  stopPlayback: () =>
    phraseRequest<{ status: string }>('/api/phrases/stop', { method: 'POST' }),

  exportText: async (format: 'json' | 'csv'): Promise<string> => {
    const res = await fetch(`${DAEMON_BASE}/api/phrases/export?format=${format}`, { headers: daemonHeaders() })
    if (!res.ok) throw new Error(`Export failed (${res.status})`)
    return res.text()
  },

  importText: (content: string, mode: 'skip' | 'merge' | 'replace' = 'merge') =>
    phraseRequest<{ added: number; updated: number; skipped: number; imported: number }>('/api/phrases/import', {
      method: 'POST',
      body: JSON.stringify({ content, format: 'auto', mode }),
    }),
}
