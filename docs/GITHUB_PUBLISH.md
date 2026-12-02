# Publish this monorepo to GitHub

## 1. Create empty GitHub repo

Suggested name: `TranscribePro`  
Visibility: **Public** (Apache-2.0)

Do **not** initialize with a README if you already have this local tree.

## 2. Confirm nothing sensitive will be committed

```bash
# From monorepo root
git status

# Must NOT appear as staged/tracked:
#   .env, config/settings.json, .runtime/, release/, node_modules/
#   recordings/, models/, history.json*, logs/
```

Quick scan:

```bash
git check-ignore -v "TranscribePro Desktop/.env" "TranscribePro Desktop/config/settings.json" "TranscribePro Desktop/.runtime"
```

The root and Desktop-level `.gitignore` files are the upload boundary. Do not use
`git add -f` for runtime data, the private Live Extension, or build output. Before
committing, review the exact staged file list and whitespace checks:

```bash
git diff --cached --name-only
git diff --cached --check
git status --short --ignored
```

The staged tree should contain the Desktop source and the public website, while
`.env`, `config/`, `data/`, `logs/`, `recordings/`, `models/`, `.runtime/`,
`node_modules/`, `dist*/`, `release/`, and `TranscribePro Live Extension/` remain
outside the upload.

## 3. First commit (example)

```bash
cd /path/to/TranscribePro
git add .gitignore .gitattributes LICENSE SECURITY.md CONTRIBUTING.md README.md docs .github
git add "TranscribePro Desktop" transcribepro-web -- ':!TranscribePro Desktop/.env' ':!TranscribePro Desktop/config/settings.json'
# Live Extension remains excluded by the root .gitignore.

git status   # review carefully
git commit -m "chore: initial public BYO monorepo"
```

## 4. Push

```bash
git branch -M main
git remote add origin https://github.com/Kevinlabs26/TranscribePro.git
git push -u origin main
```

If the remote owner/name differs, update:

- `TranscribePro Desktop/config.py` → `GITHUB_REPO`
- `TranscribePro Desktop/src/shared/product.ts` → `DEFAULT_GITHUB_REPO`
- Root `README.md` links

## 5. First binary release

The initial public Desktop build is **1.0.12 BYO**. Users configure their own keys
under Settings → API; this installer has no account, subscription or checkout.
Do not upload `.env`, personal provider settings, credentials, recordings or models.

```bash
cd "TranscribePro Desktop"
# bump version trio: package.json, config.py APP_VERSION, src/shared/product.ts
npm run dist:byo
git tag v1.0.12
git push origin v1.0.12
```

GitHub Actions workflow `.github/workflows/desktop-release.yml` builds NSIS and attaches artifacts when the tag is pushed.

Or attach `release/*.exe` manually to a GitHub Release.

## 6. Post-publish checklist

- [ ] README renders with correct relative links  
- [ ] LICENSE visible on GitHub  
- [ ] Issues / Releases URLs work  
- [ ] Clone on a clean machine → Desktop `npm install` + `npm run smoke`  
- [ ] Installer smoke on clean Windows ([RELEASE_SMOKE.md](../TranscribePro%20Desktop/docs/RELEASE_SMOKE.md))  


## Scope

Public repo = **TranscribePro for Windows + `transcribepro-web/`**. The Live Extension and hosted Cloud backends remain excluded until their own release checklist is complete.
