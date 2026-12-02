import { afterEach, expect, it, vi } from 'vitest'

const hooks = vi.hoisted(() => ({ states: [] as any[], refs: [] as any[], effects: [] as Array<() => (() => void) | void>, stateIndex: 0, refIndex: 0 }))
vi.mock('react', async () => {
  const actual = await vi.importActual<typeof import('react')>('react')
  return {
    ...actual,
    useState: (initial: unknown) => {
      const index = hooks.stateIndex++
      if (!(index in hooks.states)) hooks.states[index] = initial
      return [hooks.states[index], (next: any) => { hooks.states[index] = typeof next === 'function' ? next(hooks.states[index]) : next }]
    },
    useRef: (initial: unknown) => {
      const index = hooks.refIndex++
      return hooks.refs[index] ||= { current: initial }
    },
    useMemo: (fn: () => unknown) => fn(),
    useCallback: (fn: unknown) => fn,
    useEffect: (fn: () => (() => void) | void) => { hooks.effects.push(fn) },
  }
})
vi.mock('../i18n', () => ({ useTranslation: () => ({ t: (key: string, fallback?: string) => fallback || key }) }))
vi.mock('../hooks/useDialogFocus', () => ({ useDialogFocus: vi.fn(() => ({ current: null })) }))

import { FeedbackProvider } from './AppFeedback'
import { useDialogFocus } from '../hooks/useDialogFocus'

function render() {
  hooks.stateIndex = 0
  hooks.refIndex = 0
  return FeedbackProvider({ children: null }) as any
}
function button(node: any, attribute: string): any {
  if (!node) return null
  if (Array.isArray(node)) return node.map(child => button(child, attribute)).find(Boolean)
  if (node.props?.[attribute]) return node
  return button(node.props?.children, attribute)
}

afterEach(() => {
  hooks.states.length = 0
  hooks.refs.length = 0
  hooks.effects.length = 0
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

it('settles replaced and unmounted confirms, focuses Cancel for danger, and clears toast timers', async () => {
  const clearTimeout = vi.fn()
  vi.stubGlobal('window', { setTimeout: vi.fn(() => 17), clearTimeout })
  const api = render().props.value
  const unmount = hooks.effects[0]()!
  const first = api.confirm('First request')
  const second = api.confirm({ message: 'Delete data?', danger: true })
  await expect(first).resolves.toBe(false)
  const dialog = render()
  expect(vi.mocked(useDialogFocus).mock.calls.at(-1)?.[2]).toBe('[data-dialog-cancel]')
  expect(button(dialog, 'data-dialog-confirm').props.autoFocus).toBeUndefined()
  button(dialog, 'data-dialog-confirm').props.onClick()
  await expect(second).resolves.toBe(true)

  const ordinary = api.confirm('Continue?')
  const ordinaryDialog = render()
  expect(vi.mocked(useDialogFocus).mock.calls.at(-1)?.[2]).toBe('[data-dialog-confirm]')
  button(ordinaryDialog, 'data-dialog-cancel').props.onClick()
  await expect(ordinary).resolves.toBe(false)

  api.toast('Failure', 'error')
  const pending = api.confirm('Pending during unmount')
  unmount()
  await expect(pending).resolves.toBe(false)
  await expect(api.confirm('Stale callback')).resolves.toBe(false)
  expect(clearTimeout).toHaveBeenCalledWith(17)
})
