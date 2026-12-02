# Dependency / install checklist (pre-release)

Run after `npm run dist` or first-time setup on a clean machine.

## Frontend (bundled by Vite)

- [ ] `opencc-js` present in production bundle (繁→简 display path)
- [ ] `react-window` optional — live list is natural-height (no virtual list required)

## Python runtime (`.runtime/python314` or packaged `resources/python`)

```powershell
.\.runtime\python314\python.exe -I -m pip show zhconv faster-whisper soundfile
```

- [ ] `zhconv` — Traditional → Simplified for ASR/MT
- [ ] `faster-whisper` — local ASR
- [ ] `soundfile` / `numpy` — audio I/O
- [ ] `python-docx` — History DOCX export
- [ ] `sherpa-onnx` (optional) — neural diarization

## Models / data dirs

- [ ] Local ASR model downloads to `models/` on first use
- [ ] Speaker embeddings (if neural) to `models/speaker/`
- [ ] `recordings/`, `logs/`, `data/` writable

## Smoke

```powershell
npm run typecheck
npm run test:unit
npm run smoke
```

## Known product defaults

- Language code `zh` = **Simplified Chinese**
- Subtitle short-line merge default = **conservative** (toolbar: 不合并 / 轻度 / 标准)
