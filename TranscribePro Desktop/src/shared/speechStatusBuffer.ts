import type { SpeechOutputData, SubtitleEntry } from '../types'

export type SpeechStatus = SpeechOutputData['status']

const MAX_PENDING_SPEECH_STATUSES = 64

function isInFlightSpeechStatus(status: SpeechStatus | undefined): boolean {
  return status === 'queued' || status === 'synthesizing' || status === 'playing'
}

/** Remember a status for a sentence whose `translation` frame has not landed yet. */
function bufferPendingSpeechStatus(
  pendingStatusMap: Map<number, SpeechStatus>,
  sentenceId: number,
  status: SpeechStatus,
): void {
  if (pendingStatusMap.has(sentenceId)) {
    pendingStatusMap.delete(sentenceId)
  }
  pendingStatusMap.set(sentenceId, status)
  while (pendingStatusMap.size > MAX_PENDING_SPEECH_STATUSES) {
    const oldestSentenceId = pendingStatusMap.keys().next().value
    if (oldestSentenceId == null) break
    pendingStatusMap.delete(oldestSentenceId)
  }
}

/** Apply a `speech_output` event to `send` subtitles, buffering out-of-order updates. */
export function applySpeechOutputStatus(
  subtitleMap: Map<number, SubtitleEntry>,
  pendingStatusMap: Map<number, SpeechStatus>,
  payload: SpeechOutputData,
): boolean {
  const { status, sentence_id: sentenceId } = payload
  if (sentenceId != null) {
    const existingEntry = subtitleMap.get(sentenceId)
    if (!existingEntry) {
      bufferPendingSpeechStatus(pendingStatusMap, sentenceId, status)
      return false
    }
    pendingStatusMap.delete(sentenceId)
    if (existingEntry.speechStatus === status) return false
    subtitleMap.set(sentenceId, { ...existingEntry, speechStatus: status })
    return true
  }

  if (status !== 'cancelled') return false

  let changed = false
  for (const [id, entry] of subtitleMap) {
    if (isInFlightSpeechStatus(entry.speechStatus)) {
      subtitleMap.set(id, { ...entry, speechStatus: status })
      changed = true
    }
  }
  for (const [id, pendingStatus] of pendingStatusMap) {
    if (isInFlightSpeechStatus(pendingStatus)) {
      pendingStatusMap.set(id, status)
    }
  }
  return changed
}

/** Consume any buffered status for a newly arrived `send` subtitle sentence. */
export function consumeBufferedSpeechStatus(
  pendingStatusMap: Map<number, SpeechStatus>,
  sentenceId: number,
  existingStatus?: SpeechStatus,
): SpeechStatus | undefined {
  if (!pendingStatusMap.has(sentenceId)) return existingStatus
  const bufferedStatus = pendingStatusMap.get(sentenceId)
  pendingStatusMap.delete(sentenceId)
  return bufferedStatus ?? existingStatus
}
