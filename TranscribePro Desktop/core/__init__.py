# Core modules

# NOTE: core/memory.py (MemoryManager) was removed 2026-12-08. It had zero
# references: nothing imported it, registered a cleanup callback, or forced a
# collection. The process relies on CPython refcounting plus the bounded queues
# in core.server / core.pipeline. Do not reintroduce it without wiring callers.
