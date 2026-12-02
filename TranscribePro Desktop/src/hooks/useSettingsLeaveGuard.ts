import { useEffect, useRef } from 'react'
import { matchPath, useBlocker } from 'react-router-dom'
import { useFeedback } from '../components/AppFeedback'
import { useTranslation } from '../i18n'

export function shouldBlockSettingsLeave(dirty: boolean, currentPath: string, nextPath: string) {
  return dirty && Boolean(matchPath('/settings', currentPath)) && !matchPath('/settings', nextPath)
}

/** One guard covers buttons, direct navigation and browser history. */
export function useSettingsLeaveGuard(dirty: boolean) {
  const { confirm } = useFeedback()
  const { t } = useTranslation()
  const blocker = useBlocker(({ currentLocation, nextLocation }) =>
    shouldBlockSettingsLeave(dirty, currentLocation.pathname, nextLocation.pathname))
  const current = useRef({ blocker, confirm, t })
  current.current = { blocker, confirm, t }

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let active = true
    const { confirm: ask, t: translate } = current.current
    void ask({
      title: translate('settings.api.unsaved_title', 'Unsaved provider changes'),
      message: translate('settings.api.unsaved_message', 'Provider changes have not been saved. Leave and discard them?'),
      confirmLabel: translate('settings.api.discard_leave', 'Discard and leave'),
      danger: true,
    }).then((leave) => {
      const pending = current.current.blocker
      if (!active || pending.state !== 'blocked') return
      if (leave) pending.proceed()
      else pending.reset()
    })
    return () => { active = false }
  }, [blocker.state])

  useEffect(() => {
    if (!dirty) return
    const warn = (event: Event) => {
      event.preventDefault()
      if (event instanceof BeforeUnloadEvent) event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('app-update-before-install', warn)
    return () => {
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('app-update-before-install', warn)
    }
  }, [dirty])
}
