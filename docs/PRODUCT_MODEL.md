# Product model: one app, two ways to run

TranscribePro is **one installer**, not two products.

## User paths

| Path | Required? | How |
|------|-----------|-----|
| **Own keys / local engines** | No account | Settings → API, ASR, MT, TTS, or Offline mode |
| **Cloud subscription** | Optional | Account → plans → checkout when billing is live |

Download once. Skip subscription and configure keys, **or** subscribe in-app for hosted hours.

## UI map

- Sidebar **Account** → dual cards (keys vs subscribe) + plans
- Settings → **all engine tabs always visible** + Plan tab
- `/support` → open-source tips / releases (not a second app)

## Billing backend

`isCloudBillingLive()` (`VITE_CLOUD_BILLING_LIVE=1`) gates real checkout.  
Until then, plans are preview-only; purchase shows an honest “not live yet” message.

## Builds

Default `npm run build` / `dist` ships the **unified** app.  
Legacy `build:cloud` aliases to the same output so packaging scripts do not fork products.
