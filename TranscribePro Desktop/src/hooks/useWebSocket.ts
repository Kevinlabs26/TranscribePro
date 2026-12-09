/**
 * TranscribePro - WebSocket connection hook
 *
 * Auto-reconnect, event dispatch, lifecycle management
 */

import { useEffect, useRef, useCallback, useState } from 'react'
import type { WSEvent } from '../types'
import { DAEMON_PORT } from '../shared/constants'

const wsUrl = () => `ws://127.0.0.1:${DAEMON_PORT}/ws/stream`

interface UseWebSocketOptions {
  /** Called after the WebSocket transitions to OPEN. */
  onOpen?: () => void
  /** Called when the WebSocket closes (after any retry schedule). */
  onClose?: () => void
  /** Called for every parsed WSEvent received from the daemon. */
  onEvent?: (event: WSEvent) => void
  /** Reconnect automatically after a disconnect. Defaults to true. */
  autoReconnect?: boolean
  /** Max number of exponential-backoff retries before plateauing. Defaults to 10. */
  maxRetries?: number
}

interface UseWebSocketReturn {
  /** True when the WebSocket is currently OPEN. */
  connected: boolean
  /** Queue a JSON-serializable message; flushed when the socket opens. */
  send: (data: Record<string, unknown>) => void
  /** Tear down the WebSocket and stop retrying. */
  disconnect: () => void
  /** (Re)open the WebSocket; safe to call from any state. */
  connect: () => void
  /** Number of reconnect attempts since the last successful open. */
  retryCount: number
}

export function useWebSocket(options: UseWebSocketOptions): UseWebSocketReturn {
  const {
    onOpen,
    onClose,
    onEvent,
    autoReconnect = true,
    maxRetries = 10,
  } = options

  const wsRef = useRef<WebSocket | null>(null)
  const [connected, setConnected] = useState(false)
  const [retryCount, setRetryCount] = useState(0)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pendingRef = useRef<Record<string, unknown>[]>([])
  const mountedRef = useRef(true)
  const onEventRef = useRef(onEvent)
  onEventRef.current = onEvent

  // Cancel any pending retry; called from disconnect() and before each new connect().
  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current)
      retryTimerRef.current = null
    }
  }, [])

  // Open the WebSocket. Idempotent: returns immediately if already open or connecting.
  const connect = useCallback(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN ||
        wsRef.current?.readyState === WebSocket.CONNECTING) {
      return
    }

    try {
      const ws = new WebSocket(wsUrl())
      wsRef.current = ws

      ws.onopen = () => {
        if (!mountedRef.current) return
        setConnected(true)
        setRetryCount(0)
        const token =
          window.electronAPI?.getDaemonToken?.()
          ?? (window.electronAPI as { daemonToken?: string } | undefined)?.daemonToken
        if (!token) {
          ws.close(1008, "Missing daemon authentication token")
          return
        }
        ws.send(JSON.stringify({ type: "auth", token }))
        for (const message of pendingRef.current.splice(0)) {
          ws.send(JSON.stringify(message))
        }
        onOpen?.()
      }

      ws.onmessage = (event) => {
        try {
          const parsed: WSEvent = JSON.parse(event.data)
          onEventRef.current?.(parsed)
        } catch {
          // Ignore malformed frames; the daemon should never send them,
          // and dropping here is safer than crashing the UI thread.
        }
      }

      ws.onclose = () => {
        if (!mountedRef.current) return
        wsRef.current = null
        setConnected(false)
        onClose?.()

        // Auto-reconnect schedule. Exponential backoff up to a cap so the
        // UI keeps trying even if the daemon takes a while to come back.
        if (autoReconnect && mountedRef.current) {
          setRetryCount((prev) => {
            const next = prev + 1
            // Exponential backoff 1s..30s for the first maxRetries attempts,
            // then keep retrying at the capped 30s cadence forever — a daemon
            // auto-restart must never leave the UI stuck disconnected.
            const attempt = next <= maxRetries ? next : 6
            const delay = Math.min(1000 * Math.pow(2, attempt - 1), 30_000)
            clearRetryTimer()
            retryTimerRef.current = setTimeout(connect, delay)
            return next
          })
        }
      }

      ws.onerror = (event) => {
        // onclose always fires after onerror and drives the reconnect loop,
        // but the user has no way to see *why* a connect failed. Surface a
        // minimal diagnostic in the dev console so a broken daemon URL or
        // dropped auth token doesn't show up as silent black screen.
        //
        // Note: a browser `Event` (which `onerror` receives) does NOT
        // expose `.reason` — that field belongs to `CloseEvent` on
        // `onclose`. The previous code read it from the wrong event type
        // and always fell through to the "unknown" branch.
        if (typeof console !== "undefined" && console.debug) {
          const type = (event as { type?: string } | null)?.type || "error"
          const target = (event as { target?: { url?: string } } | null)?.target
          const url = target?.url || "(no url)"
          console.debug(`[useWebSocket] ${type} while connecting to ${url}`)
        }
      }
    } catch {
      // WebSocket constructor can throw if the URL is malformed; treat as
      // a failed connect and let the retry path take over.
    }
  }, [autoReconnect, maxRetries, onOpen, onClose, clearRetryTimer])

  // Send a JSON message. If the socket is not open, queue it (bounded) and
  // trigger a reconnect so the queue drains as soon as we are back online.
  const send = useCallback((data: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(data))
    } else {
      // Bound the offline queue so long disconnects cannot grow without limit.
      if (pendingRef.current.length >= 100) pendingRef.current.shift()
      pendingRef.current.push(data)
      connect()
    }
  }, [connect])

  // Tear down the socket and any pending retry; safe to call multiple times.
  const disconnect = useCallback(() => {
    clearRetryTimer()
    wsRef.current?.close()
    wsRef.current = null
    pendingRef.current = []
    setConnected(false)
  }, [clearRetryTimer])

  // Mount/unmount lifecycle: flip mountedRef so async callbacks after
  // unmount become no-ops, and disconnect on unmount.
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      disconnect()
    }
  }, [disconnect])

  return { connected, send, disconnect, connect, retryCount }
}
