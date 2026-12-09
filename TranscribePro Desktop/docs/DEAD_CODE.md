# Dead code and intentional stubs

Last audited: 2026-12-08. Every claim below was verified by grepping the whole
Desktop tree (`core/`, `tests/`, `scripts/`, `electron/`) for references, not by
inspection alone.

## Removed

| File | Why |
| --- | --- |
| `core/memory.py` | Zero references. `MemoryManager` was never instantiated, nothing called `register_cleanup_callback`, and no module forced `gc.collect()`. It was still packaged because `electron-builder.yml` ships `core/**/*.py` wholesale. |
| `core/__pycache__/*.pyc` | 117 stale files spanning CPython 3.12/3.13/3.14, including `chatgpt_plan.cpython-314.pyc` and `chatgpt_plan_helpers.cpython-314.pyc` whose `.py` sources no longer exist. Bytecode-only modules make a deleted file look present and can mask a broken import. |

The runtime relies on CPython refcounting plus the bounded queues in
`core/server.py` (`ConnectionManager.EVENT_QUEUE_MAXSIZE = 1024`) and
`core/pipeline.py` (`SEGMENT_QUEUE_MAXSIZE = 8`) for memory bounds.

## Kept on purpose (do not delete)

### `core/mt_engine_groq.py` — `GroqLLMEngine`

`core/mt_engine.py` performs Groq chat inline through `_groq_chat()` and routes
other providers through `core.mt_engine_openai` / `core.mt_engine_ollama` based
on provider profiles. Nothing imports this module. It stays so an older import
site fails with a clear `RuntimeError("Groq unavailable")` rather than
`ImportError`.

### `core/mt_engine_nllb.py` — `LocalNLLBEngine`

NLLB is not shipped (model size and packaging). `core/mt_engine.py` rejects
`settings.mt_engine == "local_nllb"` with an explicit message before any engine
lookup. This module stays so a stale `settings.json` or third-party import fails
with a clear `RuntimeError` rather than `AttributeError`.

### `core/mt_engine_base.py` — `MTEngine`

Live. `mt_engine_ollama.py` and `mt_engine_openai.py` both subclass it.

### `core/zh_normalize.py`, `core/scenes.py`, `core/session_artifacts.py`

Flagged as low-reference during the audit but live: reachable through
`core/server.py` route handlers and `core/pipeline.py`.

## How to re-audit

```powershell
# From "TranscribePro Desktop"
Select-String -Path "core\*.py","tests\*.py","scripts\*.py","electron\main\*.ts" -Pattern '\bMODULE_NAME\b'
```

A module is only safe to delete when the search returns matches from its own
file exclusively. Dynamic imports (`importlib`, `__import__`, entry-point
strings) and `getattr(module, "Name")` dispatch defeat a plain grep, so confirm
there is no registry-style lookup before deleting.
