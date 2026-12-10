/**
 * Official 30 prebuilt Gemini Live / Native Audio voices grouped by gender and
 * perceived vocal age/timbre so users can quickly find a suitable voice.
 */

export interface GeminiVoiceOption {
  value: string
  labelKey: string
  fallback: string
}

export interface GeminiVoiceGroup {
  id: string
  labelKey: string
  fallback: string
  voices: GeminiVoiceOption[]
}

export const GEMINI_LIVE_VOICE_GROUPS: GeminiVoiceGroup[] = [
  {
    id: 'female_youthful',
    labelKey: 'settings.gemini_live.voice_group_female_youthful',
    fallback: 'Female · Youthful / Bright',
    voices: [
      { value: 'Leda', labelKey: 'settings.gemini_live.voice_leda', fallback: 'Leda — Female · Youthful' },
      { value: 'Zephyr', labelKey: 'settings.gemini_live.voice_zephyr', fallback: 'Zephyr — Female · Bright' },
      { value: 'Laomedeia', labelKey: 'settings.gemini_live.voice_laomedeia', fallback: 'Laomedeia — Female · Upbeat' },
      { value: 'Autonoe', labelKey: 'settings.gemini_live.voice_autonoe', fallback: 'Autonoe — Female · Bright' },
    ],
  },
  {
    id: 'female_professional',
    labelKey: 'settings.gemini_live.voice_group_female_professional',
    fallback: 'Female · Professional / Clear',
    voices: [
      { value: 'Kore', labelKey: 'settings.gemini_live.voice_kore', fallback: 'Kore — Female · Firm' },
      { value: 'Erinome', labelKey: 'settings.gemini_live.voice_erinome', fallback: 'Erinome — Female · Clear' },
      { value: 'Pulcherrima', labelKey: 'settings.gemini_live.voice_pulcherrima', fallback: 'Pulcherrima — Female · Forward' },
      { value: 'Despina', labelKey: 'settings.gemini_live.voice_despina', fallback: 'Despina — Female · Smooth' },
    ],
  },
  {
    id: 'female_mature',
    labelKey: 'settings.gemini_live.voice_group_female_mature',
    fallback: 'Female · Mature / Warm',
    voices: [
      { value: 'Gacrux', labelKey: 'settings.gemini_live.voice_gacrux', fallback: 'Gacrux — Female · Mature' },
      { value: 'Sulafat', labelKey: 'settings.gemini_live.voice_sulafat', fallback: 'Sulafat — Female · Warm' },
      { value: 'Aoede', labelKey: 'settings.gemini_live.voice_aoede', fallback: 'Aoede — Female · Breezy' },
      { value: 'Vindemiatrix', labelKey: 'settings.gemini_live.voice_vindemiatrix', fallback: 'Vindemiatrix — Female · Gentle' },
      { value: 'Achernar', labelKey: 'settings.gemini_live.voice_achernar', fallback: 'Achernar — Female · Soft' },
      { value: 'Callirrhoe', labelKey: 'settings.gemini_live.voice_callirrhoe', fallback: 'Callirrhoe — Female · Easy-going' },
    ],
  },
  {
    id: 'male_youthful',
    labelKey: 'settings.gemini_live.voice_group_male_youthful',
    fallback: 'Male · Youthful / Upbeat',
    voices: [
      { value: 'Puck', labelKey: 'settings.gemini_live.voice_puck', fallback: 'Puck — Male · Upbeat' },
      { value: 'Sadachbia', labelKey: 'settings.gemini_live.voice_sadachbia', fallback: 'Sadachbia — Male · Lively' },
      { value: 'Achird', labelKey: 'settings.gemini_live.voice_achird', fallback: 'Achird — Male · Friendly' },
      { value: 'Zubenelgenubi', labelKey: 'settings.gemini_live.voice_zubenelgenubi', fallback: 'Zubenelgenubi — Male · Casual' },
    ],
  },
  {
    id: 'male_professional',
    labelKey: 'settings.gemini_live.voice_group_male_professional',
    fallback: 'Male · Professional / Firm',
    voices: [
      { value: 'Charon', labelKey: 'settings.gemini_live.voice_charon', fallback: 'Charon — Male · Informative' },
      { value: 'Orus', labelKey: 'settings.gemini_live.voice_orus', fallback: 'Orus — Male · Firm' },
      { value: 'Iapetus', labelKey: 'settings.gemini_live.voice_iapetus', fallback: 'Iapetus — Male · Clear' },
      { value: 'Alnilam', labelKey: 'settings.gemini_live.voice_alnilam', fallback: 'Alnilam — Male · Firm' },
      { value: 'Rasalgethi', labelKey: 'settings.gemini_live.voice_rasalgethi', fallback: 'Rasalgethi — Male · Informative' },
      { value: 'Schedar', labelKey: 'settings.gemini_live.voice_schedar', fallback: 'Schedar — Male · Even' },
    ],
  },
  {
    id: 'male_mature',
    labelKey: 'settings.gemini_live.voice_group_male_mature',
    fallback: 'Male · Mature / Deep',
    voices: [
      { value: 'Algenib', labelKey: 'settings.gemini_live.voice_algenib', fallback: 'Algenib — Male · Gravelly' },
      { value: 'Sadaltager', labelKey: 'settings.gemini_live.voice_sadaltager', fallback: 'Sadaltager — Male · Knowledgeable' },
      { value: 'Enceladus', labelKey: 'settings.gemini_live.voice_enceladus', fallback: 'Enceladus — Male · Breathy' },
      { value: 'Fenrir', labelKey: 'settings.gemini_live.voice_fenrir', fallback: 'Fenrir — Male · Expressive' },
      { value: 'Algieba', labelKey: 'settings.gemini_live.voice_algieba', fallback: 'Algieba — Male · Smooth' },
      { value: 'Umbriel', labelKey: 'settings.gemini_live.voice_umbriel', fallback: 'Umbriel — Male · Easy-going' },
    ],
  },
]

export const ALL_GEMINI_LIVE_VOICES: GeminiVoiceOption[] = GEMINI_LIVE_VOICE_GROUPS.flatMap(
  (group) => group.voices,
)
