export interface TypedSpeechKeyInput {
  key: string
  shiftKey: boolean
  altKey: boolean
  repeat?: boolean
  isComposing?: boolean
  keyCode?: number
}

// Enter (including Ctrl/Cmd+Enter) submits typed speech; Shift+Enter inserts a newline.
// IME composition Enter (isComposing or legacy keyCode 229) is ignored to prevent premature send.
export function shouldSubmitTypedSpeechKey(input: TypedSpeechKeyInput): boolean {
  if (input.key !== 'Enter') return false
  if (input.shiftKey || input.altKey || input.repeat) return false
  if (input.isComposing || input.keyCode === 229) return false
  return true
}
