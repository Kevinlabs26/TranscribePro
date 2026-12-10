import React, { useState } from 'react'
import { PROVIDER_PRESETS, type ProviderPreset } from '../shared/providerPresets'
import type { ProviderProfile } from '../types'
import { ProviderBrandIcon, isPresetAlreadyConfigured } from './ProviderBrandIcon'

interface ProviderSidebarProps {
  profiles: ProviderProfile[]
  selectedProviderId: string
  providerTests: Record<string, 'verified' | 'failed'>
  onSelectProvider: (id: string) => void
  onAddProvider: (preset?: ProviderPreset) => void
  t: (key: string, fallback?: string, vars?: Record<string, string | number>) => string
}

/** Two-tab sidebar switching between added provider profiles and quick-add presets. */
export const ProviderSidebar: React.FC<ProviderSidebarProps> = ({
  profiles,
  selectedProviderId,
  providerTests,
  onSelectProvider,
  onAddProvider,
  t,
}) => {
  const [sidebarTab, setSidebarTab] = useState<'added' | 'presets'>(() => (profiles.length > 0 ? 'added' : 'presets'))

  const handleAddAndFocus = (preset?: ProviderPreset) => {
    onAddProvider(preset)
    setSidebarTab('added')
  }

  return (
    <aside className="provider-list" aria-label={t('settings.api.profiles_title', 'Providers')}>
      <div className="provider-sidebar-tabs" role="tablist" aria-label={t('settings.api.profiles_title', 'Providers')}>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'added'}
          className={`provider-sidebar-tab${sidebarTab === 'added' ? ' is-active' : ''}`}
          onClick={() => setSidebarTab('added')}
        >
          {t('settings.api.tab_added', 'Added ({n})', { n: profiles.length })}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sidebarTab === 'presets'}
          className={`provider-sidebar-tab${sidebarTab === 'presets' ? ' is-active' : ''}`}
          onClick={() => setSidebarTab('presets')}
        >
          {t('settings.api.tab_quick_add', 'Quick add')}
        </button>
      </div>

      {sidebarTab === 'added' ? (
        <>
          <div className="provider-list-scroll">
            {profiles.map((profile) => (
              <button
                type="button"
                key={profile.id}
                className={`provider-list-item ${profile.id === selectedProviderId ? 'active' : ''}`}
                onClick={() => onSelectProvider(profile.id)}
              >
                <span className="provider-list-name">
                  <ProviderBrandIcon name={profile.name} baseUrl={profile.base_url} size={22} />
                  <span className="provider-list-label">{profile.name}</span>
                </span>
                <span className={`provider-state provider-state--${providerTests[profile.id] || 'configured'}`}>
                  {providerTests[profile.id] === 'verified'
                    ? t('settings.api.state_verified', 'Test passed')
                    : providerTests[profile.id] === 'failed'
                      ? t('settings.api.state_failed', 'Test failed')
                      : profile.has_api_key || profile.api_key
                        ? t('settings.api.state_key_saved', 'Key configured')
                        : t('settings.api.state_untested', 'Not tested')}
                </span>
              </button>
            ))}
            {profiles.length === 0 && (
              <div className="provider-list-empty">
                {t('settings.api.no_providers_yet', 'No providers added yet. Pick a preset in Quick add or create a custom one.')}
              </div>
            )}
          </div>
          <button type="button" className="provider-add" onClick={() => handleAddAndFocus()}>
            {t('settings.api.add_provider', '+ Add provider')}
          </button>
        </>
      ) : (
        <div className="provider-presets">
          <div className="provider-list-scroll">
            {PROVIDER_PRESETS.map((preset) => {
              const configured = isPresetAlreadyConfigured(preset.base_url, profiles)
              return (
                <button
                  type="button"
                  key={preset.id}
                  className="provider-add provider-add--preset"
                  title={preset.local ? `${preset.base_url} (no API key needed)` : `Get an API key: ${preset.key_url}`}
                  onClick={() => handleAddAndFocus(preset)}
                >
                  <span className="provider-list-name">
                    <ProviderBrandIcon presetId={preset.id} name={preset.name} baseUrl={preset.base_url} size={22} />
                    <span className="provider-list-label">{preset.name}</span>
                  </span>
                  {configured ? (
                    <span className="provider-preset-tag">{t('settings.api.preset_added_badge', 'Added')}</span>
                  ) : preset.local ? (
                    <span className="provider-preset-tag provider-preset-tag--local">{t('settings.api.preset_local_badge', 'Local')}</span>
                  ) : null}
                </button>
              )
            })}
          </div>
          <button type="button" className="provider-add" onClick={() => handleAddAndFocus()}>
            {t('settings.api.add_provider', '+ Add provider')}
          </button>
        </div>
      )}
    </aside>
  )
}
