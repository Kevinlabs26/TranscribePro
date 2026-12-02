/**
 * Small non-blocking toast for informational errors (e.g. recorder write
 * failures). Auto-dismisses after `durationMs` (default 5 s) and stacks
 * vertically. Use for "user should know but can keep working" events,
 * not for actionable errors (those belong in `ActionErrorBanner`).
 */
import React, { useEffect } from 'react'

export interface ToastItem {
  id: string
  title: string
  message?: string
  /** Severity: controls the accent colour. Default `info`. */
  variant?: 'info' | 'warn' | 'error'
}

interface Props {
  toasts: ToastItem[]
  /** Auto-dismiss timeout per toast, in ms. Default 5000. */
  durationMs?: number
  onDismiss: (id: string) => void
}

export const ToastStack: React.FC<Props> = ({ toasts, durationMs = 5000, onDismiss }) => {
  return (
    <div className="toast-stack" role="region" aria-label="Notifications">
      {toasts.map((t) => (
        <Toast key={t.id} item={t} durationMs={durationMs} onDismiss={onDismiss} />
      ))}
    </div>
  )
}

const Toast: React.FC<{ item: ToastItem; durationMs: number; onDismiss: (id: string) => void }> = ({
  item,
  durationMs,
  onDismiss,
}) => {
  useEffect(() => {
    const handle = window.setTimeout(() => onDismiss(item.id), durationMs)
    return () => window.clearTimeout(handle)
  }, [item.id, durationMs, onDismiss])

  const variant = item.variant || 'info'
  return (
    <div className={`toast toast--${variant}`} role="status">
      <div className="toast-body">
        <div className="toast-title">{item.title}</div>
        {item.message && <div className="toast-msg">{item.message}</div>}
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss"
        onClick={() => onDismiss(item.id)}
      >
        ×
      </button>
    </div>
  )
}
