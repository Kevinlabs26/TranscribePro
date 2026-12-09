# Product model: BYO only

TranscribePro is **one installer** with **one way to run**: you bring your own
API keys and/or run engines locally. There is no account, no subscription, no
checkout and no app-managed balance.

## User path

| Path | Required? | How |
|------|-----------|-----|
| **Own keys / local engines** | Always | Settings → API, ASR, MT, TTS, or Offline mode |

Download once, then configure a provider or switch on Offline mode. Provider
API usage is billed by the provider to the user's own account; the app never
resells or meters it.

## UI map

- Sidebar → **Support** (① support) → setup guidance, update links, diagnostics export
- Settings → **all engine tabs always visible** (no gated Plan tab)
- `/support` → open-source tips / releases (not a second app)

## Not present in this product

Removed in the 1.0.x BYO conversion. Do not reintroduce without a product
decision:

- account sign-in, session tokens, user profiles
- subscription plans, plan comparison, checkout, payment webhooks
- app-managed minutes / credit balances / usage metering

The daemon has no auth-dependent routes; `scripts/verify-test-package.py`
asserts the packaged app contains no account or billing endpoints.

## Builds

`npm run build` / `npm run dist:byo` produce the single BYO app. There is no
`build:cloud` variant and no `VITE_CLOUD_BILLING_LIVE` flag.
