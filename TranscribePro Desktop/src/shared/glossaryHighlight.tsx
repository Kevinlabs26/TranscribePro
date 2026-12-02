import React from 'react'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const WORD_CHARACTER = String.raw`[[\p{L}\p{N}\p{M}_]--[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{323af}]]`
const wordCharacter = new RegExp(WORD_CHARACTER, 'v')

export function createGlossaryHighlighter(phrases: string[]) {
  const unique = [...new Set(phrases.map(phrase => phrase.trim()).filter(Boolean))]
  const pattern = unique.sort((a, b) => b.length - a.length).map(phrase => {
    const characters = Array.from(phrase)
    const before = wordCharacter.test(characters[0]) ? `(?<!${WORD_CHARACTER})` : ''
    const after = wordCharacter.test(characters[characters.length - 1]) ? `(?!${WORD_CHARACTER})` : ''
    return before + escapeRegExp(phrase) + after
  }).join('|')
  const matcher = pattern ? new RegExp(`(${pattern})`, 'giv') : null

  return (text: string): React.ReactNode => {
    if (!text || !matcher) return text
    let parts: string[]
    try {
      parts = text.split(matcher)
    } catch (error) {
      if (error instanceof SyntaxError) return text
      throw error
    }
    if (parts.length === 1) return text
    return parts.map((part, index) => index % 2 === 1
      ? <mark key={index} className="glossary-hit" title={part}>{part}</mark>
      : part)
  }
}
