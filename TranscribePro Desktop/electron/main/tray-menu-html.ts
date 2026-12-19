/**
 * TranscribePro - Localized template builder for the custom system tray menu.
 *
 * Uses clean thin-stroke SVG icons and brand orange hover accents matching the
 * main workspace instead of OS-rendered emojis.
 */

import { APP_DISPLAY_NAME } from '../../src/shared/product'

export type TrayLocale = 'zh' | 'en' | 'fr' | 'ja' | 'ko' | 'es'

export type TrayMenuAction =
  | 'toggle_receive'
  | 'toggle_send'
  | 'show_window'
  | 'toggle_subtitle'
  | 'quit'

export interface TrayMenuState {
  isReceiving: boolean
  isSending: boolean
  locale: TrayLocale
  theme: 'light' | 'dark'
}

interface TrayLabelSet {
  paused: string
  receiving: string
  sending: string
  startReceive: string
  stopReceive: string
  startSend: string
  stopSend: string
  showWindow: string
  toggleSubtitle: string
  quit: string
}

const TRAY_LABELS: Record<TrayLocale, TrayLabelSet> = {
  zh: {
    paused: '已暂停', receiving: '听对方中', sending: '说给对方中',
    startReceive: '开始听对方', stopReceive: '停止听对方',
    startSend: '开始说给对方', stopSend: '停止说给对方',
    showWindow: '显示主窗口', toggleSubtitle: '悬浮字幕窗口',
    quit: `退出 ${APP_DISPLAY_NAME}`,
  },
  en: {
    paused: 'Paused', receiving: 'Listening', sending: 'Speaking',
    startReceive: 'Start listening', stopReceive: 'Stop listening',
    startSend: 'Start speaking', stopSend: 'Stop speaking',
    showWindow: 'Show main window', toggleSubtitle: 'Floating subtitles',
    quit: `Quit ${APP_DISPLAY_NAME}`,
  },
  fr: {
    paused: 'En pause', receiving: 'Écoute', sending: 'Parole',
    startReceive: 'Démarrer l\'écoute', stopReceive: 'Arrêter l\'écoute',
    startSend: 'Démarrer la parole', stopSend: 'Arrêter la parole',
    showWindow: 'Afficher la fenêtre', toggleSubtitle: 'Sous-titres flottants',
    quit: `Quitter ${APP_DISPLAY_NAME}`,
  },
  ja: {
    paused: '一時停止', receiving: '受信中', sending: '発話中',
    startReceive: '受信を開始', stopReceive: '受信を停止',
    startSend: '発話を開始', stopSend: '発話を停止',
    showWindow: 'メインウィンドウを表示', toggleSubtitle: 'フローティング字幕',
    quit: `${APP_DISPLAY_NAME} を終了`,
  },
  ko: {
    paused: '일시정지', receiving: '수신 중', sending: '발화 중',
    startReceive: '수신 시작', stopReceive: '수신 중지',
    startSend: '발화 시작', stopSend: '발화 중지',
    showWindow: '메인 창 표시', toggleSubtitle: '플로팅 자막',
    quit: `${APP_DISPLAY_NAME} 종료`,
  },
  es: {
    paused: 'En pausa', receiving: 'Escuchando', sending: 'Hablando',
    startReceive: 'Iniciar escucha', stopReceive: 'Detener escucha',
    startSend: 'Iniciar voz', stopSend: 'Detener voz',
    showWindow: 'Mostrar ventana', toggleSubtitle: 'Subtítulos flotantes',
    quit: `Salir de ${APP_DISPLAY_NAME}`,
  },
}

const ICONS = {
  ear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8.5a6.5 6.5 0 1 1 13 0c0 6-6 6-6 10a3.5 3.5 0 1 1-7 0"/><path d="M15 8.5a2.5 2.5 0 0 0-5 0v1a2 2 0 1 1 0 4"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>',
  window: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2.5"/><line x1="3" y1="9" x2="21" y2="9"/></svg>',
  caption: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2.5"/><line x1="7" y1="12" x2="13" y2="12"/><line x1="7" y1="15.5" x2="17" y2="15.5"/></svg>',
  power: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/></svg>',
}

function escapeHtml(raw: string): string {
  return String(raw || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function normalizeTrayLocale(raw: string | undefined): TrayLocale {
  const code = String(raw || '').trim().toLowerCase().slice(0, 2)
  return code in TRAY_LABELS ? (code as TrayLocale) : 'zh'
}

export function getTrayTooltip(state: Pick<TrayMenuState, 'isReceiving' | 'isSending' | 'locale'>): string {
  const labels = TRAY_LABELS[state.locale]
  const active: string[] = []
  if (state.isReceiving) active.push(labels.receiving)
  if (state.isSending) active.push(labels.sending)
  return active.length > 0 ? `${APP_DISPLAY_NAME} - ${active.join(' · ')}` : APP_DISPLAY_NAME
}

function buildTrayMenuCss(isDark: boolean): string {
  const p = isDark
    ? { bg: '#161a22', border: 'rgba(255,255,255,0.10)', sep: 'rgba(255,255,255,0.08)', text: '#e2e8f0', muted: '#94a3b8', hoverBg: 'rgba(249,115,22,0.16)', hoverText: '#fb923c', pillBg: 'rgba(255,255,255,0.07)', pillText: '#94a3b8', dangerBg: 'rgba(239,68,68,0.16)', dangerText: '#f87171', shadow: '0 14px 32px rgba(0,0,0,0.48)' }
    : { bg: '#ffffff', border: 'rgba(15,23,42,0.10)', sep: 'rgba(15,23,42,0.07)', text: '#1e293b', muted: '#64748b', hoverBg: 'rgba(249,115,22,0.11)', hoverText: '#ea580c', pillBg: '#f1f5f9', pillText: '#64748b', dangerBg: 'rgba(239,68,68,0.10)', dangerText: '#dc2626', shadow: '0 12px 28px rgba(15,23,42,0.16)' }
  return `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: transparent; user-select: none;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei UI", sans-serif; }
  .wrap { width: 100%; height: 100%; padding: 8px; display: flex; }
  .card { flex: 1; display: flex; flex-direction: column; gap: 2px; background: ${p.bg};
    border: 1px solid ${p.border}; border-radius: 12px; box-shadow: ${p.shadow}; padding: 6px; }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px 8px; }
  .brand { display: flex; align-items: center; gap: 7px; font-size: 12.5px; font-weight: 700; color: ${p.text}; }
  .brand img { width: 18px; height: 18px; border-radius: 5px; }
  .pill { font-size: 10.5px; font-weight: 600; padding: 2px 7px; border-radius: 999px;
    background: ${p.pillBg}; color: ${p.pillText}; display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
  .pill.is-active { background: rgba(16,185,129,0.14); color: #10b981; }
  .dot { width: 6px; height: 6px; border-radius: 999px; background: currentColor; }
  .sep { height: 1px; background: ${p.sep}; margin: 3px 6px; }
  .item { width: 100%; border: 0; background: transparent; border-radius: 8px; padding: 7px 9px;
    display: flex; align-items: center; gap: 9px; font-size: 12.5px; font-weight: 500;
    color: ${p.text}; cursor: pointer; text-align: left; transition: background 120ms ease, color 120ms ease; }
  .item svg { width: 15px; height: 15px; flex-shrink: 0; color: ${p.muted}; transition: color 120ms ease; }
  .item:hover { background: ${p.hoverBg}; color: ${p.hoverText}; }
  .item:hover svg { color: ${p.hoverText}; }
  .item.is-running { color: ${p.dangerText}; }
  .item.is-running svg { color: ${p.dangerText}; }
  .item.is-running:hover, .item.is-danger:hover { background: ${p.dangerBg}; color: ${p.dangerText}; }
  .item.is-danger:hover svg { color: ${p.dangerText}; }`
}

function renderItem(action: TrayMenuAction, icon: string, label: string, extraClass = ''): string {
  return `<button class="item${extraClass}" type="button" data-action="${action}">${icon}<span>${escapeHtml(label)}</span></button>`
}

export function buildTrayMenuHtml(state: TrayMenuState, iconDataUrl: string): string {
  const labels = TRAY_LABELS[state.locale]
  const active: string[] = []
  if (state.isReceiving) active.push(labels.receiving)
  if (state.isSending) active.push(labels.sending)
  const isActive = active.length > 0
  const pillText = isActive ? active.join(' · ') : labels.paused
  const brandIcon = iconDataUrl ? `<img src="${iconDataUrl}" alt="" />` : ''
  return `<!DOCTYPE html><html><head><meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'" />
<style>${buildTrayMenuCss(state.theme === 'dark')}</style></head><body><div class="wrap"><div class="card">
  <div class="head"><span class="brand">${brandIcon}<span>${escapeHtml(APP_DISPLAY_NAME)}</span></span>
    <span class="pill${isActive ? ' is-active' : ''}"><span class="dot"></span>${escapeHtml(pillText)}</span></div>
  <div class="sep"></div>
  ${renderItem('toggle_receive', state.isReceiving ? ICONS.stop : ICONS.ear, state.isReceiving ? labels.stopReceive : labels.startReceive, state.isReceiving ? ' is-running' : '')}
  ${renderItem('toggle_send', state.isSending ? ICONS.stop : ICONS.mic, state.isSending ? labels.stopSend : labels.startSend, state.isSending ? ' is-running' : '')}
  <div class="sep"></div>
  ${renderItem('show_window', ICONS.window, labels.showWindow)}
  ${renderItem('toggle_subtitle', ICONS.caption, labels.toggleSubtitle)}
  <div class="sep"></div>
  ${renderItem('quit', ICONS.power, labels.quit, ' is-danger')}
</div></div><script>
  document.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', () => window.electronAPI?.invokeTrayMenuAction?.(btn.getAttribute('data-action')))
  })
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') window.electronAPI?.dismissTrayMenu?.() })
</script></body></html>`
}
