export interface PhraseCategory {
  id: number
  name: string
  sort_order: number
  phrase_count: number
}

export interface PhraseItem {
  id: number
  category_id: number | null
  category_name: string
  step_group: string
  source_text: string
  target_text: string
  target_lang: string
  favorite: boolean
  sort_order: number
  use_count: number
  audio_cached?: boolean
  custom_audio_path?: string
  updated_at?: string
}

export type PhrasePlayMode = 'send' | 'preview'
export type CategorySelection = 'all' | 'favorites' | number
export type PhraseDragState = { kind: 'phrase' | 'category'; id: number } | null

export interface PhraseDraft {
  id?: number
  category_id: number | null
  step_group: string
  source_text: string
  target_text: string
  target_lang: string
  favorite: boolean
}
