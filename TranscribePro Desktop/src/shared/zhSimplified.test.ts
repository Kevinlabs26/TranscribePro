import { describe, expect, it } from 'vitest'
import { hasCjk, toSimplifiedChinese } from './zhSimplified'

describe('toSimplifiedChinese', () => {
  it('detects CJK', () => {
    expect(hasCjk('hello')).toBe(false)
    expect(hasCjk('你好')).toBe(true)
  })

  it('converts traditional to simplified', () => {
    expect(toSimplifiedChinese('這個隊裡面')).toBe('这个队里面')
    expect(toSimplifiedChinese('調換他們怎麼')).toBe('调换他们怎么')
  })

  it('leaves simplified unchanged', () => {
    expect(toSimplifiedChinese('这个队里面')).toBe('这个队里面')
  })

  it('leaves empty alone', () => {
    expect(toSimplifiedChinese('')).toBe('')
  })
})
