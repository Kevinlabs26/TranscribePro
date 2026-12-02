/**
 * TranscribePro - Error boundary component
 *
 * Catches unhandled render errors to prevent white screen.
 * Shows user-friendly error messages with retry/restart buttons.
 */

import React, { Component, ErrorInfo, ReactNode } from 'react'

interface Props {
  children: ReactNode
  t?: (key: string, fallback?: string) => string
}

interface State {
  hasError: boolean
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, error: null }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
 console.error('[ErrorBoundary] :', error, errorInfo)
  }

 /** Reload ( Daemon ) */
  handleReload = () => {
    window.location.reload()
  }

 /** Daemon + */
  handleRestart = async () => {
    if (window.electronAPI) {
      await window.electronAPI.restartDaemon()
    }
    window.location.reload()
  }

  render() {
    if (this.state.hasError) {
      const t = this.props.t || ((_key: string, fallback?: string) => fallback || '')
      return (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100vh',
          background: '#0f0f0f',
          color: '#ececec',
          fontFamily: '"Inter", -apple-system, sans-serif',
          padding: 24,
          textAlign: 'center',
          gap: 12,
        }}>
          <div style={{ fontSize: 48, lineHeight: 1, marginBottom: 4 }}>⚠️</div>
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{t('errors.crash_title', 'Something went wrong')}</h1>
          <p style={{ fontSize: 13, color: '#a3a3a3', maxWidth: 400, lineHeight: 1.6, margin: 0 }}>
                {t('errors.crash_desc', 'An unexpected error occurred in TranscribePro.')}
          </p>
          {this.state.error && (
            <div style={{
              fontSize: 11,
              color: '#6b6b6b',
              background: 'rgba(255,255,255,0.03)',
              border: '1px solid rgba(255,255,255,0.06)',
              borderRadius: 8,
              padding: '8px 12px',
              maxWidth: 400,
              wordBreak: 'break-word',
              fontFamily: '"SF Mono", monospace',
            }}>
              {this.state.error.message}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <button
              onClick={this.handleReload}
              style={{
                padding: '8px 20px',
                background: '#f97316',
                color: 'white',
                border: 'none',
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {t('errors.crash_reload', 'Reload')}
            </button>
            <button
              onClick={this.handleRestart}
              style={{
                padding: '8px 20px',
                background: 'transparent',
                color: '#8891a5',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 6,
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              {t('errors.crash_restart', 'Restart Engine')}
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
