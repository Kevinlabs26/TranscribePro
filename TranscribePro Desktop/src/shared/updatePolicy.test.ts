import { describe, expect, it } from 'vitest'
import { compareVersions, isBelowMinimum, parseUpdatePolicy } from './updatePolicy'

describe('update policy', () => {
  it('reads only a well-formed minimum version', () => {
    expect(parseUpdatePolicy({ minimum_version: '1.0.62' })).toBe('1.0.62')
    expect(parseUpdatePolicy({ minimum_version: ' 2.10.3 ' })).toBe('2.10.3')
    for (const bad of [null, 'x', [], {}, { minimum_version: 1 }, { minimum_version: 'v1.0.62' },
      { minimum_version: '1.0' }, { minimum_version: '1.0.62-beta' }, { minimum_version: '99999.0.0' }]) {
      expect(parseUpdatePolicy(bad)).toBeNull()
    }
  })

  it('compares versions numerically', () => {
    expect(compareVersions('1.0.61', '1.0.62')).toBe(-1)
    expect(compareVersions('1.0.62', '1.0.62')).toBe(0)
    expect(compareVersions('1.0.100', '1.0.99')).toBe(1)
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1)
    expect(compareVersions('junk', '1.0.0')).toBe(0)
  })

  it('blocks only versions below the minimum', () => {
    expect(isBelowMinimum('1.0.61', '1.0.62')).toBe(true)
    expect(isBelowMinimum('1.0.62', '1.0.62')).toBe(false)
    expect(isBelowMinimum('1.0.63', '1.0.62')).toBe(false)
    expect(isBelowMinimum('1.0.61', null)).toBe(false)
  })
})
