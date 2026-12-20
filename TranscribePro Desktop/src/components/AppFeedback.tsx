/**
 * App-wide toast + confirm dialog (replaces window.alert / confirm).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from '../i18n'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { matchesTypedConfirmation } from '../shared/typedConfirmation'

export type ToastKind = 'info' | 'success' | 'error'

interface ToastItem {
  id: number
  kind: ToastKind
  message: string
}

interface ConfirmOptions {
  title?: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  /** Extra warning shown under the message. */
  warning?: string
  /** Checkbox that must be ticked before Confirm is enabled. */
  acknowledge?: string
  /** Words the user must type before Confirm is enabled (for dangerous switches). */
  typeToConfirm?: string
  /** Label above the typing box; {phrase} is replaced by typeToConfirm. */
  typeToConfirmLabel?: string
}

type PendingDialog = ConfirmOptions & { resolve: (v: boolean) => void }

interface FeedbackApi {
  toast: (message: string, kind?: ToastKind) => void
  confirm: (opts: ConfirmOptions | string) => Promise<boolean>
}

const FeedbackContext = createContext<FeedbackApi | null>(null)

export function useFeedback(): FeedbackApi {
  const ctx = useContext(FeedbackContext)
  if (!ctx) {
    return {
      toast: (message) => { try { console.info('[toast]', message) } catch { /* ignore */ } },
      confirm: async (opts) => {
        const msg = typeof opts === 'string' ? opts : opts.message
        return window.confirm(msg)
      },
    }
  }
  return ctx
}

export const FeedbackProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t } = useTranslation()
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const idRef = useRef(0)
  const [dialog, setDialog] = useState<PendingDialog | null>(null)
  const pendingDialog = useRef<PendingDialog | null>(null)
  const mounted = useRef(true)
  const toastTimers = useRef(new Set<number>())

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      pendingDialog.current?.resolve(false)
      pendingDialog.current = null
      toastTimers.current.forEach(timer => window.clearTimeout(timer))
      toastTimers.current.clear()
    }
  }, [])

  const toast = useCallback((message: string, kind: ToastKind = 'info') => {
    if (!mounted.current) return
    const id = ++idRef.current
    setToasts((prev) => [...prev.slice(-4), { id, kind, message }])
    const timer = window.setTimeout(() => {
      toastTimers.current.delete(timer)
      setToasts((prev) => prev.filter((x) => x.id !== id))
    }, kind === 'error' ? 5200 : 3200)
    toastTimers.current.add(timer)
  }, [])

  const [acknowledged, setAcknowledged] = useState(false)
  const [typed, setTyped] = useState('')
  const confirm = useCallback((opts: ConfirmOptions | string) => {
    if (!mounted.current) return Promise.resolve(false)
    const o: ConfirmOptions = typeof opts === 'string' ? { message: opts } : opts
    pendingDialog.current?.resolve(false)
    setAcknowledged(false)
    setTyped('')
    return new Promise<boolean>((resolve) => {
      const next = { ...o, resolve }
      pendingDialog.current = next
      setDialog(next)
    })
  }, [])

  const api = useMemo(() => ({ toast, confirm }), [toast, confirm])

  const closeDialog = useCallback((ok: boolean) => {
    const pending = pendingDialog.current
    pendingDialog.current = null
    pending?.resolve(ok)
    setDialog(null)
  }, [])
  const dialogFocus = useDialogFocus(Boolean(dialog), () => closeDialog(false), dialog?.danger ? '[data-dialog-cancel]' : '[data-dialog-confirm]')

  return (
    <FeedbackContext.Provider value={api}>
      {children}
      <div className="app-toast-stack" aria-live="polite" aria-relevant="additions">
        {toasts.map((item) => (
          <div key={item.id} className={`app-toast app-toast--${item.kind}`} role="status">
            {item.message}
          </div>
        ))}
      </div>
      {dialog && (
        <div className="app-modal-overlay" role="presentation" onClick={() => closeDialog(false)}>
          <div
            ref={dialogFocus}
            tabIndex={-1}
            className="app-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="app-modal-title"
            aria-describedby="app-modal-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id="app-modal-title" className="app-modal-title">
              {dialog.title || t('common.confirm_title', 'Please confirm')}
            </h3>
            <p id="app-modal-desc" className="app-modal-body">{dialog.message}</p>
            {dialog.warning && <p className="app-modal-body app-modal-warning" role="note">{dialog.warning}</p>}
            {dialog.acknowledge && (
              <label className="app-modal-ack">
                <input type="checkbox" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                <span>{dialog.acknowledge}</span>
              </label>
            )}
            {dialog.typeToConfirm && (
              <label className="app-modal-type">
                <span>
                  {(dialog.typeToConfirmLabel || t('common.type_to_confirm', 'Type "{phrase}" to continue'))
                    .replace('{phrase}', dialog.typeToConfirm)}
                </span>
                <input
                  type="text"
                  value={typed}
                  onChange={(e) => setTyped(e.target.value)}
                  placeholder={dialog.typeToConfirm}
                  autoComplete="off"
                  spellCheck={false}
                  data-dialog-type
                />
              </label>
            )}
            <div className="app-modal-actions">
              <button type="button" className="app-modal-btn" data-dialog-cancel onClick={() => closeDialog(false)}>
                {dialog.cancelLabel || t('common.cancel', 'Cancel')}
              </button>
              <button
                type="button"
                className={`app-modal-btn app-modal-btn--primary ${dialog.danger ? 'is-danger' : ''}`}
                onClick={() => closeDialog(true)}
                disabled={(Boolean(dialog.acknowledge) && !acknowledged)
                  || (Boolean(dialog.typeToConfirm) && !matchesTypedConfirmation(typed, dialog.typeToConfirm ?? ''))}
                data-dialog-confirm
              >
                {dialog.confirmLabel || t('common.confirm', 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </FeedbackContext.Provider>
  )
}
