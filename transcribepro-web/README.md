# TranscribePro website

Public Next.js marketing site for TranscribePro. The browser extension and hosted API are maintained separately and are not part of this tree.

## Development

Requires Node.js 22 or newer.

```bash
npm ci
npm run dev
```

## Checks and production build

```bash
npm test
npm run lint
npm run build
```

The static export is written to `out/`. Local build output, `.next/`, and `node_modules/` are ignored by Git.
