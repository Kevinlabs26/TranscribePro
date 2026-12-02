import { useEffect, useRef } from 'react'

const dialogs: HTMLElement[] = []
const focusableSelector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

export function bindDialogFocus(container: HTMLElement, onEscape: () => void, initialFocusSelector?: string): () => void {
  const doc = container.ownerDocument
  const previousFocus = doc.activeElement as HTMLElement | null
  const focusable = () => Array.from(container.querySelectorAll<HTMLElement>(focusableSelector))
    .filter(element => element.tabIndex >= 0 && !element.matches(':disabled') && !element.closest('[hidden], [inert]') && element.getClientRects().length > 0)
  dialogs.push(container)
  const initial = initialFocusSelector ? container.querySelector<HTMLElement>(initialFocusSelector) : null
  const controls = focusable()
  ;(initial && controls.includes(initial) ? initial : controls[0] || container).focus()

  const onKey = (event: KeyboardEvent) => {
    if (dialogs.at(-1) !== container) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      onEscape()
      return
    }
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return
    const controls = focusable()
    const first = controls[0]
    const last = controls.at(-1)
    const outsideControls = !controls.includes(doc.activeElement as HTMLElement)
    if (!first || !last) {
      event.preventDefault()
      container.focus()
    } else if (event.shiftKey && (doc.activeElement === first || outsideControls)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && (doc.activeElement === last || outsideControls)) {
      event.preventDefault()
      first.focus()
    }
  }
  doc.addEventListener('keydown', onKey, true)
  return () => {
    doc.removeEventListener('keydown', onKey, true)
    const index = dialogs.lastIndexOf(container)
    if (index >= 0) dialogs.splice(index, 1)
    const activeDialog = dialogs.at(-1)
    if (previousFocus?.isConnected && (!activeDialog || activeDialog.contains(previousFocus))) {
      previousFocus.focus()
    }
  }
}

/** Add tabIndex={-1} and this ref to the dialog container. */
export function useDialogFocus(open: boolean, onEscape: () => void, initialFocusSelector?: string) {
  const ref = useRef<HTMLDivElement>(null)
  const escape = useRef(onEscape)
  escape.current = onEscape
  useEffect(() => {
    if (!open || !ref.current) return
    return bindDialogFocus(ref.current, () => escape.current(), initialFocusSelector)
  }, [open, initialFocusSelector])
  return ref
}
