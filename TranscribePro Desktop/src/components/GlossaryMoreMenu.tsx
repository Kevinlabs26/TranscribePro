import React, { useEffect, useRef, useState } from 'react'

const GLOSSARY_TEMPLATE_URL =
  'https://docs.google.com/spreadsheets/d/1h64YWTtx_FdoHeFI7cYtSWF7t_NBIuPcrViiyYVi2fM/edit?gid=0#gid=0'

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

const COMPACT_BTN_STYLE: React.CSSProperties = {
  height: 26,
  padding: '0 8px',
  fontSize: 12,
  lineHeight: '24px',
}

const DIVIDER_STYLE: React.CSSProperties = {
  height: 1,
  background: 'var(--border)',
  margin: '2px 0',
}

function openGlossaryTemplate() {
  if (window.electronAPI?.openExternal) {
    void window.electronAPI.openExternal(GLOSSARY_TEMPLATE_URL)
  } else {
    window.open(GLOSSARY_TEMPLATE_URL, '_blank', 'noopener,noreferrer')
  }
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
            width: 204,
            padding: 8,
            borderRadius: 9,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-elevated)',
            display: 'flex',
            flexDirection: 'column',
            gap: 5,
          }}
        >
          <span style={SECTION_LABEL_STYLE}>{t('glossary.section_import', 'Import')}</span>
          <select
            className="stb-select"
            value={importMode}
            onChange={(e) => onChangeImportMode(e.target.value as 'skip' | 'merge' | 'replace')}
            title={t('glossary.import_mode_hint', 'How to handle existing terms on import')}
            style={{ height: 26, fontSize: 12, width: '100%' }}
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
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className="hp-btn hp-btn--exp"
              style={{ ...COMPACT_BTN_STYLE, flex: 1 }}
              onClick={() => {
                setOpen(false)
                fileInputRef.current?.click()
              }}
            >
              {t('glossary.import', 'Import')}
            </button>
            <button
              type="button"
              className="hp-btn hp-btn--exp"
              style={{ ...COMPACT_BTN_STYLE, flex: 1 }}
              title={t('glossary.open_template_hint', 'Open Google Sheets glossary template')}
              onClick={() => {
                setOpen(false)
                openGlossaryTemplate()
              }}
            >
              {t('glossary.open_template', 'Template ↗')}
            </button>
          </div>
          <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textAlign: 'center', lineHeight: 1.2 }}>
            {t('glossary.import_formats_hint', 'CSV / TSV / JSON / TXT')}
          </span>

          <div style={DIVIDER_STYLE} />
          <span style={SECTION_LABEL_STYLE}>{t('glossary.section_export', 'Export')}</span>
          <div style={{ display: 'flex', gap: 5 }}>
            <button
              type="button"
              className="hp-btn hp-btn--exp"
              style={{ ...COMPACT_BTN_STYLE, flex: 1 }}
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
              style={{ ...COMPACT_BTN_STYLE, flex: 1 }}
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
                style={COMPACT_BTN_STYLE}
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
                style={{ ...COMPACT_BTN_STYLE, color: '#ef4444', borderColor: 'rgba(239,68,68,0.4)' }}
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
