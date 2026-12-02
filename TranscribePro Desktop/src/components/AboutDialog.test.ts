import { describe, expect, it } from 'vitest'
import type { UpdateCheckResult } from '../api/client'
import { getUpdateCheckMessage } from './AboutDialog'

const base: UpdateCheckResult = {
  configured: true, update_available: false, current_version: '1.0.7',
  version: null, url: '', changelog: '', name: 'TranscribePro', message: '',
}
const t = (key: string) => key

describe('About update result messages', () => {
  it('does not call failed or malformed checks up to date, including older daemon results', () => {
    for (const result of [
      { ...base, status: 'error' as const, message: 'Update check timed out' },
      { ...base, message: 'Invalid update response' },
      { ...base, version: 42 } as unknown as UpdateCheckResult,
      { ...base, status: 'unexpected', version: '1.0.7' } as unknown as UpdateCheckResult,
      {} as UpdateCheckResult,
    ]) {
      expect(getUpdateCheckMessage(result, t)).toBe('about.update_failed')
    }
  })

  it('distinguishes configuration, latest version and an available update without a URL', () => {
    expect(getUpdateCheckMessage({ ...base, configured: false, status: 'not_configured' }, t)).toBe('about.update_not_configured')
    expect(getUpdateCheckMessage({ ...base, status: 'up_to_date', version: '1.0.7' }, t)).toBe('about.update_latest')
    expect(getUpdateCheckMessage({ ...base, status: 'available', update_available: true, version: '1.0.8' }, t)).toBe('about.update_available')
    expect(getUpdateCheckMessage({ ...base, update_available: true, version: '1.0.8' }, t)).toBe('about.update_available')
  })
})
