import React from 'react'

type SummaryBlock = { tag: 'p' | 'h4' | 'ul' | 'ol'; lines: string[] }

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, index) =>
    index % 2 ? <strong key={index}>{part.slice(2, -2)}</strong> : part,
  )
}

export function SubtitleSummaryMarkdown({ text }: { text: string }) {
  const blocks: SummaryBlock[] = []
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim()
    if (!line) continue
    const heading = line.match(/^#{1,6}\s+(.+)$/)
    const bullet = line.match(/^[-*+•]\s+(.+)$/)
    const numbered = line.match(/^\d+[.)]\s+(.+)$/)
    const item = (bullet ?? numbered)?.[1]
    if (item) {
      const tag = bullet ? 'ul' : 'ol'
      const last = blocks.at(-1)
      if (last?.tag === tag) last.lines.push(item)
      else blocks.push({ tag, lines: [item] })
    } else {
      blocks.push({ tag: heading ? 'h4' : 'p', lines: [heading?.[1] ?? line] })
    }
  }

  return <>{blocks.map(({ tag: Tag, lines }, index) =>
    Tag === 'ul' || Tag === 'ol'
      ? <Tag key={index}>{lines.map((line, item) => <li key={item}>{inline(line)}</li>)}</Tag>
      : <Tag key={index}>{inline(lines[0])}</Tag>,
  )}</>
}
