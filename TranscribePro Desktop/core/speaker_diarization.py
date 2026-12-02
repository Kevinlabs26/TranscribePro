"""
Speaker clustering for TranscribePro Desktop.

Backends:
  - neural: sherpa-onnx SpeakerEmbeddingExtractor (3D-Speaker / NeMo Titanet ONNX)
  - acoustic: numpy log-spectrum centroids (always available offline)
  - auto: prefer neural when package + model ready, else acoustic

Models download on first use into MODELS_DIR/speaker/.
"""
from __future__ import annotations

import threading
import urllib.request
from pathlib import Path
from typing import List, Optional

import numpy as np
from loguru import logger

from config import MODELS_DIR

# GitHub release: https://github.com/k2-fsa/sherpa-onnx/releases/tag/speaker-recongition-models
# (tag spelling is historical)
SPEAKER_EMBEDDING_MODELS = {
    "eres2net_base": {
        "filename": "3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx",
        "url": (
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
            "speaker-recongition-models/"
            "3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx"
        ),
        "size_hint_mb": 38,
        "label": "3D-Speaker ERes2Net base (~38 MB)",
    },
    "titanet_small": {
        "filename": "nemo_en_titanet_small.onnx",
        "url": (
            "https://github.com/k2-fsa/sherpa-onnx/releases/download/"
            "speaker-recongition-models/nemo_en_titanet_small.onnx"
        ),
        "size_hint_mb": 38,
        "label": "NeMo TitaNet small EN (~38 MB)",
    },
}


def _cosine(a: np.ndarray, b: np.ndarray) -> float:
    na = float(np.linalg.norm(a))
    nb = float(np.linalg.norm(b))
    if na < 1e-9 or nb < 1e-9:
        return 0.0
    return float(np.dot(a, b) / (na * nb))


def _prepare_mono(audio, sr: int) -> tuple[np.ndarray, int]:
    x = np.asarray(audio, dtype=np.float32).reshape(-1)
    if x.size == 0:
        return x, int(sr or 16000)
    peak = float(np.max(np.abs(x)))
    if peak > 1.0:
        x = x / peak
    target_sr = 16000
    sample_rate = int(sr or target_sr)
    if sample_rate != target_sr and x.size > 1:
        duration = x.size / float(sample_rate)
        target_len = max(1, int(round(duration * target_sr)))
        x_old = np.linspace(0.0, 1.0, num=x.size, endpoint=False)
        x_new = np.linspace(0.0, 1.0, num=target_len, endpoint=False)
        x = np.interp(x_new, x_old, x).astype(np.float32)
        sample_rate = target_sr
    return x, sample_rate


class SpeakerDiarizer:
    """Segment-level speaker id assignment via neural or acoustic embeddings."""

    def __init__(
        self,
        threshold: float = 0.6,
        max_speakers: int = 8,
        backend: str = "auto",
        model_id: str = "eres2net_base",
    ):
        self.threshold = float(threshold)
        self.max_speakers = int(max_speakers)
        self.backend = (backend or "auto").strip().lower()
        self.model_id = (model_id or "eres2net_base").strip().lower()
        if self.model_id not in SPEAKER_EMBEDDING_MODELS:
            self.model_id = "eres2net_base"

        # Acoustic centroid state
        self._centroids: List[np.ndarray] = []
        self._counts: List[int] = []

        # Neural state
        self._extractor = None
        self._manager = None
        self._neural_dim = 0
        self._neural_model_key: Optional[tuple] = None
        self._neural_load_error: Optional[str] = None
        self._active_backend = "acoustic"
        self._lock = threading.Lock()

    def is_available(self) -> bool:
        return True

    def set_threshold(self, threshold: float) -> None:
        self.threshold = float(min(0.95, max(0.25, threshold)))

    def configure(
        self,
        threshold: Optional[float] = None,
        backend: Optional[str] = None,
        model_id: Optional[str] = None,
    ) -> None:
        if threshold is not None:
            self.set_threshold(threshold)
        if backend is not None:
            b = str(backend).strip().lower()
            if b in ("auto", "neural", "acoustic"):
                self.backend = b
        if model_id is not None:
            mid = str(model_id).strip().lower()
            if mid in SPEAKER_EMBEDDING_MODELS:
                if mid != self.model_id:
                    # Force reload on next ensure
                    self._extractor = None
                    self._manager = None
                    self._neural_model_key = None
                self.model_id = mid

    def reset(self) -> None:
        self._centroids = []
        self._counts = []
        if self._manager is not None:
            try:
                # Re-create empty manager with same dim
                import sherpa_onnx

                self._manager = sherpa_onnx.SpeakerEmbeddingManager(self._neural_dim or self._manager.dim)
            except Exception:
                self._manager = None
        logger.debug("Speaker diarizer state reset")

    # ------------------------------------------------------------------ neural
    def _models_dir(self) -> Path:
        path = MODELS_DIR / "speaker"
        path.mkdir(parents=True, exist_ok=True)
        return path

    def _model_path(self) -> Path:
        meta = SPEAKER_EMBEDDING_MODELS[self.model_id]
        return self._models_dir() / meta["filename"]

    def sherpa_installed(self) -> bool:
        try:
            # A status query must not load native inference DLLs.
            from importlib.util import find_spec
            return find_spec("sherpa_onnx") is not None
        except Exception:
            return False

    def model_file_ready(self) -> bool:
        p = self._model_path()
        return p.is_file() and p.stat().st_size > 1_000_000

    def ensure_model_downloaded(self) -> Path:
        from core.model_fetch import ensure_onnx_model

        meta = SPEAKER_EMBEDDING_MODELS[self.model_id]
        return ensure_onnx_model(
            meta["filename"],
            meta["url"],
            subdir="speaker",
            min_bytes=1_000_000,
            label=meta.get("label", "speaker embedding model"),
        )

    def _ensure_neural(self) -> bool:
        """Load sherpa extractor + manager. Returns True on success."""
        if not self.sherpa_installed():
            self._neural_load_error = "sherpa-onnx is not installed. Run: pip install sherpa-onnx"
            return False

        model_path = self._model_path()
        key = (self.model_id, str(model_path.resolve()))
        with self._lock:
            if self._extractor is not None and self._neural_model_key == key and self._manager is not None:
                return True
            try:
                import sherpa_onnx

                if not self.model_file_ready():
                    self.ensure_model_downloaded()

                config = sherpa_onnx.SpeakerEmbeddingExtractorConfig(
                    model=str(model_path),
                    num_threads=1,
                    debug=False,
                    provider="cpu",
                )
                if hasattr(config, "validate"):
                    try:
                        config.validate()
                    except Exception:
                        pass
                extractor = sherpa_onnx.SpeakerEmbeddingExtractor(config)
                dim = int(extractor.dim)
                manager = sherpa_onnx.SpeakerEmbeddingManager(dim)
                self._extractor = extractor
                self._manager = manager
                self._neural_dim = dim
                self._neural_model_key = key
                self._neural_load_error = None
                logger.info(f"Neural speaker embedding ready: {self.model_id} (dim={dim})")
                return True
            except Exception as exc:
                self._extractor = None
                self._manager = None
                self._neural_model_key = None
                self._neural_load_error = str(exc)[:300]
                logger.warning(f"Neural speaker embedding unavailable: {exc}")
                return False

    def _embed_neural(self, audio: np.ndarray, sr: int) -> Optional[List[float]]:
        if self._extractor is None:
            return None
        x, sample_rate = _prepare_mono(audio, sr)
        if x.size < int(0.25 * sample_rate):
            return None
        peak = float(np.max(np.abs(x))) if x.size else 0.0
        if peak < 1e-4:
            return None
        try:
            stream = self._extractor.create_stream()
            # sherpa accepts list/sequence of float samples
            samples = x.astype(np.float32).tolist()
            stream.accept_waveform(sample_rate, samples)
            stream.input_finished()
            if hasattr(self._extractor, "is_ready"):
                # Offline embedding is usually ready immediately
                for _ in range(5):
                    if self._extractor.is_ready(stream):
                        break
            emb = self._extractor.compute(stream)
            if emb is None:
                return None
            if isinstance(emb, np.ndarray):
                return emb.astype(np.float32).reshape(-1).tolist()
            return list(emb)
        except Exception as exc:
            logger.warning(f"Neural embed failed: {exc}")
            return None

    def _identify_neural(self, audio, sr: int) -> int:
        emb = self._embed_neural(audio, sr)
        if emb is None or self._manager is None:
            return 0
        try:
            name = self._manager.search(emb, threshold=float(self.threshold))
        except Exception as exc:
            logger.warning(f"Speaker search failed: {exc}")
            name = ""
        name = (name or "").strip()
        if name:
            try:
                return max(1, int(name))
            except ValueError:
                # Non-numeric labels — map stable hash order via all_speakers
                try:
                    speakers = list(self._manager.all_speakers)
                    if name in speakers:
                        return speakers.index(name) + 1
                except Exception:
                    pass
                return 1

        # New speaker
        n = int(getattr(self._manager, "num_speakers", 0) or 0)
        if n >= self.max_speakers:
            # Force assign to best existing by re-search with lower threshold
            try:
                name = self._manager.search(emb, threshold=0.0)
                if name:
                    try:
                        return max(1, int(name))
                    except ValueError:
                        return 1
            except Exception:
                pass
            return max(1, n)

        new_id = n + 1
        label = str(new_id)
        try:
            ok = self._manager.add(label, emb)
            if ok is False:
                logger.warning(f"SpeakerEmbeddingManager.add failed for {label}")
                return 0
        except Exception as exc:
            logger.warning(f"Failed to register speaker {label}: {exc}")
            return 0
        return new_id

    # ---------------------------------------------------------------- acoustic
    def _embed_acoustic(self, audio, sr: int) -> Optional[np.ndarray]:
        x, sample_rate = _prepare_mono(audio, sr)
        if x.size < int(0.25 * max(sample_rate, 1)):
            return None
        peak = float(np.max(np.abs(x))) if x.size else 0.0
        if peak < 1e-4:
            return None

        frame = max(256, int(0.025 * sample_rate))
        hop = max(64, frame // 2)
        if x.size < frame:
            return None

        n_fft = 1
        while n_fft < frame:
            n_fft *= 2
        window = np.hanning(frame).astype(np.float32)
        specs: List[np.ndarray] = []
        for start in range(0, x.size - frame + 1, hop):
            chunk = x[start : start + frame] * window
            spectrum = np.fft.rfft(chunk, n=n_fft)
            mag = np.abs(spectrum).astype(np.float32) + 1e-6
            specs.append(np.log(mag))

        if not specs:
            return None

        stacked = np.stack(specs, axis=0)
        mean = stacked.mean(axis=0)
        std = stacked.std(axis=0)
        rms = float(np.sqrt(np.mean(x * x)) + 1e-9)
        zcr = float(np.mean(np.abs(np.diff(np.signbit(x).astype(np.float32)))))
        emb = np.concatenate([mean, std, np.array([np.log(rms), zcr], dtype=np.float32)])
        norm = float(np.linalg.norm(emb))
        if norm < 1e-9:
            return None
        return emb / norm

    def _identify_acoustic(self, audio, sr: int) -> int:
        emb = self._embed_acoustic(audio, sr)
        if emb is None:
            return 0

        if not self._centroids:
            self._centroids.append(emb.copy())
            self._counts.append(1)
            return 1

        scores = [_cosine(emb, c) for c in self._centroids]
        best_i = int(np.argmax(scores))
        best = scores[best_i]

        if best >= self.threshold:
            n = self._counts[best_i]
            alpha = 1.0 / float(n + 1)
            self._centroids[best_i] = (1.0 - alpha) * self._centroids[best_i] + alpha * emb
            self._counts[best_i] = n + 1
            return best_i + 1

        if len(self._centroids) >= self.max_speakers:
            n = self._counts[best_i]
            alpha = 1.0 / float(n + 1)
            self._centroids[best_i] = (1.0 - alpha) * self._centroids[best_i] + alpha * emb
            self._counts[best_i] = n + 1
            return best_i + 1

        self._centroids.append(emb.copy())
        self._counts.append(1)
        return len(self._centroids)

    # ---------------------------------------------------------------- public
    def _resolve_backend(self) -> str:
        pref = self.backend if self.backend in ("auto", "neural", "acoustic") else "auto"
        if pref == "acoustic":
            return "acoustic"
        if pref == "neural":
            return "neural" if self._ensure_neural() else "acoustic"
        # auto
        if self.sherpa_installed() and (self.model_file_ready() or True):
            # Try load/download; fall back silently
            if self._ensure_neural():
                return "neural"
        return "acoustic"

    def identify(self, audio, sr: int = 16000) -> int:
        """
        Return speaker id (>= 1) for a mono float32 segment.
        Returns 0 only if the segment is unusable (too short / silent).
        """
        backend = self._resolve_backend()
        self._active_backend = backend
        if backend == "neural":
            spk = self._identify_neural(audio, sr)
            if spk > 0:
                return spk
            # Fall through to acoustic if neural could not embed this segment
            self._active_backend = "acoustic"
        return self._identify_acoustic(audio, sr)

    def status(self) -> dict:
        neural_ready = self._extractor is not None and self._manager is not None
        return {
            "available": True,
            "backend_pref": self.backend,
            "backend_active": self._active_backend,
            "engine": "sherpa-onnx" if self._active_backend == "neural" else "acoustic-centroid",
            "neural_installed": self.sherpa_installed(),
            "neural_ready": neural_ready,
            "model_id": self.model_id,
            "model_path": str(self._model_path()),
            "model_file_ready": self.model_file_ready(),
            "models": {
                key: {
                    "label": meta["label"],
                    "filename": meta["filename"],
                    "size_hint_mb": meta["size_hint_mb"],
                }
                for key, meta in SPEAKER_EMBEDDING_MODELS.items()
            },
            "threshold": self.threshold,
            "speakers_seen": (
                int(getattr(self._manager, "num_speakers", 0) or 0)
                if self._manager is not None and self._active_backend == "neural"
                else len(self._centroids)
            ),
            "max_speakers": self.max_speakers,
            "load_error": self._neural_load_error,
        }


# Shared instance used by the live pipeline (receive stream multi-speaker).
speaker_diarizer = SpeakerDiarizer()
