import httpx
from loguru import logger
from config import settings
from core.mt_engine_base import MTEngine
from core.provider_http import provider_post, provider_url


class OllamaEngine(MTEngine):
    def __init__(self, model="gemma2:9b"):
        self.model = model
        self.base_url = settings.ollama_base_url or "http://localhost:11434"
        self._available = None

    def _check_availability(self):
        if self._available is not None:
            return self._available
        try:
            base = provider_url(self.base_url).rstrip("/")
            with httpx.Client(timeout=2, trust_env=base.startswith("https://"), follow_redirects=False) as client:
                client.get(f"{base}/api/tags").raise_for_status()
            self._available = True
        except (httpx.HTTPError, ValueError) as e:
            logger.warning(f"Ollama unavailable: {e}")
            self._available = False
        return self._available

    def is_available(self):
        return self._check_availability()

    async def translate(self, text, source_lang, target_lang, context=None):
        from core.cache import translation_cache
        generation = translation_cache.generation
        cached = translation_cache.get(text, source_lang, target_lang)
        if cached:
            return cached
        from core.glossary import glossary_manager
        from core.zh_normalize import language_display_name, normalize_chinese_text
        terms = glossary_manager.get_terms_for_text(text, source_lang, target_lang)
        glossary_prompt = glossary_manager.format_prompt(terms)
        source_name = language_display_name(source_lang)
        target_name = language_display_name(target_lang)
        system_prompt = (
            f"You are a translator. Translate from {source_name} to {target_name}. "
            "Use natural spoken phrasing and punctuation for pauses. Preserve meaning and do not invent missing words. "
            f"Output ONLY the translated text.{glossary_prompt}"
        )
        payload = {
            "model": self.model,
            "messages": [{"role": "system", "content": system_prompt}],
            "stream": False,
        }
        if context:
            for item in context:
                payload["messages"].append({"role": "user", "content": item["source"]})
                payload["messages"].append({"role": "assistant", "content": item["translated"]})
        payload["messages"].append({"role": "user", "content": f"Translate: {text}"})

        try:
            base = provider_url(self.base_url).rstrip("/")
            response = await provider_post(f"{base}/api/chat", timeout=30, json=payload)
            response.raise_for_status()
            translated = response.json().get("message", {}).get("content", "").strip()
        except Exception as exc:
            raise RuntimeError(f"Ollama request failed: {exc}") from exc
        if not translated:
            raise RuntimeError("Ollama returned an empty translation.")
        translated = normalize_chinese_text(translated, target_lang)
        translation_cache.put(text, translated, source_lang, target_lang, generation=generation)
        return translated
