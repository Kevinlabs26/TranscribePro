import { describe, expect, it } from 'vitest'
import { matchesTypedConfirmation } from './typedConfirmation'

describe('typed confirmation', () => {
  it('accepts the phrase, ignoring surrounding spaces and case', () => {
    expect(matchesTypedConfirmation('确认关闭', '确认关闭')).toBe(true)
    expect(matchesTypedConfirmation('  turn off ', 'TURN OFF')).toBe(true)
    expect(matchesTypedConfirmation('désactiver', 'DÉSACTIVER')).toBe(true)
    expect(matchesTypedConfirmation('turn   off', 'TURN OFF')).toBe(true)
  })

  it('rejects anything else', () => {
    expect(matchesTypedConfirmation('', '确认关闭')).toBe(false)
    expect(matchesTypedConfirmation('确认', '确认关闭')).toBe(false)
    expect(matchesTypedConfirmation('确认关闭了', '确认关闭')).toBe(false)
    expect(matchesTypedConfirmation('anything', '')).toBe(false)
  })
})
