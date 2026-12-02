'''Real-time partial ASR captions via sherpa-onnx streaming zipformer.

Design notes:
- Purely additive tap: the capture callback feeds this recognizer IN ADDITION
  to VAD; it never replaces the high-quality segment path (faster-whisper /
  cloud). Partials are best-effort preview text only.
- All sherpa-onnx interactions are guarded; any failure degrades to
  available=False so the audio pipeline is never affected.
- PartialThrottle keeps WS traffic bounded (dedupe + min interval).
'''
import threading
import time

import numpy as np

from loguru import logger

STREAMING_ZIPFORMER_URL = (
    'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/'
    'sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20.tar.bz2'
)
_BUNDLE_DIR = 'sherpa-onnx-streaming-zipformer-bilingual-zh-en-2023-02-20'


class PartialThrottle:
    '''Emit-at-most policy for partial results: dedupe + min interval.'''

    def __init__(self, min_interval=0.15):
        self.min_interval = float(min_interval)
        self._last_text = ''
        # Negative infinity: nothing emitted yet, so the very first partial
        # must never be pace-blocked.
        self._last_ts = float('-inf')
        self._lock = threading.Lock()

    def allow(self, text, now=None):
        if not text:
            return False
        now = time.monotonic() if now is None else now
        with self._lock:
            if text == self._last_text:
                return False
            if now - self._last_ts < self.min_interval:
                return False
            self._last_text = text
            self._last_ts = now
            return True

    def reset(self):
        with self._lock:
            self._last_text = ''
            self._last_ts = 0.0


class StreamingASR:
    '''Lazy sherpa-onnx OnlineRecognizer over a streaming zipformer bundle.

    The download + load can take tens of seconds (180 MB model + ONNX
    import) so we defer it off the audio capture hot path. The public
    API is:

        asr = StreamingASR(sample_rate=16000)        # cheap, never raises
        asr.feed(audio_chunk)                        # auto-loads on first call

    ``__init__`` never raises. On any failure ``available()`` returns
    False and ``last_error`` explains why.
    '''

    def __init__(self, sample_rate=16000):
        self.sample_rate = int(sample_rate)
        self.last_error = ''
        self._recognizer = None
        self._stream = None
        self._lock = threading.Lock()
        if self.sample_rate != 16000:
            # Hard validation: zipformer only knows 16 kHz. Surface this
            # immediately rather than failing inside the lazy loader.
            self.last_error = 'streaming zipformer requires 16 kHz audio'

    def _ensure_loaded(self) -> bool:
        """Initialize the recognizer on first use. Returns True on success."""
        if self._recognizer is not None:
            return True
        if self.last_error:
            return False
        with self._lock:
            if self._recognizer is not None:
                return True
            try:
                self._init()
            except Exception as exc:
                self.last_error = str(exc)
                self._recognizer = None
                self._stream = None
                logger.error(f"[streaming-asr] lazy load failed: {exc}")
                return False
            return True

    @staticmethod
    def _load_sherpa_module():
        '''Seam for tests: override to inject a fake module.'''
        import sherpa_onnx

        return sherpa_onnx

    def _init(self):
        sherpa_onnx = self._load_sherpa_module()

        from core.model_fetch import ensure_archive

        root = ensure_archive(
            STREAMING_ZIPFORMER_URL,
            subdir='asr',
            min_bytes=50_000_000,
            label='Streaming zipformer zh-en (~180 MB)',
        )
        base = root / _BUNDLE_DIR
        if not base.is_dir():
            base = root

        def pick(stem):
            for suffix in ('int8.onnx', 'onnx'):
                p = base / (stem + '.' + suffix)
                if p.is_file():
                    return str(p)
            raise RuntimeError('missing model file in bundle: ' + stem)

        self._recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
            tokens=str(base / 'tokens.txt'),
            encoder=pick('encoder-epoch-99-avg-1'),
            decoder=pick('decoder-epoch-99-avg-1'),
            joiner=pick('joiner-epoch-99-avg-1'),
            num_threads=1,
            sample_rate=self.sample_rate,
            provider='cpu',
            decoding_method='greedy_search',
            enable_endpoint_detection=True,
            rule1_min_trailing_silence=1.25,
            rule2_min_trailing_silence=1.0,
        )
        self._new_stream()
        logger.info('[streaming-asr] zipformer ready (partial captions enabled)')

    def _new_stream(self):
        self._stream = self._recognizer.create_stream()

    @property
    def available(self):
        return self._recognizer is not None and self._stream is not None

    def feed(self, data):
        '''Accept one audio chunk; return current partial text (may be empty).'''
        if self.last_error and self._recognizer is None:
            # Constructor refused to load (bad sample rate) — fail fast.
            return ''
        if self._recognizer is None and not self._ensure_loaded():
            return ''
        chunk = np.asarray(data, dtype=np.float32).reshape(-1)
        if chunk.size == 0:
            return ''
        with self._lock:
            try:
                self._stream.accept_waveform(self.sample_rate, chunk)
                while self._recognizer.is_ready(self._stream):
                    self._recognizer.decode_stream(self._stream)
                if self._recognizer.is_endpoint(self._stream):
                    self._recognizer.reset(self._stream)
                return str(self._recognizer.get_result(self._stream)).strip()
            except Exception as exc:
                # Once the recognizer starts erroring we mark it as
                # unavailable so the audio pipeline falls back to
                # segment-only mode instead of hammering the failing
                # decoder every 30 ms.
                self.last_error = str(exc)
                self._recognizer = None
                self._stream = None
                return ''

    def finalize_segment(self):
        '''VAD cut a segment: drop tail state so the next line starts clean.

        The authoritative text comes from the segment path (whisper/cloud);
        partial tail text is intentionally discarded here.
        '''
        if not self.available:
            return
        with self._lock:
            try:
                self._recognizer.reset(self._stream)
            except Exception:
                try:
                    self._new_stream()
                except Exception:
                    pass

    def close(self):
        with self._lock:
            self._recognizer = None
            self._stream = None


def create_streaming_asr(sample_rate=16000):
    '''Factory: __init__ swallows failures, so this never raises.'''
    return StreamingASR(sample_rate)
