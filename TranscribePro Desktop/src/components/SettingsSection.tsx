/**
 * Settings page section card — groups a title + rows/hints.
 */
import React from 'react'

export const SettingsSection: React.FC<{
  title?: string
  description?: string
  children: React.ReactNode
  className?: string
}> = ({ title, description, children, className = '' }) => (
  <section className={`s-section ${className}`.trim()}>
    {(title || description) && (
      <header className="s-section-head">
        {title && <h3 className="s-section-title">{title}</h3>}
        {description && <p className="s-section-desc">{description}</p>}
      </header>
    )}
    <div className="s-section-body">{children}</div>
  </section>
)
