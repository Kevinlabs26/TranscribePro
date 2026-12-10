import React from 'react'
import type { ProviderBrandId } from './ProviderBrandIcon'

function OpenAiMark() {
  const angles = [0, 60, 120, 180, 240, 300]
  return (
    <g fill="none" stroke="#10A37F" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      {angles.map((deg) => (
        <path
          key={deg}
          d="M12 4.2a3.3 3.3 0 0 1 3.1 2.2l1.1 3.2-4.2 2.4-2.8-1.6V7a2.8 2.8 0 0 1 2.8-2.8Z"
          transform={`rotate(${deg} 12 12)`}
        />
      ))}
    </g>
  )
}

function GeminiMark(uid: string) {
  const gradId = `gemini-grad-${uid}`
  return (
    <>
      <defs>
        <linearGradient id={gradId} x1="15%" y1="10%" x2="88%" y2="88%">
          <stop offset="0%" stopColor="#EA4335" />
          <stop offset="38%" stopColor="#FBBC05" />
          <stop offset="68%" stopColor="#34A853" />
          <stop offset="100%" stopColor="#4285F4" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#${gradId})`}
        d="M12 2.2C12 8.1 15.9 12 21.8 12C15.9 12 12 15.9 12 21.8C12 15.9 8.1 12 2.2 12C8.1 12 12 8.1 12 2.2Z"
      />
    </>
  )
}

function GroqMark() {
  return (
    <g fill="none" stroke="#F55036" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11.6" cy="9.6" r="4.6" />
      <path d="M16.2 9.6v6.2a4.6 4.6 0 0 1-7.4 3.6" />
    </g>
  )
}

function VertexMark() {
  return (
    <>
      <polygon
        fill="rgba(96,165,250,0.14)"
        stroke="#60A5FA"
        strokeWidth="1.8"
        strokeLinejoin="round"
        points="12,3 19.8,7.5 19.8,16.5 12,21 4.2,16.5 4.2,7.5"
      />
      <circle cx="12" cy="3" r="1.4" fill="#3B82F6" />
      <circle cx="19.8" cy="7.5" r="1.4" fill="#3B82F6" />
      <circle cx="19.8" cy="16.5" r="1.4" fill="#3B82F6" />
      <circle cx="12" cy="21" r="1.4" fill="#3B82F6" />
      <circle cx="4.2" cy="16.5" r="1.4" fill="#3B82F6" />
      <circle cx="4.2" cy="7.5" r="1.4" fill="#3B82F6" />
      <path fill="#60A5FA" d="M12 6.8C12 10 14 12 17.2 12C14 12 12 14 12 17.2C12 14 10 12 6.8 12C10 12 12 10 12 6.8Z" />
    </>
  )
}

function AnthropicMark() {
  return (
    <>
      <rect x="2" y="2" width="20" height="20" rx="5" fill="rgba(217,119,87,0.16)" />
      <path fill="none" stroke="#E08B6D" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" d="M6.4 17.2L9.8 6.8L13.2 17.2M7.6 14h4.4" />
      <path fill="none" stroke="#E08B6D" strokeWidth="2.1" strokeLinecap="round" d="M14.2 6.8L17.6 17.2" />
    </>
  )
}

function DeepLMark() {
  return (
    <>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#0F2B46" />
      <polygon
        fill="none"
        stroke="#00C4E6"
        strokeWidth="1.9"
        strokeLinejoin="round"
        points="12,5.6 17.6,8.8 17.6,15.2 12,18.4 6.4,15.2 6.4,8.8"
      />
      <circle cx="12" cy="12" r="2.2" fill="#00C4E6" />
    </>
  )
}

function OpenRouterMark(uid: string) {
  const gradId = `or-grad-${uid}`
  return (
    <>
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#6366F1" />
          <stop offset="100%" stopColor="#4338CA" />
        </linearGradient>
      </defs>
      <rect x="2" y="3.5" width="20" height="17" rx="8.5" fill={`url(#${gradId})`} />
      <path fill="#FFFFFF" d="M10.4 7.5a4.5 4.5 0 1 0 3.7 7l3.2 2v-2.2l-1.9-1.1a4.5 4.5 0 0 0 0-2.4l1.9-1.1V7.5l-3.2 2a4.5 4.5 0 0 0-3.7-2Z" />
      <circle cx="10.4" cy="12" r="2" fill={`url(#${gradId})`} />
    </>
  )
}

function DeepSeekMark() {
  return (
    <path
      fill="#4D6BFE"
      d="M19.8 10.6c-.8-.3-1.7 0-2.2.7-.8-.9-2.2-1.7-4.3-1.7-1.2 0-2.3.3-3.2.8-.6-1.4-2.1-2.5-3.9-2.4-.5 0-.8.4-.6.9.5.9 1.3 1.7 2.2 2.2-.8.9-1.2 2.1-1.2 3.3 0 2.9 2.7 5.2 6.5 5.2 3.5 0 6.2-2 6.9-4.7.3-1 .8-1.7 1.3-2.2.5-.5.2-1.7-1.5-2.1Zm-5.1 4.2a1.1 1.1 0 1 1 0-2.2 1.1 1.1 0 0 1 0 2.2Z"
    />
  )
}

function CerebrasMark() {
  return (
    <g fill="none" stroke="#F15A29" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M16.5 6.8a6.8 6.8 0 1 0 0 10.4" />
      <path d="M14.3 9.2a3.7 3.7 0 1 0 0 5.6" />
      <circle cx="17.5" cy="12" r="1.4" fill="#F15A29" stroke="none" />
    </g>
  )
}

function OllamaMark() {
  return (
    <g fill="currentColor">
      <path d="M7.5 3.6c.9 0 1.7.8 2 2.1.8-.3 1.6-.4 2.5-.4s1.7.1 2.5.4c.3-1.3 1.1-2.1 2-2.1 1 0 1.7 1.1 1.4 3l-.2 2c.7.9 1.1 2.1 1.1 3.4 0 3.7-3 6.6-6.8 6.6s-6.8-2.9-6.8-6.6c0-1.3.4-2.5 1.1-3.4l-.2-2c-.3-1.9.4-3 1.4-3Z" />
      <ellipse cx="12" cy="14.5" rx="3.4" ry="2.6" fill="var(--bg-card, #18181b)" />
      <circle cx="9.2" cy="11.2" r="1" fill="var(--bg-card, #18181b)" />
      <circle cx="14.8" cy="11.2" r="1" fill="var(--bg-card, #18181b)" />
      <path fill="currentColor" d="M11 13.7h2l-1 1.2z" />
    </g>
  )
}

function LocalGatewayMark() {
  return (
    <>
      <rect x="4" y="4.5" width="16" height="6" rx="2" fill="#0F766E" />
      <rect x="4" y="13.5" width="16" height="6" rx="2" fill="#0D9488" />
      <circle cx="7.5" cy="7.5" r="1.1" fill="#99F6E4" />
      <circle cx="7.5" cy="16.5" r="1.1" fill="#99F6E4" />
    </>
  )
}

/** Render a crisp multicolor brand mark for the resolved provider vendor. */
export function renderBrandMark(brand: ProviderBrandId, uid: string): React.ReactNode {
  switch (brand) {
    case 'openai': return <OpenAiMark />
    case 'gemini': return GeminiMark(uid)
    case 'groq': return <GroqMark />
    case 'vertex': return <VertexMark />
    case 'anthropic': return <AnthropicMark />
    case 'deepl': return <DeepLMark />
    case 'openrouter': return OpenRouterMark(uid)
    case 'deepseek': return <DeepSeekMark />
    case 'cerebras': return <CerebrasMark />
    case 'ollama': return <OllamaMark />
    case 'local-gateway': return <LocalGatewayMark />
    default:
      return <polygon fill="#94A3B8" points="12,3.2 19.6,7.6 19.6,16.4 12,20.8 4.4,16.4 4.4,7.6" />
  }
}
