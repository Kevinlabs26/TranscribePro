# Security Policy

## Supported product

**TranscribePro (BYO / open-source)** is the supported open-source surface for security reports.

Cloud subscription backends and commercial hosting are out of band unless you run them yourself.

## Reporting a vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities that could be exploited.

1. Email **support@transcribepro.com** (or open a private security advisory on GitHub if enabled).
2. Include: affected version, OS, steps to reproduce, impact, and any PoC (non-destructive).
3. Allow reasonable time for a fix before public disclosure.

## What is in scope

- Local daemon auth token handling
- Path traversal or arbitrary file write via export/import APIs
- Secret leakage in logs, diagnostics packs, or settings export
- Dependency issues in shipped Desktop runtime

## What is out of scope

- Phishing / social engineering
- Issues that require already-compromised local admin rights
- Third-party API providers (Groq, OpenAI-compatible hosts, Ollama)
- Denial of service against local-only loopback services without a realistic threat model

## Hardening notes for users

- Keep API keys in the app Settings (keyring / encrypted store paths) — do not commit `.env`
- Diagnostics packs redact secrets; still review before sharing publicly
- Bindings listen on localhost; do not expose port `18321` to untrusted networks
