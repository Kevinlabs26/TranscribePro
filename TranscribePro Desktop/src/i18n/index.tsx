/**
 * TranscribePro Desktop - i18n core
 *
 * Lightweight: React Context + JSON translation files + useTranslation hook
 */

import React, { createContext, useContext, useState, useCallback, useEffect, ReactNode } from 'react'
import zh from './zh.json'
import en from './en.json'
import ja from './ja.json'
import ko from './ko.json'
import fr from './fr.json'
import es from './es.json'

export type Locale = 'zh' | 'en' | 'ja' | 'ko' | 'fr' | 'es'

const LOCALES: Locale[] = ['zh', 'en', 'ja', 'ko', 'fr', 'es']

const MESSAGES: Record<Locale, Record<string, string>> = { zh, en, ja, ko, fr, es }

interface I18nContextType {
  locale: Locale
  t: (key: string, fallback?: string, params?: Record<string, string | number>) => string
  setLocale: (locale: Locale) => void
}

const I18nContext = createContext<I18nContextType>({
  locale: 'zh',
  t: (key: string, fallback?: string) => fallback || key,
  setLocale: () => {},
})

export function useTranslation(): I18nContextType {
  return useContext(I18nContext)
}

interface I18nProviderProps {
  children: ReactNode
  initialLocale?: Locale
}

function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as string[]).includes(value)
}

export const I18nProvider: React.FC<I18nProviderProps> = ({ children, initialLocale = 'zh' }) => {
  const [locale, setLocaleState] = useState<Locale>(initialLocale)

  const setLocale = useCallback((newLocale: Locale) => {
    setLocaleState(newLocale)
    localStorage.setItem('transcribepro-locale', newLocale)
  }, [])

  const t = useCallback((key: string, fallback?: string, params?: Record<string, string | number>): string => {
    const msg = MESSAGES[locale]
    // Current locale first. Incomplete locales fall back to English only — never to Chinese
    // when the UI is set to English (that was causing mixed EN/CN labels).
    let text =
      msg?.[key]
      || (locale !== 'en' ? MESSAGES.en?.[key] : undefined)
      || fallback
      || key
    if (params) {
      for (const [name, value] of Object.entries(params)) {
        text = text.split(`{${name}}`).join(String(value))
      }
    }
    return text
  }, [locale])

  useEffect(() => {
    const saved = localStorage.getItem('transcribepro-locale')
    if (isLocale(saved)) {
      setLocaleState(saved)
    }
  }, [])

  return (
    <I18nContext.Provider value={{ locale, t, setLocale }}>
      {children}
    </I18nContext.Provider>
  )
}
