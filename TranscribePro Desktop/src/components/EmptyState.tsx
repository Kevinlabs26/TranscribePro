/**
 * Unified empty / no-results surface used across pages.
 */
import React from 'react'

export interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  hint?: string
  action?: React.ReactNode
  className?: string
  compact?: boolean
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  hint,
  action,
  className = '',
  compact = false,
}) => (
  <div className={`ui-empty ${compact ? 'ui-empty--compact' : ''} ${className}`.trim()} role="status">
    {icon && <div className="ui-empty-icon" aria-hidden>{icon}</div>}
    <div className="ui-empty-title">{title}</div>
    {hint && <div className="ui-empty-hint">{hint}</div>}
    {action && <div className="ui-empty-action">{action}</div>}
  </div>
)
