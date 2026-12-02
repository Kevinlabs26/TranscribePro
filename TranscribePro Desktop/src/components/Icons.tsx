/**
 * TranscribePro - Unified SVG icon set
 *
 * Style: 24×24 viewport, 1.5px stroke, round linecap/linejoin
 * : Lucide / Radix Icons
 */

import React from 'react'
import appIcon from '../../build/icon-256.png'

type Props = { size?: number; className?: string; style?: React.CSSProperties }

function Svg({ size = 20, className, style, children, viewBox = '0 0 24 24' }: Props & { children: React.ReactNode; viewBox?: string }) {
  return (
    <svg width={size} height={size} viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={className} style={{ flexShrink: 0, ...style }}>
      {children}
    </svg>
  )
}

/* ===== Navigation icons ===== */

export const StarIcon: React.FC<Props> = (props) => (
  <Svg {...props}>
    <path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
  </Svg>
)

export const MicIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <line x1="8" y1="23" x2="16" y2="23" />
  </Svg>
)

export const SpeakerIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
  </Svg>
)

export const EarIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M6 9a6 6 0 0 1 12 0c0 3.4-1.7 4.8-3.5 6.1-1.3.9-1.5 1.8-1.5 3.9" />
    <path d="M9 12a3 3 0 0 1 6 0c0 1.6-.8 2.3-2.1 3.2-.9.6-1.4 1.5-1.4 2.8" />
  </Svg>
)

export const MessageIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M5 4h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H10l-5 3v-3a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z" />
    <path d="M7 10h10M7 14h6" />
  </Svg>
)

export const RecordIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
  </Svg>
)

export const HistoryIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </Svg>
)

export const BillingIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
    <line x1="1" y1="10" x2="23" y2="10" />
  </Svg>
)

export const ChartIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <line x1="18" y1="20" x2="18" y2="10" />
    <line x1="12" y1="20" x2="12" y2="4" />
    <line x1="6" y1="20" x2="6" y2="14" />
  </Svg>
)

export const SettingsIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </Svg>
)

export const SlidersIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <line x1="4" y1="6" x2="20" y2="6" />
    <line x1="4" y1="12" x2="20" y2="12" />
    <line x1="4" y1="18" x2="20" y2="18" />
    <circle cx="9" cy="6" r="2" fill="currentColor" stroke="none" />
    <circle cx="15" cy="12" r="2" fill="currentColor" stroke="none" />
    <circle cx="11" cy="18" r="2" fill="currentColor" stroke="none" />
  </Svg>
)

export const SplitViewIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M12 5v14" />
  </Svg>
)

export const KeyboardIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9 15h6" />
  </Svg>
)
export const LogoIcon: React.FC<Props> = ({ size = 20, className, style }) => (
  <img src={appIcon} width={size} height={size} className={className}
    alt="" aria-hidden="true" style={{ flexShrink: 0, ...style }} />
)

/* ===== Action icons ===== */

export const PlayIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polygon points="5 3 19 12 5 21 5 3" />
  </Svg>
)

export const PauseIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="6" y="4" width="4" height="16" rx="1" />
    <rect x="14" y="4" width="4" height="16" rx="1" />
  </Svg>
)

export const DownloadIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </Svg>
)

export const ChevronRightIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="9 18 15 12 9 6" />
  </Svg>
)

export const StopIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="4" y="4" width="16" height="16" rx="2" />
  </Svg>
)

export const SearchIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="8" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </Svg>
)

export const SwapIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="17 1 21 5 17 9" />
    <path d="M3 11V9a4 4 0 0 1 4-4h14" />
    <polyline points="7 23 3 19 7 15" />
    <path d="M21 13v2a4 4 0 0 1-4 4H3" />
  </Svg>
)

export const RefreshIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="23 4 23 10 17 10" />
    <polyline points="1 20 1 14 7 14" />
    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
  </Svg>
)

export const TestIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="23" />
    <circle cx="12" cy="12" r="2" fill="currentColor" opacity="0.3" />
  </Svg>
)

export const LockIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </Svg>
)

export const UnlockIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 9.9-1" />
  </Svg>
)

export const CloseIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </Svg>
)

export const MinusIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <line x1="5" y1="12" x2="19" y2="12" />
  </Svg>
)

export const MaximizeIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
  </Svg>
)

export const ChevronDownIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="6 9 12 15 18 9" />
  </Svg>
)

export const ChevronUpIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="18 15 12 9 6 15" />
  </Svg>
)

export const ChatIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </Svg>
)

export const EditIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
    <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
  </Svg>
)

export const UserIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
    <circle cx="12" cy="7" r="4" />
  </Svg>
)

export const KeyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 22s-8-4-8-10c0-3.3 2.7-6 6-6s6 2.7 6 6c0 6-6 10-6 10z" />
    <circle cx="12" cy="10" r="2" fill="currentColor" />
  </Svg>
)

export const ClockIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" />
    <polyline points="12 6 12 12 16 14" />
  </Svg>
)

export const BookIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    <line x1="8" y1="7" x2="16" y2="7" />
    <line x1="8" y1="11" x2="14" y2="11" />
  </Svg>
)

export const ZapIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </Svg>
)

export const GiftIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="20 12 20 22 4 22 4 12" />
    <rect x="2" y="7" width="20" height="5" />
    <line x1="12" y1="22" x2="12" y2="7" />
    <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
    <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
  </Svg>
)

export const ShieldIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
  </Svg>
)

export const SparklesIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5L12 3z" />
    <path d="M5 16l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3z" opacity="0.6" />
    <path d="M19 14l.5 1.5 1.5.5-1.5.5-.5 1.5-.5-1.5-1.5-.5 1.5-.5.5-1.5z" opacity="0.4" />
  </Svg>
)

export const CheckCircleIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
    <polyline points="22 4 12 14.01 9 11.01" />
  </Svg>
)

export const TrendingUpIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="23 6 13.5 15.5 8.5 10.5 1 18" />
    <polyline points="17 6 23 6 23 12" />
  </Svg>
)

export const CreditCardIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <rect x="1" y="4" width="22" height="16" rx="2" ry="2" />
    <line x1="1" y1="10" x2="23" y2="10" />
  </Svg>
)

export const MicEmptyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="22" />
    <circle cx="12" cy="19" r="2" fill="currentColor" opacity="0.15" />
    <line x1="8" y1="22" x2="16" y2="22" />
  </Svg>
)

export const MicActiveIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z" />
    <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
    <line x1="12" y1="19" x2="12" y2="22" />
    <circle cx="12" cy="19" r="2" fill="currentColor" />
    <line x1="8" y1="22" x2="16" y2="22" />
  </Svg>
)

export const HistoryEmptyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="10" opacity="0.3" />
    <polyline points="12 6 12 12 16 14" />
  </Svg>
)

export const SearchEmptyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="8" opacity="0.3" />
    <line x1="21" y1="21" x2="16.65" y2="16.65" />
  </Svg>
)

export const TrashIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    <line x1="10" y1="11" x2="10" y2="17" />
    <line x1="14" y1="11" x2="14" y2="17" />
  </Svg>
)

export const LoaderIcon: React.FC<Props> = (p) => (
  <Svg {...p} className={`icon-spin ${p.className || ''}`}>
    <path d="M21 12a9 9 0 1 1-6.219-8.56" />
  </Svg>
)

export const BookEmptyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" opacity="0.35" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
    <line x1="10" y1="8" x2="16" y2="8" opacity="0.4" />
    <line x1="10" y1="12" x2="14" y2="12" opacity="0.35" />
  </Svg>
)

export const ChartEmptyIcon: React.FC<Props> = (p) => (
  <Svg {...p}>
    <line x1="18" y1="20" x2="18" y2="12" opacity="0.35" />
    <line x1="12" y1="20" x2="12" y2="6" opacity="0.55" />
    <line x1="6" y1="20" x2="6" y2="14" opacity="0.4" />
    <line x1="3" y1="20" x2="21" y2="20" />
  </Svg>
)
