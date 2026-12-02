import gc
from loguru import logger

class MemoryManager:
    def __init__(self):
        self._cbs = []
    def register_cleanup_callback(self, cb):
        self._cbs.append(cb)
    def cleanup(self, force=False):
        for cb in self._cbs:
            try: cb()
            except: pass
        gc.collect()

memory_manager = MemoryManager()
