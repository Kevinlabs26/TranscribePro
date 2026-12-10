"""Tests for the digital loopback echo canceller protecting full-duplex RECEIVE VoIP."""

import time

import numpy as np

from core.loopback_aec import ReceivePlaybackCanceller


def _synthesize_speech_band_signal(seed: int, sample_rate: int, seconds: float) -> np.ndarray:
    """Create a realistic broadband voice-like signal using filtered noise and harmonics."""
    rng = np.random.default_rng(seed)
    count = int(sample_rate * seconds)
    t = np.arange(count, dtype=np.float64) / float(sample_rate)
    carrier = (
        0.16 * np.sin(2.0 * np.pi * 195.0 * t + 0.4 * np.sin(2.0 * np.pi * 3.1 * t))
        + 0.11 * np.sin(2.0 * np.pi * 390.0 * t)
        + 0.06 * np.sin(2.0 * np.pi * 620.0 * t)
    )
    shaped_noise = np.convolve(rng.normal(0.0, 0.09, count), np.hanning(7) / np.sum(np.hanning(7)), mode="same")
    return (carrier + shaped_noise).astype(np.float32)


def test_canceller_suppresses_delayed_resampled_filtered_tts_echo_over_25_db():
    canceller = ReceivePlaybackCanceller(sample_rate=16000)
    tts_24k = _synthesize_speech_band_signal(101, 24000, 1.5)

    # Resample 24 kHz TTS cleanly as WASAPI mixer does, apply a 5-tap fractional-delay + EQ mixer path, and lag by 67 ms.
    tts_16k = np.interp(
        np.linspace(0.0, len(tts_24k) - 1, round(len(tts_24k) * 16000 / 24000)),
        np.arange(len(tts_24k), dtype=np.float64),
        tts_24k.astype(np.float64),
    ).astype(np.float32)
    mixer_kernel = np.array([0.08, 0.48, 0.24, -0.05, 0.02], dtype=np.float32)
    colored_tts = np.convolve(tts_16k, mixer_kernel, mode="same").astype(np.float32)
    delay_samples = 1072  # 67 ms round-trip OS mixer + loopback buffer lag

    # Stream outgoing 24 kHz TTS in 50 ms blocks, matching AudioPlayback._play_pcm.
    block_24k = 1200
    for idx in range(0, 18000, block_24k):
        canceller.push_playback(tts_24k[idx : idx + block_24k], 24000)

    input_energy = 0.0
    residual_energy = 0.0
    for offset in range(3200, 9600, 480):
        echo_frame = colored_tts[offset - delay_samples : offset - delay_samples + 480]
        cleaned = canceller.cancel_frame(echo_frame)
        input_energy += float(np.dot(echo_frame, echo_frame))
        residual_energy += float(np.dot(cleaned, cleaned))

    suppression_db = 10.0 * np.log10(input_energy / max(residual_energy, 1e-12))
    assert suppression_db > 25.0


def test_canceller_preserves_remote_voip_speech_during_simultaneous_double_talk():
    canceller = ReceivePlaybackCanceller(sample_rate=16000)
    tts_24k = _synthesize_speech_band_signal(202, 24000, 1.6)
    remote_fr_16k = _synthesize_speech_band_signal(777, 16000, 1.6) * 0.7

    tts_16k = np.interp(
        np.linspace(0.0, len(tts_24k) - 1, round(len(tts_24k) * 16000 / 24000)),
        np.arange(len(tts_24k), dtype=np.float64),
        tts_24k.astype(np.float64),
    ).astype(np.float32)
    echo_16k = tts_16k * 0.65
    delay_samples = 800  # 50 ms lag

    block_24k = 1200
    for idx in range(0, 21000, block_24k):
        canceller.push_playback(tts_24k[idx : idx + block_24k], 24000)

    # First frame is pure TTS warmup (natural onset before French overlaps), then double-talk frames follow.
    warmup = echo_16k[3200 - delay_samples : 3680 - delay_samples]
    _ = canceller.cancel_frame(warmup)

    preserved_chunks = []
    expected_chunks = []
    for offset in range(3680, 11360, 480):
        echo_part = echo_16k[offset - delay_samples : offset - delay_samples + 480]
        remote_part = remote_fr_16k[offset : offset + 480]
        cleaned = canceller.cancel_frame(remote_part + echo_part)
        preserved_chunks.append(cleaned)
        expected_chunks.append(remote_part)

    out_wave = np.concatenate(preserved_chunks)
    ref_wave = np.concatenate(expected_chunks)
    corr = float(np.dot(out_wave, ref_wave)) / float(np.linalg.norm(out_wave) * np.linalg.norm(ref_wave))
    assert corr > 0.90
def test_canceller_idle_bypass_and_realtime_speed():
    canceller = ReceivePlaybackCanceller(sample_rate=16000)
    raw = _synthesize_speech_band_signal(303, 16000, 0.03)
    assert canceller.cancel_frame(raw) is raw

    tts_16k = _synthesize_speech_band_signal(404, 16000, 0.8)
    canceller.push_playback(tts_16k, 16000)
    mixed = tts_16k[1000:1480] * 0.5 + raw
    t0 = time.perf_counter()
    for _ in range(10):
        canceller.cancel_frame(mixed)
    avg_ms = (time.perf_counter() - t0) * 100.0
    assert avg_ms < 10.0


def test_canceller_tracks_clock_drift_during_continuous_double_talk():
    canceller = ReceivePlaybackCanceller(sample_rate=16000)
    tts_24k = _synthesize_speech_band_signal(505, 24000, 1.8)
    remote_fr_16k = _synthesize_speech_band_signal(909, 16000, 1.8) * 0.7

    tts_16k = np.interp(
        np.linspace(0.0, len(tts_24k) - 1, round(len(tts_24k) * 16000 / 24000)),
        np.arange(len(tts_24k), dtype=np.float64),
        tts_24k.astype(np.float64),
    ).astype(np.float32)
    echo_16k = tts_16k * 0.65
    base_delay = 800

    for idx in range(0, 25200, 1200):
        canceller.push_playback(tts_24k[idx : idx + 1200], 24000)

    _ = canceller.cancel_frame(echo_16k[3200 - base_delay : 3680 - base_delay])

    preserved = []
    expected = []
    drift = 0
    for frame_idx, offset in enumerate(range(3680, 14240, 480)):
        if frame_idx > 0 and frame_idx % 3 == 0:
            drift += 1
        echo_part = echo_16k[offset - base_delay + drift : offset - base_delay + drift + 480]
        remote_part = remote_fr_16k[offset : offset + 480]
        preserved.append(canceller.cancel_frame(remote_part + echo_part))
        expected.append(remote_part)

    out_wave = np.concatenate(preserved)
    ref_wave = np.concatenate(expected)
    corr = float(np.dot(out_wave, ref_wave)) / float(np.linalg.norm(out_wave) * np.linalg.norm(ref_wave))
    assert corr > 0.90
