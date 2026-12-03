# Kosh — Personal Financial Operating System (v6)

Dynamic React + Vite + Node/Express personal finance application with MongoDB user authentication & vault storage, `.sqlite` database import, daily compound interest engine, credit card reminders, and Netlify Functions deployment support.

## Architecture
- `src/` — React 18 + Tailwind CSS frontend (Vite production build with `sourcemap: false`)
- `server/` — Express API, RBAC auth (`PBKDF2` + HMAC session cookies), MongoDB storage (`store.js`), local fallback store, finance engine, and `.sqlite` importer (`sqliteImporter.js`)
- `netlify/functions/api.mjs` — Serverless Express wrapper for `/api/*`
- `public/` — PWA manifest, service worker, and Kosh SVG branding

## Environment Setup
Copy `.env.example` to `.env` and configure:
- `MONGODB_URI` & `MONGODB_DB_NAME` for MongoDB Atlas or local MongoDB
- `KOSH_AUTH_SECRET` for signing session tokens
- `KOSH_ADMIN_EMAIL` & `KOSH_ADMIN_PASSWORD` to seed the initial administrator account

## Scripts
- `npm run dev` — Run React frontend (`http://localhost:5173`) and Node API (`http://localhost:3001`)
- `npm run build` — Build production bundle to `dist/`
- `npm start` — Serve built `dist/` and `/api/*` from `http://localhost:3001`
- `npm test` — Run automated API and daily interest formula tests
