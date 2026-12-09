import React from 'react'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function highlightString(text: string, matcher: RegExp, keyPrefix: string): React.ReactNode {
  if (!text) return text
  const parts = text.split(matcher)
  if (parts.length === 1) return text
  return parts.map((part, index) => (index % 2 === 1
    ? <mark key={`${keyPrefix}-${index}`} className="search-hit">{part}</mark>
    : part))
}

function walkHighlight(node: React.ReactNode, matcher: RegExp, keyPrefix: string): React.ReactNode {
  if (typeof node === 'string') {
    return highlightString(node, matcher, keyPrefix)
  }
  if (Array.isArray(node)) {
    return node.map((child, index) => (
      <React.Fragment key={`${keyPrefix}-arr-${index}`}>
        {walkHighlight(child, matcher, `${keyPrefix}-${index}`)}
      </React.Fragment>
    ))
  }
  if (React.isValidElement<{ children?: React.ReactNode }>(node) && node.props.children !== undefined) {
    const nextChildren = walkHighlight(node.props.children, matcher, `${keyPrefix}-el`)
    return React.cloneElement(node, undefined, nextChildren)
  }
  return node
}

/** Highlight all case-insensitive occurrences of query without breaking existing mark elements. */
export function highlightSearchMatches(node: React.ReactNode, query: string): React.ReactNode {
  const trimmed = query.trim()
  if (!trimmed || node == null) return node
  const matcher = new RegExp(`(${escapeRegExp(trimmed)})`, 'gi')
  return walkHighlight(node, matcher, 'sh')
}
