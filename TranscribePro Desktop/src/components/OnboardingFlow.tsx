/**
 * First-run success path:
 * Welcome → Scene → Devices → Languages → Connection check → Ready
 */
import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../api/client'
import { LogoIcon } from './Icons'
import { useTranslation } from '../i18n'
import { languageOptions } from '../shared/constants'
import { SCENE_ORDER, getScene, sceneSettingsPatch, type SceneId } from '../shared/scenes'

interface Props {
  onComplete: () => void
}

type StepId = 'start' | 'setup' | 'go'

interface DeviceOpt {
  label: string
  val: string
}

export const OnboardingFlow: React.FC<Props> = ({ onComplete }) => {
  const navigate = useNavigate()
  const { t } = useTranslation()
  /** Unified app: always offer key / Ollama / offline setup paths */
  const byo = true
  const langOpts = languageOptions(t, { includeAuto: true })
  const targetOpts = languageOptions(t, { includeAuto: false })

  // 3-step first-run: scene → device+lang → engine check / start
  const steps: StepId[] = ['start', 'setup', 'go']
  const [stepIndex, setStepIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [selectedScene, setSelectedScene] = useState<SceneId>('meeting')

  const [recvDevices, setRecvDevices] = useState<DeviceOpt[]>([])
  const [selectedDevice, setSelectedDevice] = useState('system:default')
  const [micCount, setMicCount] = useState(0)
  const [loopCount, setLoopCount] = useState(0)
  const [devicesOk, setDevicesOk] = useState(false)
  const [devicesLoading, setDevicesLoading] = useState(false)

  const [sourceLang, setSourceLang] = useState('fr')
  const [targetLang, setTargetLang] = useState('zh')

  const [keyOk, setKeyOk] = useState<boolean | null>(null)
  const [connMsg, setConnMsg] = useState('')
  /** BYO setup path shown on connection step */
  type SetupPath = 'provider' | 'ollama' | 'offline'
  const [setupPath, setSetupPath] = useState<SetupPath>('provider')
  const [asrAvailable, setAsrAvailable] = useState<boolean | null>(null)
  const [localAsrSelected, setLocalAsrSelected] = useState(false)
  const [ollamaOk, setOllamaOk] = useState<boolean | null>(null)
  const [pathApplying, setPathApplying] = useState(false)

  const step = steps[stepIndex]
  const isLast = stepIndex === steps.length - 1
  const progress = ((stepIndex + 1) / steps.length) * 100

  const loadDevices = useCallback(async () => {
    setDevicesLoading(true)
    setError('')
    try {
      const d = await api.getDevices()
      const recv: DeviceOpt[] = [
        { label: d.mac_audio ? 'BlackHole 16ch' : t('receive.device_default_system', 'System Audio (Default)'), val: 'system:default' },
      ]
      for (const dev of d.system_loopback || []) {
        if (dev.id !== 'system:default') recv.push({ label: `🖥 ${dev.name}`, val: dev.id })
      }
      for (const mic of d.microphones || []) {
        recv.push({ label: `🎤 ${mic.name}`, val: `mic:${mic.id}` })
      }
      setRecvDevices(recv)
      setLoopCount((d.system_loopback || []).length)
      setMicCount((d.microphones || []).length)
      setSelectedDevice(recv[0]?.val || 'system:default')
      setDevicesOk(recv.length > 0)
    } catch {
      setDevicesOk(false)
      setError(t('onboarding.devices_error', 'Could not list audio devices. Is the engine running?'))
    }
    setDevicesLoading(false)
  }, [t])

  const checkConnection = useCallback(async () => {
    setBusy(true)
    setKeyOk(null)
    setError('')
    setConnMsg('')
    try {
      const s = await api.getSettings()
      setLocalAsrSelected(s.asr_engine === 'local')
      try {
        const asr = await api.getLocalAsrStatus()
        setAsrAvailable(!!asr?.loaded)
      } catch {
        setAsrAvailable(null)
      }

      const offline = s.offline_mode || (s.asr_engine === 'local' && s.mt_engine === 'local_ollama')
      setSetupPath(offline ? 'offline' : s.mt_engine === 'local_ollama' ? 'ollama' : 'provider')
      const result = await api.checkSetup()
      setKeyOk(result.ok)
      setAsrAvailable(result.checks.find((c) => c.id === 'asr')?.ok === true)
      setOllamaOk(result.checks.find((c) => c.id === 'ollama')?.ok ?? null)
      setConnMsg(result.ok
        ? t('onboarding.inference_ready', 'Speech recognition and translation checks passed.')
        : result.checks.filter((c) => !c.ok).map((c) => c.message).join(' · '))
    } catch {
      setKeyOk(false)
      setError(t('onboarding.conn_error', 'Could not read settings. Check that the engine is connected.'))
    }
    setBusy(false)
  }, [t])

  const applySetupPath = async (path: SetupPath) => {
    setSetupPath(path)
    setPathApplying(true)
    setError('')
    try {
      if (path === 'provider') {
        await api.updateSettings({ offline_mode: false, mt_engine: 'auto' } as any)
      } else if (path === 'ollama') {
        await api.updateSettings({
          offline_mode: false,
          mt_engine: 'local_ollama',
        } as any)
      } else {
        await api.updateSettings({
          offline_mode: true,
          asr_engine: 'local',
          mt_engine: 'local_ollama',
          tts_engine: 'local',
        } as any)
      }
      await checkConnection()
    } catch {
      setError(t('onboarding.path_apply_failed', 'Could not apply setup path. Is the engine running?'))
    }
    setPathApplying(false)
  }

  useEffect(() => {
    if (step === 'setup') void loadDevices()
    if (step === 'go') void checkConnection()
  }, [step, loadDevices, checkConnection])

  const pickScene = (id: SceneId) => {
    setSelectedScene(id)
    // Soft language defaults for first-run; user can still change on next step.
    if (id === 'speak') {
      setSourceLang((prev) => (prev === 'fr' ? 'zh' : prev))
      setTargetLang((prev) => (prev === 'zh' ? 'fr' : prev))
    }
  }

  const finish = async (startAfter = false) => {
    if (startAfter && (keyOk !== true || pathApplying)) return
    setBusy(true)
    setError('')
    const scene = getScene(selectedScene)
    try {
      await api.updateSettings({
        tutorial_completed: true,
        remember_language: true,
        ...sceneSettingsPatch(selectedScene),
        ...(scene.stream === 'send'
          ? { last_send_source_lang: sourceLang, last_send_target_lang: targetLang }
          : { last_receive_source_lang: sourceLang, last_receive_target_lang: targetLang }),
      } as any)
      if (startAfter && scene.stream === 'send') {
        void navigate('/send')
      }
      window.dispatchEvent(
        new CustomEvent('onboarding-finished', {
          detail: {
            device_id: selectedDevice,
            source_lang: sourceLang,
            target_lang: targetLang,
            scene: selectedScene,
            start_receive: startAfter && scene.stream === 'receive',
            start_send: startAfter && scene.stream === 'send',
          },
        }),
      )
      onComplete()
    } catch (exc: any) {
      // Do NOT silently close the flow on save failure — the user just
      // spent five minutes picking devices, languages, and a scene; if
      // the daemon rejected the save we must let them retry or they
      // will be stuck on a "next session" that uses last week's
      // settings. Keep them on the page and surface the error.
      const detail = String(exc?.message || exc || 'unknown error')
      setError(
        t(
          'onboarding.finish_save_failed',
          'Could not save your setup: {msg}',
          { msg: detail },
        ),
      )
      // Jump back to the connection step so they can see the error and
      // hit "Check again" / "Try saving another way".
      setStepIndex(steps.length - 1)
    }
    setBusy(false)
  }

  const next = async () => {
    setError('')
    if (step === 'setup' && !devicesOk) {
      setError(t('onboarding.devices_required', 'Wait for devices to load, or retry.'))
      return
    }
    if (isLast) {
      await finish(false)
      return
    }
    setStepIndex((i) => Math.min(i + 1, steps.length - 1))
  }

  const back = () => {
    setError('')
    setStepIndex((i) => Math.max(0, i - 1))
  }

  const titleFor = (id: StepId) => {
    switch (id) {
      case 'start':
        return t('onboarding.scene_title', 'What will you use first?')
      case 'setup':
        return t('onboarding.setup_title', 'Device & languages')
      case 'go':
        return t('onboarding.connection_title', 'Check setup & start')
    }
  }

  const descFor = (id: StepId) => {
    switch (id) {
      case 'start':
        return t(
          'onboarding.scene_desc_short',
          'Pick a scene for smart defaults. You can change it anytime on the console.',
        )
      case 'setup':
        return t(
          'onboarding.setup_desc',
          'System audio for meetings you listen to. Source = they speak, Target = you read.',
        )
      case 'go':
        // Keep short — details live on the path cards.
        return t('onboarding.connection_desc_short', 'Pick how translation runs. You can change this later in Settings.')
    }
  }


  return (
    <div className="ob-overlay" role="dialog" aria-modal="true" aria-labelledby="ob-title">
      <div className="ob-card">
        <button type="button" className="ob-skip" onClick={() => finish(false)} disabled={busy}>
          {t('onboarding.skip', 'Skip')}
        </button>

        <div className="ob-brand">
          <LogoIcon size={28} />
          <span>TranscribePro</span>
        </div>

        <div className="ob-progress" aria-hidden>
          <div className="ob-progress-bar" style={{ width: `${progress}%` }} />
        </div>
        <div className="ob-steps-meta">
          {steps.map((id, i) => (
            <span key={id} className={`ob-dot ${i === stepIndex ? 'active' : ''} ${i < stepIndex ? 'done' : ''}`} />
          ))}
          <span className="ob-step-label">
            {stepIndex + 1}/{steps.length}
          </span>
        </div>

        <h2 id="ob-title" className="ob-title">
          {titleFor(step)}
        </h2>
        <p className="ob-desc">{descFor(step)}</p>

        {/* Step bodies — 3 steps only */}
        {step === 'start' && (
          <div className="ob-panel">
            <ul className="ob-bullets ob-bullets--compact">
              <li>{t('onboarding.bullet_listen', 'Listen: translate meeting audio into your language')}</li>
              <li>{t('onboarding.bullet_speak', 'Speak: translate your voice for the other side')}</li>
              <li>{t('onboarding.bullet_subs', 'Live bilingual subtitles on the main panel')}</li>
            </ul>
            <div className="ob-scene-grid" role="listbox" aria-label={t('scene.label', 'Scene')}>
              {SCENE_ORDER.map((id) => {
                const scene = getScene(id)
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={selectedScene === id}
                    className={`ob-scene-card ${selectedScene === id ? 'active' : ''}`}
                    onClick={() => pickScene(id)}
                  >
                    <strong>{t(scene.nameKey, scene.nameFallback)}</strong>
                    <span>{t(scene.hintKey, scene.hintFallback)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {step === 'setup' && (
          <div className="ob-panel">
            <div className="ob-stats">
              <span>
                {t('onboarding.stat_loopback', 'System capture')}: <strong>{loopCount}</strong>
              </span>
              <span>
                {t('onboarding.stat_mics', 'Microphones')}: <strong>{micCount}</strong>
              </span>
            </div>
            <label className="ob-field">
              <span>{t('onboarding.device_label', 'Listen device')}</span>
              <select
                value={selectedDevice}
                onChange={(e) => setSelectedDevice(e.target.value)}
                disabled={devicesLoading || !recvDevices.length}
              >
                {recvDevices.map((d) => (
                  <option key={d.val} value={d.val}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="ob-panel--row" style={{ marginTop: 10 }}>
              <label className="ob-field">
                <span>{t('onboarding.source_lang', 'They speak (source)')}</span>
                <select value={sourceLang} onChange={(e) => setSourceLang(e.target.value)}>
                  {langOpts.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ob-field">
                <span>{t('onboarding.target_lang', 'You read (target)')}</span>
                <select value={targetLang} onChange={(e) => setTargetLang(e.target.value)}>
                  {targetOpts.map((l) => (
                    <option key={l.code} value={l.code}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <button type="button" className="ob-link-btn" onClick={() => void loadDevices()} disabled={devicesLoading}>
              {devicesLoading
                ? t('onboarding.loading', 'Loading…')
                : t('onboarding.retry_devices', 'Refresh device list')}
            </button>
          </div>
        )}

        {step === 'go' && (
          <div className={`ob-panel ob-status ob-status--compact ${keyOk === true ? 'ok' : keyOk === false ? 'warn' : ''}`}>
            {byo && (
              <div className="ob-path-grid" role="listbox" aria-label={t('onboarding.path_label', 'Setup path')}>
                {(
                  [
                    {
                      id: 'provider' as const,
                      title: t('onboarding.path_provider', 'Cloud API key'),
                      // Prefer short line; never fall back to the long *hint* key.
                      hint: t('onboarding.path_provider_hint_short', 'Settings → API'),
                    },
                    {
                      id: 'ollama' as const,
                      title: t('onboarding.path_ollama', 'Ollama (local MT)'),
                      hint: t('onboarding.path_ollama_hint_short', 'Local model, no cloud key'),
                    },
                    {
                      id: 'offline' as const,
                      title: t('onboarding.path_offline', 'Offline stack'),
                      hint: t('onboarding.path_offline_hint_short', 'Local ASR + Ollama + SAPI'),
                    },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="option"
                    aria-selected={setupPath === p.id}
                    className={`ob-path-card ${setupPath === p.id ? 'active' : ''}`}
                    disabled={busy || pathApplying}
                    onClick={() => void applySetupPath(p.id)}
                  >
                    <strong>{p.title}</strong>
                    <span>{p.hint}</span>
                  </button>
                ))}
              </div>
            )}

            {localAsrSelected && !asrAvailable && (
              <button type="button" className="ob-secondary" disabled={busy || pathApplying}
                onClick={async () => {
                  setBusy(true)
                  setError('')
                  try {
                    await api.prepareLocalAsr()
                    await checkConnection()
                  } catch (exc: any) {
                    setKeyOk(false)
                    setError(String(exc?.message || exc))
                  } finally { setBusy(false) }
                }}>
                {busy ? t('settings.asr.preparing', 'Downloading / loading model…')
                  : t('settings.asr.prepare', 'Prepare / retry local model')}
              </button>
            )}
            <p className="ob-status-msg">
              {t('onboarding.probe_notice', 'Checks send a short test request to your configured providers and may use a small amount of quota.')}
            </p>
            <div className="ob-go-meta">
              <span className={`ob-pill ${asrAvailable ? 'is-ok' : ''}`}>
                ASR {asrAvailable === true ? '✓' : asrAvailable === false ? '—' : '…'}
              </span>
              <span className={`ob-pill ${ollamaOk ? 'is-ok' : ''}`}>
                Ollama {ollamaOk === true ? '✓' : ollamaOk === false ? '—' : '…'}
              </span>
              <span className={`ob-pill ${keyOk ? 'is-ok' : keyOk === false ? 'is-warn' : ''}`}>
                {busy || pathApplying
                  ? t('onboarding.checking', 'Checking…')
                  : keyOk
                    ? t('onboarding.ready_short', 'Ready')
                    : t('onboarding.need_setup_short', 'Needs setup')}
              </span>
              <button type="button" className="ob-link-btn" onClick={() => void checkConnection()} disabled={busy}>
                {t('onboarding.recheck', 'Check again')}
              </button>
            </div>

            {!busy && !pathApplying && connMsg && (
              <p className="ob-status-msg ob-status-msg--one-line" title={connMsg}>
                {connMsg}
              </p>
            )}

            {byo && (
              <button
                type="button"
                className="ob-link-btn"
                onClick={() => {
                  void navigate(setupPath === 'provider' ? '/settings?tab=api' : '/settings?tab=mt')
                  void finish(false)
                }}
              >
                {setupPath === 'provider'
                  ? t('onboarding.open_api_settings', 'Open API settings')
                  : t('onboarding.open_mt_settings', 'Open translation settings')}
              </button>
            )}
          </div>
        )}

        {error && <div className="ob-error">{error}</div>}

        <div className="ob-actions">
          {stepIndex > 0 ? (
            <button type="button" className="ob-secondary" onClick={back} disabled={busy}>
              {t('onboarding.back', 'Back')}
            </button>
          ) : (
            <span />
          )}
          <div className="ob-actions-right">
            {step === 'go' ? (
              <>
                <button type="button" className="ob-secondary" onClick={() => void finish(false)} disabled={busy}>
                  {t('onboarding.finish_later', 'Finish without starting')}
                </button>
                <button
                  type="button"
                  className="ob-primary"
                  disabled={busy || pathApplying || keyOk !== true}
                  onClick={() => void finish(true)}
                >
                  {t('onboarding.finish_start', 'Start & show first subtitles')}
                </button>
              </>
            ) : (
              <button type="button" className="ob-primary" onClick={() => void next()} disabled={busy || devicesLoading}>
                {t('onboarding.next', 'Continue')}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
