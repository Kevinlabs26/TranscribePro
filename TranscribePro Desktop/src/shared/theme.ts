export type AppThemePreference = 'dark' | 'light' | 'system'
export type ResolvedTheme = 'dark' | 'light'

/** Resolve system preference to concrete dark/light. */
export function resolveTheme(preference: AppThemePreference): ResolvedTheme {
  if (preference === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  }
  return preference
}

/** Apply theme to <html data-theme="..."> and notify the rest of the app. */
export function applyTheme(preference: AppThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference)
  document.documentElement.setAttribute('data-theme', resolved)
  document.documentElement.setAttribute('data-theme-pref', preference)
  window.dispatchEvent(
    new CustomEvent('app-theme-change', {
      detail: { preference, resolved },
    }),
  )
  return resolved
}
