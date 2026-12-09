import { describe, expect, it } from 'vitest'
import { shouldSubmitTypedSpeechKey } from './typedSpeechKey'

describe('shouldSubmitTypedSpeechKey', () => {
  it('submits on plain Enter', () => {
    expect(shouldSubmitTypedSpeechKey({
      key: 'Enter',
      shiftKey: false,
      altKey: false,
      repeat: false,
      isComposing: false,
      keyCode: 13,
    })).toBe(true)
  })

  it('submits on Ctrl+Enter or Meta+Enter', () => {
    expect(shouldSubmitTypedSpeechKey({
      key: 'Enter',
      shiftKey: false,
      altKey: false,
      isComposing: false,
      keyCode: 13,
    })).toBe(true)
  })

  it('allows Shift+Enter and Alt+Enter without submitting', () => {
    expect(shouldSubmitTypedSpeechKey({ key: 'Enter', shiftKey: true, altKey: false })).toBe(false)
    expect(shouldSubmitTypedSpeechKey({ key: 'Enter', shiftKey: false, altKey: true })).toBe(false)
  })

  it('ignores repeated keydown, IME composition, and non-Enter keys', () => {
    expect(shouldSubmitTypedSpeechKey({ key: 'Enter', shiftKey: false, altKey: false, repeat: true })).toBe(false)
    expect(shouldSubmitTypedSpeechKey({ key: 'Enter', shiftKey: false, altKey: false, isComposing: true })).toBe(false)
    expect(shouldSubmitTypedSpeechKey({ key: 'Enter', shiftKey: false, altKey: false, keyCode: 229 })).toBe(false)
    expect(shouldSubmitTypedSpeechKey({ key: 'a', shiftKey: false, altKey: false })).toBe(false)
  })
})
