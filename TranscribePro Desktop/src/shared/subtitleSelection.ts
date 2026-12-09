import type { SubtitleEntry } from '../types'

export function finalizedSubtitles(entries: SubtitleEntry[]): SubtitleEntry[] {
  const realEntries = entries.filter((entry) => entry.entryKind !== 'resume_divider')
  const pending = realEntries.findIndex((entry) => !entry.isFinal)
  return pending === -1 ? realEntries : realEntries.slice(0, pending)
}

export function selectedSubtitleText(list: HTMLElement): string {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return ''
  const range = selection.getRangeAt(0)
  if (!list.contains(range.commonAncestorContainer)) return ''

  const lines: string[] = []
  for (const element of list.querySelectorAll<HTMLElement>('[data-subtitle-text]')) {
    if (!range.intersectsNode(element)) continue
    const clipped = document.createRange()
    clipped.selectNodeContents(element)
    if (element.contains(range.startContainer)) clipped.setStart(range.startContainer, range.startOffset)
    if (element.contains(range.endContainer)) clipped.setEnd(range.endContainer, range.endOffset)
    const content = clipped.cloneContents()
    content.querySelectorAll('[data-subtitle-status]').forEach((badge) => badge.remove())
    const text = content.textContent ?? ''
    if (text.trim()) lines.push(text)
  }
  return lines.join('\n')
}
