"""DEPRECATED stub kept only so older import sites fail with a clear
RuntimeError instead of an AttributeError.

Groq is no longer a built-in MT provider — the active engine is selected
through the provider profile system in core.mt_engine (OpenAI-compatible
or Ollama). New code should not import from this module.
"""
from core.mt_engine_base import MTEngine


class GroqLLMEngine(MTEngine):
    def __init__(self, model_key):
        self.model_key = model_key

    def is_available(self):
        return False

    async def translate(self, text, source_lang, target_lang, context=None):
        raise RuntimeError("Groq unavailable")
