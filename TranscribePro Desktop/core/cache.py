from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta
from threading import Lock
from loguru import logger


@dataclass
class CacheEntry:
    translated_text: str
    source_lang: str
    target_lang: str
    timestamp: datetime
    hit_count: int = 0


class TranslationCache:
    def __init__(self, max_size=500, ttl_hours=24):
        self._cache = OrderedDict()
        self._max_size = max_size
        self._ttl = timedelta(hours=ttl_hours)
        self._hits = 0
        self._misses = 0
        self._lock = Lock()
        self._generation = 0

    @property
    def generation(self):
        with self._lock:
            return self._generation

    def _make_key(self, text, source_lang, target_lang):
        import hashlib
        content = f"{text}:{source_lang}:{target_lang}"
        return hashlib.sha256(content.encode()).hexdigest()

    def get(self, text, source_lang, target_lang):
        key = self._make_key(text, source_lang, target_lang)
        with self._lock:
            entry = self._cache.get(key)
            if entry is None or datetime.now() - entry.timestamp > self._ttl:
                self._cache.pop(key, None)
                self._misses += 1
                return None
            entry.hit_count += 1
            self._cache.move_to_end(key)
            self._hits += 1
            return entry.translated_text

    def put(self, text, translated_text, source_lang, target_lang, *, generation=None):
        if len(text) < 3 or len(text) > 500:
            return
        key = self._make_key(text, source_lang, target_lang)
        with self._lock:
            if generation is not None and generation != self._generation:
                return
            if key in self._cache:
                self._cache[key].translated_text = translated_text
                self._cache[key].timestamp = datetime.now()
                self._cache.move_to_end(key)
                return
            while len(self._cache) >= self._max_size:
                self._cache.popitem(last=False)
            self._cache[key] = CacheEntry(
                translated_text=translated_text,
                source_lang=source_lang, target_lang=target_lang,
                timestamp=datetime.now(),
            )

    def clear(self):
        with self._lock:
            self._generation += 1
            self._cache.clear()
            self._hits = 0
            self._misses = 0

    def get_stats(self):
        with self._lock:
            total = self._hits + self._misses
            hit_rate = (self._hits / total * 100) if total > 0 else 0
            return {"size": len(self._cache), "max_size": self._max_size,
                    "hits": self._hits, "misses": self._misses, "hit_rate": f"{hit_rate:.1f}%"}

    def cleanup_expired(self):
        now = datetime.now()
        with self._lock:
            expired = [k for k, e in self._cache.items() if now - e.timestamp > self._ttl]
            for k in expired:
                del self._cache[k]
        if expired:
            logger.info(f"Cleaned {len(expired)} expired cache entries")


translation_cache = TranslationCache()
