import json
import re
import threading
from tempfile import NamedTemporaryFile
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import numpy as np
import soundfile as sf
from loguru import logger

from config import RECORDINGS_DIR


def _safe_session_id(session_id: str) -> str:
    raw = (session_id or "").strip() or datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    return re.sub(r"[^A-Za-z0-9._-]", "_", raw)[:120]


def _unique_path(directory: Path, base: str, ext: str) -> Path:
    """Return `<dir>/<base><ext>` if free, else `<dir>/<base>__N<ext>`.

    Caps at 999 collisions to avoid an infinite loop on a buggy / read-only
    filesystem, then falls back to a microsecond-stamped name.
    """
    candidate = directory / f"{base}{ext}"
    if not candidate.exists():
        return candidate
    for n in range(2, 1000):
        candidate = directory / f"{base}__{n}{ext}"
        if not candidate.exists():
            return candidate
    # Last-resort: append a microsecond stamp so we always produce a new name.
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    return directory / f"{base}__{stamp}{ext}"


@dataclass
class Recording:
    filename: str = ""
    filepath: Path = None
    duration: float = 0
    sample_rate: int = 16000
    created_at: datetime = None
    recording_type: str = "source"
    session_id: str = ""
    display_name: str = ""
    favorite: bool = False
    size_bytes: int = 0


class AudioRecorder:
    _file_lock = threading.Lock()
    _WAV_INFO_CACHE_MAX = 2000

    def __init__(self, d=None):
        self.dir = d or RECORDINGS_DIR
        self.dir.mkdir(parents=True, exist_ok=True)
        self._rec = False
        self._session_id = ""
        self._recording_type = "source"
        self._writer = None
        self._filepath = None
        self._meta_path = None
        self._frames = 0
        self._flushed_frames = 0
        self._wav_info_cache: dict[tuple[str, int, int], tuple[float, int]] = {}
        self._lock = threading.Lock()

    @property
    def is_recording(self):
        return self._rec

    def start_session(self, recording_type="source", session_id=None):
        # start_session mutates the same state that add_audio_chunk reads
        # (writer / filepath / meta_path / _rec). Without the lock,
        # concurrent calls (e.g. pipeline.stop() → start() racing with the
        # audio callback thread) can swap the writer mid-write and produce
        # a corrupted WAV header or AttributeError. We take the lock around
        # the entire start so stop_session's writer close and the new
        # SoundFile open are atomic from the audio callback's perspective.
        with self._lock:
            if self._rec:
                # stop_session also takes the lock; calling it outside the
                # lock would deadlock with the previous implementation, so
                # we replicate its body inline.
                self._rec = False
                writer = self._writer
                self._writer = None
                if writer:
                    try:
                        writer.close()
                    except Exception as exc:
                        self._emit_error("recorder_close_failed",
                                         f"Could not close recording: {exc}")
            self._recording_type = recording_type or "source"
            self._session_id = _safe_session_id(session_id)
            # Filename embeds history session id so listings can match without only relying on sidecar.
            # Append a short collision counter so that re-running the same pipeline
            # within the same second (e.g. quick stop+start) does not silently
            # overwrite a previous recording that the user has not yet exported.
            base = f"rec_{self._session_id}_{self._recording_type}"
            self._filepath = _unique_path(self.dir, base, ".wav")
            self._meta_path = self._filepath.with_suffix(".json")
            try:
                self._writer = sf.SoundFile(
                    str(self._filepath), mode="w", samplerate=16000, channels=1, subtype="PCM_16"
                )
            except Exception as exc:
                self._emit_error("recorder_start_failed",
                                 f"Could not open recording file: {exc}")
                self._filepath = None
                self._meta_path = None
                return ""
            self._frames = 0
            self._flushed_frames = 0
            self._rec = True
        # Meta write can happen outside the lock — it only touches the file
        # system, not the shared in-memory state.
        self._write_meta(duration=0.0, closed=False)
        logger.info(f"AudioRecorder session started: {self._session_id} ({self._recording_type})")
        return self._session_id

    def stop_session(self):
        if not self._rec:
            return []
        with self._lock:
            self._rec = False
            writer, filepath, meta_path, frames = (
                self._writer,
                self._filepath,
                self._meta_path,
                self._frames,
            )
            session_id = self._session_id
            rec_type = self._recording_type
            self._writer = None
            self._filepath = None
            self._meta_path = None
            self._frames = 0
            if writer:
                try:
                    writer.close()
                except Exception as exc:
                    self._emit_error("recorder_close_failed",
                                     f"Could not close recording: {exc}")

        if not filepath:
            return []
        duration = frames / 16000
        if duration < 1.0:
            with self._file_lock:
                filepath.unlink(missing_ok=True)
                filepath.with_suffix(".title").unlink(missing_ok=True)
                filepath.with_suffix(".favorite").unlink(missing_ok=True)
                if meta_path:
                    meta_path.unlink(missing_ok=True)
            return []
        self._session_id = session_id
        self._recording_type = rec_type
        self._meta_path = meta_path
        self._write_meta(duration=duration, closed=True, filepath=filepath)
        logger.info(f"Audio recording saved: {filepath} ({duration:.2f}s) session={session_id}")
        return [filepath.name]

    def _write_meta(self, duration: float, closed: bool, filepath: Path = None):
        path = self._meta_path
        wav = filepath or self._filepath
        if not path:
            return
        try:
            payload = {
                "session_id": self._session_id,
                "recording_type": self._recording_type,
                "filename": wav.name if wav else "",
                "duration": round(float(duration), 3),
                "sample_rate": 16000,
                "closed": bool(closed),
                "updated_at": datetime.now().isoformat(timespec="seconds"),
            }
            # Atomic write (tmp + replace) — metadata is rewritten during
            # recording and must survive a crash.
            tmp = path.with_suffix(path.suffix + ".tmp")
            tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(path)
        except Exception as exc:
            logger.warning(f"Failed to write recording metadata: {exc}")

    def add_audio_chunk(self, data):
        if self._rec and data is not None and len(data) > 0:
            with self._lock:
                if not self._rec or not self._writer:
                    return
                try:
                    audio = np.asarray(data, dtype=np.float32).reshape(-1)
                    self._writer.write(audio)
                except Exception as exc:
                    self._emit_error("recorder_write_failed",
                                     f"Recording stopped: write failed ({exc})")
                    try:
                        self._writer.close()
                    except Exception:
                        pass
                    self._writer = None
                    self._rec = False
                    return
                self._frames += len(audio)
                if self._frames - self._flushed_frames >= 16000:
                    self._writer.flush()
                    self._flushed_frames = self._frames

    @staticmethod
    def _emit_error(code: str, message: str) -> None:
        """Surface recorder failures to the live UI via the same WS error
        channel the pipeline already uses. Lazy-import to keep the recorder
        module import-cycle-free."""
        try:
            from core.pipeline import translation_manager
            # The previous implementation hard-coded direction="receive",
            # so a recorder failure on a SEND pipeline would surface in
            # the UI as a receive error and confuse the user. Use the
            # active pipeline's direction if one is running; fall back to
            # a generic 'session' direction so the message is still shown
            # even before start.
            direction = "session"
            for pipe in (
                getattr(translation_manager, "send_pipeline", None),
                getattr(translation_manager, "receive_pipeline", None),
            ):
                if pipe is not None:
                    direction = getattr(pipe, "direction", None) and pipe.direction.value or direction
                    break
            translation_manager.emit("error", {
                "direction": direction,
                "code": code,
                "message": message,
            })
        except Exception as exc:
            logger.debug(f"recorder._emit_error failed silently: {exc}")

    def _read_meta(self, fp: Path) -> dict:
        meta_path = fp.with_suffix(".json")
        if meta_path.exists():
            try:
                data = json.loads(meta_path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
        # Fallback parse from filename: rec_{session}_{type}.wav
        parts = fp.stem.split("_")
        rec_type = parts[-1] if len(parts) >= 3 else "source"
        session = "_".join(parts[1:-1]) if len(parts) >= 3 else ""
        return {"session_id": session, "recording_type": rec_type}

    def get_recordings(self, limit=50, session_id=None, favorites_only=False):
        # Clamp `limit` so a malformed /api/recordings?limit=-1 or
        # limit=999999 request cannot return the whole recordings dir
        # (full table scan + n_stat() calls on every entry) and so a
        # non-integer limit (e.g. ?limit=foo) doesn't raise TypeError
        # when compared against the running list size.
        try:
            limit = int(limit)
        except (TypeError, ValueError):
            limit = 50
        limit = max(1, min(limit, 500))
        recordings = []
        want = (session_id or "").strip()
        try:
            entries = []
            for fp in self.dir.glob("rec_*.wav"):
                try:
                    st = fp.stat()
                except OSError:
                    continue
                entries.append((st.st_mtime_ns, st.st_mtime, st.st_size, fp))
            entries.sort(key=lambda item: item[0], reverse=True)
            for mtime_ns, mtime, size_bytes, fp in entries:
                marker = fp.with_suffix(".favorite")
                favorite = not marker.is_symlink() and marker.is_file()
                if favorites_only and not favorite:
                    continue
                meta = self._read_meta(fp)
                rec_session = str(meta.get("session_id") or "")
                if want and rec_session != want and want not in fp.stem:
                    continue
                rec_type = str(meta.get("recording_type") or "source")
                cache_key = (str(fp), mtime_ns, size_bytes)
                cached_info = self._wav_info_cache.get(cache_key)
                if cached_info is not None:
                    duration, sr = cached_info
                else:
                    try:
                        info = sf.info(str(fp))
                        duration = info.duration
                        sr = info.samplerate
                        if len(self._wav_info_cache) >= self._WAV_INFO_CACHE_MAX:
                            oldest = next(iter(self._wav_info_cache), None)
                            if oldest is not None:
                                self._wav_info_cache.pop(oldest, None)
                        self._wav_info_cache[cache_key] = (duration, sr)
                    except Exception:
                        duration = float(meta.get("duration") or 0.0)
                        sr = 16000
                recordings.append(
                    Recording(
                        filename=fp.name,
                        filepath=fp,
                        duration=duration,
                        sample_rate=sr,
                        created_at=datetime.fromtimestamp(mtime),
                        recording_type=rec_type,
                        session_id=rec_session,
                        display_name=self._read_display_name(fp),
                        favorite=favorite,
                        size_bytes=size_bytes,
                    )
                )
                if len(recordings) >= limit:
                    break
        except Exception as e:
            logger.error(f"Failed to scan recordings directory: {e}")
        return recordings

    def get_for_session(self, session_id: str):
        return self.get_recordings(limit=20, session_id=session_id)

    def resolve_path(self, fn):
        fp = (self.dir / fn).resolve()
        return fp if fp.parent == self.dir.resolve() and fp.suffix.lower() == ".wav" else None

    @staticmethod
    def _read_display_name(fp):
        title_path = fp.with_suffix(".title")
        try:
            if not title_path.is_symlink():
                with title_path.open(encoding="utf-8") as title:
                    return title.read(120).strip()
        except (OSError, UnicodeError):
            pass
        return ""

    def rename_recording(self, fn, display_name):
        fp = self.resolve_path(fn)
        with self._file_lock:
            if fp is None or not fp.name.startswith("rec_") or not fp.is_file():
                raise FileNotFoundError(fn)
            title_path = fp.with_suffix(".title")
            if not display_name:
                title_path.unlink(missing_ok=True)
                return
            with NamedTemporaryFile(mode="w", encoding="utf-8", dir=fp.parent,
                                    prefix=".title-", suffix=".tmp", delete=False) as output:
                tmp = Path(output.name)
                try:
                    output.write(display_name)
                    output.close()
                    tmp.replace(title_path)
                finally:
                    output.close()
                    tmp.unlink(missing_ok=True)

    def delete_recording(self, fn):
        fp = self.resolve_path(fn)
        with self._file_lock:
            if fp and fp.exists():
                try:
                    fp.unlink()
                    fp.with_suffix(".json").unlink(missing_ok=True)
                    fp.with_suffix(".title").unlink(missing_ok=True)
                    fp.with_suffix(".favorite").unlink(missing_ok=True)
                    logger.info(f"Audio recording deleted: {fp}")
                    return True
                except Exception as e:
                    logger.error(f"Failed to delete recording: {e}")
        return False

    def set_recording_favorite(self, fn, favorite):
        fp = self.resolve_path(fn)
        with self._file_lock:
            if fp is None or not fp.name.startswith("rec_") or not fp.is_file():
                raise FileNotFoundError(fn)
            marker = fp.with_suffix(".favorite")
            if favorite:
                try:
                    marker.touch(exist_ok=False)
                except FileExistsError:
                    if marker.is_symlink() or not marker.is_file():
                        raise
            else:
                marker.unlink(missing_ok=True)


audio_recorder = AudioRecorder()
