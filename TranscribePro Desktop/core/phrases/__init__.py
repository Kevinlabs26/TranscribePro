"""Self-contained Phrasebook feature package."""

from core.phrases.player import phrase_player
from core.phrases.router import router as phrase_router
from core.phrases.store import phrase_store

__all__ = ["phrase_player", "phrase_router", "phrase_store"]
