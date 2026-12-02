import { describe, expect, it, vi } from 'vitest'
import { bindDialogFocus } from './useDialogFocus'

class FocusDocument extends EventTarget {
  activeElement: FocusElement | null = null
}

class FocusElement {
  tabIndex = 0
  isConnected = true
  visible = true
  children: FocusElement[] = []
  constructor(readonly ownerDocument: FocusDocument, readonly id = '') {}
  focus() { this.ownerDocument.activeElement = this }
  contains(element: unknown) { return element === this || this.children.includes(element as FocusElement) }
  querySelectorAll() { return this.children }
  querySelector(selector: string) { return this.children.find(element => selector === `#${element.id}`) || null }
  matches() { return false }
  closest() { return null }
  getClientRects() { return this.visible ? [{}] : [] }
}

function key(doc: FocusDocument, value: string, shiftKey = false) {
  const event = new Event('keydown', { cancelable: true })
  Object.assign(event, { key: value, shiftKey })
  doc.dispatchEvent(event)
  return event
}

describe('Dialog keyboard and focus lifecycle', () => {
  it('focuses Cancel, wraps both Tab directions, and excludes hidden controls', () => {
    const doc = new FocusDocument()
    const trigger = new FocusElement(doc)
    const dialog = new FocusElement(doc)
    const cancel = new FocusElement(doc, 'cancel')
    const hidden = new FocusElement(doc, 'hidden')
    hidden.visible = false
    const confirm = new FocusElement(doc, 'confirm')
    dialog.children = [cancel, hidden, confirm]
    trigger.focus()
    const cleanup = bindDialogFocus(dialog as unknown as HTMLElement, () => {}, '#cancel')
    expect(doc.activeElement).toBe(cancel)
    expect(key(doc, 'Tab', true).defaultPrevented).toBe(true)
    expect(doc.activeElement).toBe(confirm)
    expect(key(doc, 'Tab').defaultPrevented).toBe(true)
    expect(doc.activeElement).toBe(cancel)
    trigger.focus()
    key(doc, 'Tab')
    expect(doc.activeElement).toBe(cancel)
    cleanup()
    expect(doc.activeElement).toBe(trigger)
  })

  it('only cancels the top dialog on Escape and restores each trigger on cleanup', () => {
    const doc = new FocusDocument()
    const trigger = new FocusElement(doc)
    const outer = new FocusElement(doc)
    const outerButton = new FocusElement(doc)
    outer.children = [outerButton]
    const inner = new FocusElement(doc)
    const innerButton = new FocusElement(doc)
    inner.children = [innerButton]
    const cancelOuter = vi.fn()
    const cancelInner = vi.fn()
    trigger.focus()
    const cleanupOuter = bindDialogFocus(outer as unknown as HTMLElement, cancelOuter)
    const cleanupInner = bindDialogFocus(inner as unknown as HTMLElement, cancelInner)
    expect(key(doc, 'Escape').defaultPrevented).toBe(true)
    expect(cancelInner).toHaveBeenCalledOnce()
    expect(cancelOuter).not.toHaveBeenCalled()
    cleanupInner()
    expect(doc.activeElement).toBe(outerButton)
    cleanupOuter()
    expect(doc.activeElement).toBe(trigger)
    key(doc, 'Escape')
    expect(cancelInner).toHaveBeenCalledOnce()
    expect(cancelOuter).not.toHaveBeenCalled()
  })

  it('keeps focus in an empty dialog and does not restore a removed trigger', () => {
    const doc = new FocusDocument()
    const trigger = new FocusElement(doc)
    const dialog = new FocusElement(doc)
    trigger.focus()
    const cleanup = bindDialogFocus(dialog as unknown as HTMLElement, () => {})
    expect(doc.activeElement).toBe(dialog)
    expect(key(doc, 'Tab').defaultPrevented).toBe(true)
    const control = new FocusElement(doc)
    dialog.children.push(control)
    expect(key(doc, 'Tab', true).defaultPrevented).toBe(true)
    expect(doc.activeElement).toBe(control)
    trigger.isConnected = false
    cleanup()
    expect(doc.activeElement).toBe(control)
  })
})
