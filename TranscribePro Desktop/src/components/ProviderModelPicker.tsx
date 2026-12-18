import React, { useDeferredValue, useMemo, useState } from 'react'
import { FixedSizeList, type ListChildComponentProps } from 'react-window'
import { useTranslation } from '../i18n'
import type { ProviderModel, ProviderModelType } from '../types'
import { isLiveSpeechModel } from '../shared/providerPresets'
import { CloseIcon } from './Icons'

const VIRTUALIZE_THRESHOLD = 40

interface ProviderModelPickerProps {
  discoveredModels: string[]
  existingModels: ProviderModel[]
  targetType: ProviderModelType
  onSelectModel: (modelName: string) => void
  onClose: () => void
}

interface VirtualModelRowData {
  models: string[]
  existingNames: Set<string>
  onSelectModel: (modelName: string) => void
}

const VirtualModelRow: React.FC<ListChildComponentProps<VirtualModelRowData>> = ({
  index,
  style,
  data,
}) => {
  const modelId = data.models[index]
  const alreadyAdded = data.existingNames.has(modelId)
  return (
    <div style={{ ...style, paddingBottom: 4 }}>
      <button
        type="button"
        className="model-picker-item"
        style={{ width: '100%', justifyContent: 'space-between' }}
        disabled={alreadyAdded}
        onClick={() => data.onSelectModel(modelId)}
        title={modelId}
      >
        <code>{modelId}</code>
        <span>{alreadyAdded ? '✓' : '+'}</span>
      </button>
    </div>
  )
}

export const ProviderModelPicker: React.FC<ProviderModelPickerProps> = React.memo(({
  discoveredModels,
  existingModels,
  targetType,
  onSelectModel,
  onClose,
}) => {
  const { t } = useTranslation()
  const [filterText, setFilterText] = useState('')
  const deferredFilter = useDeferredValue(filterText)
  const query = deferredFilter.trim().toLowerCase()

  const baseModels = useMemo(
    () => (targetType === 'tts'
      ? discoveredModels.filter((modelId) => !isLiveSpeechModel(modelId))
      : discoveredModels),
    [discoveredModels, targetType],
  )

  const visibleModels = useMemo(
    () => (query ? baseModels.filter((modelId) => modelId.toLowerCase().includes(query)) : baseModels),
    [baseModels, query],
  )

  const existingNames = useMemo(
    () => new Set(
      existingModels.filter((model) => model.type === targetType).map((model) => model.name.trim()),
    ),
    [existingModels, targetType],
  )

  const itemData = useMemo<VirtualModelRowData>(
    () => ({ models: visibleModels, existingNames, onSelectModel }),
    [visibleModels, existingNames, onSelectModel],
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
      {visibleModels.length > VIRTUALIZE_THRESHOLD ? (
        <FixedSizeList
          height={180}
          width="100%"
          itemCount={visibleModels.length}
          itemSize={32}
          overscanCount={6}
          itemData={itemData}
        >
          {VirtualModelRow}
        </FixedSizeList>
      ) : (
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
      )}
    </div>
  )
})
