"""
Legacy NLLB local MT stub.

NLLB is not included in the shipping Desktop stack (model size + packaging).
Offline translation uses Ollama instead. This module remains only so old
settings / imports fail with a clear message.
"""

# DEPRECATED: intentional compatibility shim, not dead code.
# NLLB is not shipped (model size + packaging). core.mt_engine rejects
# settings.mt_engine == 'local_nllb' with an explicit message, so nothing
# imports this module. It is kept so an older settings.json or a stale
# import fails with a clear RuntimeError instead of AttributeError.
# See docs/DEAD_CODE.md.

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
