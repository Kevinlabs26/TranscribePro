import React, { useEffect, useRef, useState } from 'react'

interface GlossaryMoreMenuProps {
  termCount: number
  importMode: 'skip' | 'merge' | 'replace'
  importBidirectional: boolean
  allBidirectional: boolean
  onChangeImportMode: (mode: 'skip' | 'merge' | 'replace') => void
  onChangeImportBidirectional: (enabled: boolean) => void
  onImportFile: (e: React.ChangeEvent<HTMLInputElement>) => void
  onExport: (fmt: 'csv' | 'json') => void
  onSetAllBidirectional: (enabled: boolean) => void
  onClearAll: () => void
  t: (key: string, fallback?: string) => string
}

const SECTION_LABEL_STYLE: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--text-muted)',
  letterSpacing: 0.2,
}

const DIVIDER_STYLE: React.CSSProperties = {
  height: 1,
  background: 'var(--border)',
  margin: '2px 0',
}

export const GlossaryMoreMenu: React.FC<GlossaryMoreMenuProps> = ({
  termCount,
  importMode,
  importBidirectional,
  allBidirectional,
  onChangeImportMode,
  onChangeImportBidirectional,
  onImportFile,
  onExport,
  onSetAllBidirectional,
  onClearAll,
  t,
}) => {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Close popover on outside click or Escape.
  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      {/* Keep file input mounted outside the conditional popover so onChange always fires. */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.txt,.tsv,.json"
        onChange={onImportFile}
        style={{ display: 'none' }}
      />
      <button
        type="button"
        className="hp-btn hp-btn--exp"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((prev) => !prev)}
      >
        {t('glossary.more', 'More')} ▾
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 6px)',
            zIndex: 40,
            minWidth: 240,
            padding: 10,
            borderRadius: 10,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <span style={SECTION_LABEL_STYLE}>{t('glossary.section_import', 'Import')}</span>
          <select
            className="stb-select"
            value={importMode}
            onChange={(e) => onChangeImportMode(e.target.value as 'skip' | 'merge' | 'replace')}
            title={t('glossary.import_mode_hint', 'How to handle existing terms on import')}
            style={{ height: 28, width: '100%' }}
          >
            <option value="merge">{t('glossary.import_mode_merge', 'Import: update existing')}</option>
            <option value="skip">{t('glossary.import_mode_skip', 'Import: skip duplicates')}</option>
            <option value="replace">{t('glossary.import_mode_replace', 'Import: replace all')}</option>
          </select>
          <label
            title={t('glossary.import_bidirectional_hint', 'Enable bidirectional translation when imported entries do not specify a direction')}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}
          >
            <input
              type="checkbox"
              checked={importBidirectional}
              onChange={(e) => onChangeImportBidirectional(e.target.checked)}
            />
            <span>{t('glossary.import_bidirectional', 'Import bidirectional')}</span>
          </label>
          <button
            type="button"
            className="hp-btn hp-btn--exp"
            onClick={() => {
              setOpen(false)
              fileInputRef.current?.click()
            }}
          >
            {t('glossary.import', 'Import')}
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', lineHeight: 1.3 }}>
            {t('glossary.import_formats_hint', 'Supports CSV / TSV / JSON / TXT (Google Sheets compatible)')}
          </span>

          <div style={DIVIDER_STYLE} />
          <span style={SECTION_LABEL_STYLE}>{t('glossary.section_export', 'Export')}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="hp-btn hp-btn--exp"
              style={{ flex: 1 }}
              onClick={() => {
                setOpen(false)
                onExport('csv')
              }}
            >
              {t('glossary.export_csv', 'Export CSV')}
            </button>
            <button
              type="button"
              className="hp-btn hp-btn--exp"
              style={{ flex: 1 }}
              onClick={() => {
                setOpen(false)
                onExport('json')
              }}
            >
              {t('glossary.export_json', 'Export JSON')}
            </button>
          </div>

          {termCount > 0 && (
            <>
              <div style={DIVIDER_STYLE} />
              <span style={SECTION_LABEL_STYLE}>{t('glossary.section_manage', 'Batch actions')}</span>
              <button
                type="button"
                className="hp-btn hp-btn--exp"
                onClick={() => {
                  setOpen(false)
                  onSetAllBidirectional(!allBidirectional)
                }}
              >
                {allBidirectional
                  ? t('glossary.set_all_one_way', 'Set all one-way')
                  : t('glossary.set_all_bidirectional', 'Set all bidirectional')}
              </button>
              <button
                type="button"
                className="hp-btn hp-btn--exp"
                style={{ color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}
                onClick={() => {
                  setOpen(false)
                  onClearAll()
                }}
              >
                {t('glossary.clear_all', 'Clear all')}
              </button>
            </>
          )}
        </div>
      )}
    </div>
  )
}
