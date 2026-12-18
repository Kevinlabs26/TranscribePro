/**
 * Robust session-recording playback for Chromium.
 *
 * Captures are often 16 kHz mono PCM WAV — HTMLAudioElement frequently fails with
 * "no supported source was found". Try browser re-encode → original WAV → WebAudio PCM.
 */

import { api } from '../api/client'

interface WavPcm16Header {
  view: DataView
  sampleRate: number
  channels: number
  dataOffset: number
  totalSamples: number
}

function parseWavPcm16Header(data: ArrayBuffer): WavPcm16Header | null {
  if (data.byteLength < 44) return null
  const view = new DataView(data)
  if (view.getUint32(0, false) !== 0x52494646 /* RIFF */) return null
  if (view.getUint32(8, false) !== 0x57415645 /* WAVE */) return null

  let offset = 12
  let channels = 1
  let bits = 16
  let sampleRate = 16000
  let dataOffset = -1
  let dataSize = 0
  while (offset + 8 <= view.byteLength) {
    const id =
      String.fromCharCode(view.getUint8(offset))
      + String.fromCharCode(view.getUint8(offset + 1))
      + String.fromCharCode(view.getUint8(offset + 2))
      + String.fromCharCode(view.getUint8(offset + 3))
    const size = view.getUint32(offset + 4, true)
    if (id === 'fmt ') {
      channels = view.getUint16(offset + 10, true) || 1
      sampleRate = view.getUint32(offset + 12, true) || 16000
      bits = view.getUint16(offset + 22, true) || 16
    } else if (id === 'data') {
      dataOffset = offset + 8
      dataSize = size
      break
    }
    offset += 8 + size + (size % 2)
  }
  if (dataOffset < 0 || bits !== 16) return null

  const sampleBytes = 2 * channels
  const totalSamples = Math.floor(
    Math.max(0, Math.min(dataSize, view.byteLength - dataOffset)) / sampleBytes,
  )
  if (totalSamples < 8) return null
  return { view, sampleRate, channels, dataOffset, totalSamples }
}

/** Parse PCM16 WAV → samples + rate (our capture format). */
export function parseWavPcm16(
  data: ArrayBuffer,
): { samples: Float32Array; sampleRate: number; channels: number } | null {
  const header = parseWavPcm16Header(data)
  if (!header) return null
  const { view, sampleRate, channels, dataOffset, totalSamples } = header
  const sampleBytes = 2 * channels
  const samples = new Float32Array(totalSamples)
  for (let s = 0; s < totalSamples; s++) {
    samples[s] = view.getInt16(dataOffset + s * sampleBytes, true) / 32768
  }
  return { samples, sampleRate, channels }
}

export function wavToAudioBuffer(ctx: AudioContext, data: ArrayBuffer): AudioBuffer | null {
  const parsed = parseWavPcm16(data)
  if (!parsed) return null
  const buffer = ctx.createBuffer(1, parsed.samples.length, parsed.sampleRate)
  buffer.getChannelData(0).set(parsed.samples)
  return buffer
}

/** Peak bars 0..1 for waveform UI from PCM16 WAV without allocating sample arrays. */
export function extractPeaksFromWavPcm(data: ArrayBuffer, barCount = 96): number[] {
  const header = parseWavPcm16Header(data)
  if (!header) return []
  const { view, channels, dataOffset, totalSamples } = header
  const sampleBytes = 2 * channels
  const block = Math.max(1, Math.floor(totalSamples / barCount))
  const peaks: number[] = []
  for (let i = 0; i < barCount; i++) {
    const start = i * block
    const end = Math.min(totalSamples, start + block)
    let peak = 0
    for (let s = start; s < end; s++) {
      const v = Math.abs(view.getInt16(dataOffset + s * sampleBytes, true)) / 32768
      if (v > peak) peak = v
    }
    peaks.push(peak)
  }
  const max = Math.max(...peaks, 0.02)
  return peaks.map((p) => Math.max(0.05, Math.pow(p / max, 0.85)))
}

export type RecordingPlayerCallbacks = {
  onTimeMs?: (ms: number) => void
  onPlayingChange?: (playing: boolean) => void
  onEnded?: () => void
  onDurationMs?: (ms: number) => void
}

export type LoadOptions = {
  /** Default true. Set false to prepare sources without starting. */
  autoplay?: boolean
  /** Default false. Set true only when caller also needs raw WAV buffer (e.g. peaks). */
  includeRaw?: boolean
}

export type LoadResult = {
  durationSec: number
  rawBuf: ArrayBuffer | null
  usedWebAudio: boolean
  aborted?: boolean
}

/**
 * Stateful player for one recording file at a time.
 * Call load(filename) then play()/pause()/seekMs().
 */
export class RecordingPlayer {
  private audioEl: HTMLAudioElement | null = null
  private objectUrl: string | null = null
  private filename: string | null = null
  private waCtx: AudioContext | null = null
  private waBuffer: AudioBuffer | null = null
  private waSource: AudioBufferSourceNode | null = null
  private waStartedAt = 0
  private waOffset = 0
  private waPlaying = false
  private waRaf = 0
  private useWebAudio = false
  private lastRawBuf: ArrayBuffer | null = null
  private durationSec = 0
  private loadSeq = 0
  private cbs: RecordingPlayerCallbacks = {}

  setCallbacks(cbs: RecordingPlayerCallbacks) {
    this.cbs = { ...this.cbs, ...cbs }
  }

  get currentFilename() {
    return this.filename
  }

  getLastRawBuffer() {
    return this.lastRawBuf
  }

  isUsingWebAudio() {
    return this.useWebAudio
  }

  getDurationSec() {
    if (this.useWebAudio && this.waBuffer) return this.waBuffer.duration
    if (this.audioEl && Number.isFinite(this.audioEl.duration) && this.audioEl.duration > 0) {
      return this.audioEl.duration
    }
    return this.durationSec
  }

  isPlaying(): boolean {
    if (this.useWebAudio) return this.waPlaying
    return Boolean(this.audioEl && !this.audioEl.paused)
  }

  getTimeMs(): number {
    if (this.useWebAudio && this.waCtx && this.waBuffer) {
      if (!this.waPlaying) return Math.round(this.waOffset * 1000)
      const t = this.waOffset + (this.waCtx.currentTime - this.waStartedAt)
      return Math.round(Math.max(0, Math.min(this.waBuffer.duration, t)) * 1000)
    }
    return Math.round(((this.audioEl?.currentTime) || 0) * 1000)
  }

  getTimeSec() {
    return this.getTimeMs() / 1000
  }

  private revokeUrl() {
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl)
      this.objectUrl = null
    }
  }

  private detachAudioElement(el: HTMLAudioElement | null) {
    if (!el) return
    try {
      el.ontimeupdate = null
      el.onloadedmetadata = null
      el.onended = null
      el.onpause = null
      el.onplay = null
      el.pause()
      el.removeAttribute('src')
      el.load()
    } catch { /* ignore */ }
  }

  private stopWebAudio(resetOffset = false) {
    if (this.waSource) {
      try { this.waSource.onended = null } catch { /* ignore */ }
      try { this.waSource.stop() } catch { /* ignore */ }
      try { this.waSource.disconnect() } catch { /* ignore */ }
      this.waSource = null
    }
    if (this.waRaf) {
      cancelAnimationFrame(this.waRaf)
      this.waRaf = 0
    }
    this.waPlaying = false
    if (resetOffset) this.waOffset = 0
  }

  private tickWebAudio = () => {
    if (!this.waPlaying || !this.waCtx || !this.waBuffer) return
    const t = this.waOffset + (this.waCtx.currentTime - this.waStartedAt)
    if (t >= this.waBuffer.duration - 0.02) {
      this.stopWebAudio(true)
      this.cbs.onPlayingChange?.(false)
      this.cbs.onTimeMs?.(0)
      this.cbs.onEnded?.()
      return
    }
    this.cbs.onTimeMs?.(Math.round(Math.max(0, Math.min(this.waBuffer.duration, t)) * 1000))
    this.waRaf = requestAnimationFrame(this.tickWebAudio)
  }

  private startWebAudioAt(offsetSec: number, play = true) {
    if (!this.waCtx || !this.waBuffer) throw new Error('WebAudio buffer not ready')
    this.stopWebAudio(false)
    const offset = Math.max(0, Math.min(this.waBuffer.duration - 0.01, offsetSec))
    this.waOffset = offset
    this.useWebAudio = true
    this.durationSec = this.waBuffer.duration
    this.cbs.onDurationMs?.(Math.round(this.waBuffer.duration * 1000))
    if (!play) {
      this.cbs.onTimeMs?.(Math.round(offset * 1000))
      this.cbs.onPlayingChange?.(false)
      return
    }
    const src = this.waCtx.createBufferSource()
    src.buffer = this.waBuffer
    src.connect(this.waCtx.destination)
    this.waStartedAt = this.waCtx.currentTime
    this.waPlaying = true
    src.onended = () => {
      if (!this.waPlaying) return
      this.waPlaying = false
      this.waOffset = 0
      this.cbs.onPlayingChange?.(false)
      this.cbs.onTimeMs?.(0)
      this.cbs.onEnded?.()
      if (this.waRaf) {
        cancelAnimationFrame(this.waRaf)
        this.waRaf = 0
      }
    }
    this.waSource = src
    src.start(0, offset)
    this.cbs.onPlayingChange?.(true)
    this.waRaf = requestAnimationFrame(this.tickWebAudio)
  }

  private wireHtmlAudio(el: HTMLAudioElement) {
    el.ontimeupdate = () => this.cbs.onTimeMs?.(Math.round((el.currentTime || 0) * 1000))
    el.onloadedmetadata = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        this.durationSec = el.duration
        this.cbs.onDurationMs?.(Math.round(el.duration * 1000))
      }
    }
    el.onended = () => {
      this.cbs.onPlayingChange?.(false)
      this.cbs.onTimeMs?.(0)
      this.cbs.onEnded?.()
    }
    el.onpause = () => this.cbs.onPlayingChange?.(false)
    el.onplay = () => this.cbs.onPlayingChange?.(true)
  }

  private async tryHtmlAudio(blob: Blob, autoplay: boolean, seq: number): Promise<boolean> {
    const url = URL.createObjectURL(blob)
    const el = new Audio()
    this.objectUrl = url
    el.preload = 'auto'
    this.wireHtmlAudio(el)
    el.src = url
    this.audioEl = el
    this.useWebAudio = false
    try {
      if (autoplay) {
        await el.play()
      } else {
        await new Promise<void>((resolve) => {
          if (el.readyState >= 1) resolve()
          else el.addEventListener('loadedmetadata', () => resolve(), { once: true })
          window.setTimeout(() => resolve(), 800)
        })
      }
      if (seq !== this.loadSeq) {
        this.detachAudioElement(el)
        if (this.audioEl === el) this.audioEl = null
        if (this.objectUrl === url) this.revokeUrl()
        else URL.revokeObjectURL(url)
        return false
      }
      return true
    } catch {
      this.detachAudioElement(el)
      if (this.audioEl === el) this.audioEl = null
      if (this.objectUrl === url) this.revokeUrl()
      else URL.revokeObjectURL(url)
      return false
    }
  }

  private async fetchRawBuffer(filename: string): Promise<ArrayBuffer | null> {
    try {
      const raw = await api.fetchRecordingBlob(filename, { browser: false })
      if (raw && raw.size >= 44) return await raw.arrayBuffer()
    } catch { /* optional */ }
    return null
  }

  async load(filename: string, opts: LoadOptions = {}): Promise<LoadResult> {
    const autoplay = opts.autoplay !== false
    const includeRaw = opts.includeRaw === true
    this.stop(true)
    const seq = ++this.loadSeq
    this.filename = filename
    this.lastRawBuf = null
    this.durationSec = 0

    const abortedResult = (): LoadResult => ({
      durationSec: 0,
      rawBuf: null,
      usedWebAudio: false,
      aborted: true,
    })

    let rawBuf: ArrayBuffer | null = null
    let browserBlob: Blob | null = null
    if (includeRaw) {
      const [rawRes, browserRes] = await Promise.all([
        this.fetchRawBuffer(filename),
        api.fetchRecordingBlob(filename, { browser: true }).catch(() => null),
      ])
      if (seq !== this.loadSeq) return abortedResult()
      rawBuf = rawRes
      browserBlob = browserRes
    } else {
      browserBlob = await api.fetchRecordingBlob(filename, { browser: true }).catch(() => null)
      if (seq !== this.loadSeq) return abortedResult()
      if (!browserBlob || browserBlob.size < 44) {
        rawBuf = await this.fetchRawBuffer(filename)
        if (seq !== this.loadSeq) return abortedResult()
      }
    }

    this.lastRawBuf = rawBuf

    if ((!browserBlob || browserBlob.size < 44) && (!rawBuf || rawBuf.byteLength < 44)) {
      throw new Error('Recording file is empty or unreadable')
    }

    // 1) HTMLAudio + browser re-encode
    if (browserBlob && browserBlob.size >= 44) {
      const playBlob = browserBlob.type?.startsWith('audio/')
        ? browserBlob
        : new Blob([browserBlob], { type: 'audio/wav' })
      const ok = await this.tryHtmlAudio(playBlob, autoplay, seq)
      if (seq !== this.loadSeq) return abortedResult()
      if (ok) {
        return { durationSec: this.getDurationSec(), rawBuf, usedWebAudio: false }
      }
    }

    // Lazily fetch original WAV only if browser-encoded blob failed HTMLAudio playback
    if (!rawBuf) {
      rawBuf = await this.fetchRawBuffer(filename)
      if (seq !== this.loadSeq) return abortedResult()
      this.lastRawBuf = rawBuf
    }

    // 2) HTMLAudio + original WAV
    if (rawBuf) {
      const ok = await this.tryHtmlAudio(new Blob([rawBuf], { type: 'audio/wav' }), autoplay, seq)
      if (seq !== this.loadSeq) return abortedResult()
      if (ok) {
        return { durationSec: this.getDurationSec(), rawBuf, usedWebAudio: false }
      }
    }

    // 3) WebAudio PCM fallback
    const data = rawBuf || (browserBlob ? await browserBlob.arrayBuffer() : null)
    if (seq !== this.loadSeq) return abortedResult()
    if (!data) throw new Error('Failed to load because no supported source was found.')
    if (!rawBuf) this.lastRawBuf = data
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext
    if (!AudioCtx) throw new Error('Failed to load because no supported source was found.')
    if (!this.waCtx) this.waCtx = new AudioCtx()
    if (this.waCtx.state === 'suspended') await this.waCtx.resume()
    if (seq !== this.loadSeq) return abortedResult()
    let buffer = wavToAudioBuffer(this.waCtx, data)
    if (!buffer) {
      try {
        buffer = await this.waCtx.decodeAudioData(data.slice(0))
      } catch {
        buffer = null
      }
    }
    if (seq !== this.loadSeq) return abortedResult()
    if (!buffer) throw new Error('Failed to load because no supported source was found.')
    this.waBuffer = buffer
    this.startWebAudioAt(0, autoplay)
    return {
      durationSec: buffer.duration,
      rawBuf: this.lastRawBuf,
      usedWebAudio: true,
    }
  }

  async play(): Promise<void> {
    if (!this.filename) throw new Error('No recording loaded')
    if (this.useWebAudio) {
      if (!this.waPlaying) this.startWebAudioAt(this.waOffset || 0, true)
      return
    }
    if (this.audioEl) {
      await this.audioEl.play()
      return
    }
    await this.load(this.filename, { autoplay: true })
  }

  pause() {
    if (this.useWebAudio) {
      if (this.waPlaying && this.waCtx) {
        this.waOffset = this.waOffset + (this.waCtx.currentTime - this.waStartedAt)
        this.stopWebAudio(false)
        this.cbs.onPlayingChange?.(false)
      }
      return
    }
    this.audioEl?.pause()
  }

  async seekMs(ms: number, opts: { play?: boolean } = {}): Promise<void> {
    const sec = Math.max(0, ms / 1000)
    const shouldPlay = opts.play !== false
    if (this.useWebAudio) {
      if (!this.waBuffer) throw new Error('Not loaded')
      if (this.waCtx?.state === 'suspended') await this.waCtx.resume()
      this.startWebAudioAt(sec, shouldPlay || this.waPlaying)
      return
    }
    if (!this.audioEl) {
      if (this.filename) await this.load(this.filename, { autoplay: false })
      else throw new Error('Not loaded')
    }
    const el = this.audioEl!
    const apply = () => {
      try {
        el.currentTime = Math.min(
          Math.max(0, sec),
          Number.isFinite(el.duration) ? el.duration : sec,
        )
      } catch { /* ignore */ }
    }
    if (el.readyState >= 1) apply()
    else el.addEventListener('loadedmetadata', apply, { once: true })
    if (shouldPlay) await el.play()
  }

  stop(reset = true) {
    this.loadSeq += 1
    this.stopWebAudio(reset)
    this.detachAudioElement(this.audioEl)
    this.audioEl = null
    this.revokeUrl()
    this.useWebAudio = false
    if (reset) {
      this.waBuffer = null
      this.filename = null
      this.lastRawBuf = null
      this.durationSec = 0
    }
    this.cbs.onPlayingChange?.(false)
  }

  dispose() {
    this.stop(true)
    if (this.waCtx) {
      try { void this.waCtx.close() } catch { /* ignore */ }
      this.waCtx = null
    }
  }
}
