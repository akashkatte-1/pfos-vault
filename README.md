# Kosh — Personal Financial Operating System (v5)

Flat-root, offline-first PWA build with full Authentication (salted PBKDF2), Role-Based Access Control (RBAC), Admin Console, Recurring Engine, Money Commitments Dashboard, and Zero-Data-Loss local storage.

## Flat File Structure (No Subfolders)
- `index.html` — Main Kosh PFOS application (protected by `requireAuth()`)
- `style.css` — Standalone app stylesheet
- `app.js` — Offline ledger, integer paise math, recurring engine, commitments, JSON vault backup/import
- `auth.html` — Login & Sign Up portal
- `admin.html` — RBAC-protected Admin Console (user management, role toggle, suspend/activate, audit logs)
- `portal.css` — Standalone stylesheet for Auth, Admin, and QA Runner
- `auth.js` — PBKDF2 salted password hashing, brute-force lockout, session TTL, RBAC permissions
- `sw.js` — Offline Service Worker (`kosh-pfos-v5`), never clears localStorage or IndexedDB
- `manifest.json` — PWA manifest for Kosh
- `kosh-logo.svg` — Kosh hexagonal vault logo
- `qa-runner.html` / `qa-runner.js` — Sandboxed in-browser QA test runner

## Default Admin Login (Local)
- **Email:** `admin@kosh.app`
- **Password:** `Admin@1234`

## Zero-Data-Loss Guarantee
- Auth & RBAC use isolated keys (`kosh_auth_*_v1`).
- Finance data reads existing `pfos_transactions`, `pfos_commitments`, and `pfos_recurring` keys without wiping them.
- `sw.js` only clears outdated HTTP asset caches and never touches local databases.

## Push to GitHub
```bash
git add .
git commit -m "release: Kosh PFOS v5 flat build with full PBKDF2 auth and RBAC"
git push origin main
```
