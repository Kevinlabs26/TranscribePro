# TranscribePro

Open-source Windows app for real-time transcription and translation from your microphone or system audio. Use your own API provider or run speech recognition and translation locally with faster-whisper and Ollama.

**[Windows x64 releases](https://github.com/Kevinlabs26/TranscribePro/releases)** · [Desktop documentation](TranscribePro%20Desktop/README.md)

## Features

- Bilingual live subtitles in the app or a floating window
- Speech-to-text, translation, and text-to-speech
- Local session history, searchable recordings, and recording favorites
- Custom glossaries and transcript export to TXT, SRT, JSON, or DOCX

## Run from source

Use Windows x64 and Node.js 22. The setup script installs the Python runtime.

```powershell
cd "TranscribePro Desktop"
npm ci
npm run prepare:python
npm run prepare:native
npm run dev
```

In the app, open **Settings → API** to configure your provider or local engines. Cloud providers may charge for usage.

The [Desktop guide](TranscribePro%20Desktop/README.md) covers setup, tests, and Windows packaging. The [website guide](transcribepro-web/README.md) covers the Next.js site.

## Contributing

[Contribution guide](CONTRIBUTING.md) · [Security reporting](SECURITY.md) · [Apache 2.0 license](LICENSE)
