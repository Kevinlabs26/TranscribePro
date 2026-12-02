import { describe, expect, it } from 'vitest'
import { createMemoryRouter } from 'react-router-dom'
import { shouldBlockSettingsLeave } from '../useSettingsLeaveGuard'

describe('unsaved settings navigation', () => {
  it('matches the same settings routes as React Router, including case and trailing slashes', () => {
    for (const path of ['/settings', '/settings/', '/SETTINGS/']) {
      expect(shouldBlockSettingsLeave(true, path, '/history')).toBe(true)
      expect(shouldBlockSettingsLeave(false, path, '/history')).toBe(false)
      expect(shouldBlockSettingsLeave(true, '/settings', path)).toBe(false)
    }
  })

  it('protects pushed and history navigation, and releases only after confirmation', async () => {
    const router = createMemoryRouter([{ path: '*', element: null }], {
      initialEntries: ['/history', '/settings?tab=api'], initialIndex: 1,
    })
    let dirty = true
    const predicate = ({ currentLocation, nextLocation }: { currentLocation: { pathname: string }; nextLocation: { pathname: string } }) =>
      shouldBlockSettingsLeave(dirty, currentLocation.pathname, nextLocation.pathname)
    const blocker = () => router.getBlocker('settings', predicate)
    blocker()
    try {
      await router.navigate('/settings?tab=subtitle')
      expect(blocker().state).toBe('unblocked')
      await router.navigate('/recordings')
      expect(blocker().state).toBe('blocked')
      expect(router.state.location.pathname).toBe('/settings')
      const cancelled = blocker()
      if (cancelled.state === 'blocked') cancelled.reset()
      expect(router.state.location.pathname).toBe('/settings')

      await router.navigate(-1)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      expect(blocker().state).toBe('unblocked') // Same settings page, different query.
      await router.navigate(-1)
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      expect(blocker().state).toBe('blocked')
      const accepted = blocker()
      if (accepted.state === 'blocked') accepted.proceed()
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
      expect(router.state.location.pathname).toBe('/history')

      await router.navigate('/settings')
      dirty = false
      await router.navigate('/recordings')
      expect(router.state.location.pathname).toBe('/recordings')
      expect(blocker().state).toBe('unblocked')
    } finally {
      router.dispose()
    }
  })
})
