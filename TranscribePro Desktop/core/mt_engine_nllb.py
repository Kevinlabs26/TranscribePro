"""
Legacy NLLB local MT stub.

NLLB is not included in the shipping Desktop stack (model size + packaging).
Offline translation uses Ollama instead. This module remains only so old
settings / imports fail with a clear message.
"""
from core.mt_engine_base import MTEngine


class LocalNLLBEngine(MTEngine):
    def __init__(self):
        pass

    def is_available(self):
        return False

    async def translate(self, text, source_lang, target_lang, context=None):
        raise RuntimeError(
            "NLLB is not available in this build. "
            "Use Settings → Translation → Ollama, or enable Offline mode."
        )
