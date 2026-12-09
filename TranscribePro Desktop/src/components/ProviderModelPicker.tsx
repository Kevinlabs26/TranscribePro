import { useState } from 'react'
import { useTranslation } from '../i18n'
import type { ProviderModel, ProviderModelType } from '../types'
import { isLiveSpeechModel } from '../shared/providerPresets'
import { CloseIcon } from './Icons'

interface ProviderModelPickerProps {
  discoveredModels: string[]
  existingModels: ProviderModel[]
  targetType: ProviderModelType
  onSelectModel: (modelName: string) => void
  onClose: () => void
}

export function ProviderModelPicker({
  discoveredModels,
  existingModels,
  targetType,
  onSelectModel,
  onClose,
}: ProviderModelPickerProps) {
  const { t } = useTranslation()
  const [filterText, setFilterText] = useState('')
  const query = filterText.trim().toLowerCase()
  const baseModels = targetType === 'tts'
    ? discoveredModels.filter((modelId) => !isLiveSpeechModel(modelId))
    : discoveredModels
  const visibleModels = query
    ? baseModels.filter((modelId) => modelId.toLowerCase().includes(query))
    : baseModels
  const existingNames = new Set(
    existingModels.filter((model) => model.type === targetType).map((model) => model.name.trim()),
  )

  return (
    <div className="model-picker">
      <div className="model-picker-head">
        {discoveredModels.length > 8 ? (
          <input
            type="text"
            className="model-picker-filter"
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder={t('settings.api.model_picker_filter', 'Filter models…')}
          />
        ) : (
          <span>{t('settings.api.models_fetched', 'Found {count} models', { count: discoveredModels.length })}</span>
        )}
        <button
          type="button"
          className="model-action"
          title={t('common.cancel', 'Cancel')}
          aria-label={t('common.cancel', 'Cancel')}
          onClick={onClose}
        >
          <CloseIcon size={12} />
        </button>
      </div>
      <div className="model-picker-list">
        {visibleModels.map((modelId) => {
          const alreadyAdded = existingNames.has(modelId)
          return (
            <button
              key={modelId}
              type="button"
              className="model-picker-item"
              disabled={alreadyAdded}
              onClick={() => onSelectModel(modelId)}
              title={modelId}
            >
              <code>{modelId}</code>
              <span>{alreadyAdded ? '✓' : '+'}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
