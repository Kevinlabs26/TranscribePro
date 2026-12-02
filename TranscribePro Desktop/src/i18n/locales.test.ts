import { expect, it } from 'vitest'
import en from './en.json'
import zh from './zh.json'
import fr from './fr.json'
import ja from './ja.json'
import ko from './ko.json'
import es from './es.json'

const variables = (text: string) => [...new Set(text.match(/\{\w+\}/g) || [])].sort()

it('covers the English UI keys in every locale with matching interpolation variables', () => {
  for (const key of ['window.minimize', 'window.maximize', 'window.close', 'settings.general.offline_wizard_title', 'app.setting_save_failed']) {
    expect(en, `English UI key: ${key}`).toHaveProperty(key)
  }
  for (const [locale, dictionary] of Object.entries({ zh, fr, ja, ko, es })) {
    const translations: Record<string, string> = dictionary
    expect(Object.keys(en).filter(key => !(key in translations)), `${locale}: missing UI keys`).toEqual([])
    for (const [key, source] of Object.entries(en)) {
      expect(translations[key].trim(), `${locale}: empty ${key}`).not.toBe('')
      expect(variables(translations[key]), `${locale}: interpolation in ${key}`).toEqual(variables(source))
    }
  }
})
