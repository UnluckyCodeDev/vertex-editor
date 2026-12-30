# AGENTS.md

## Commands

- `npm run dev` — Vite dev server.
- `npm run build` — `tsc -b && vite build` (typecheck then production build; CI uses Node 20 + `npm ci`).
- `npx tsc -b` — typecheck only.
- `npm run lint` — `oxlint` (only `react/rules-of-hooks` and `react/only-export-components` are configured; many existing warnings, exits 0). No test runner or tests exist.
- Not wired into npm scripts; run directly:
  - `node scripts/encrypt-webhook.mjs "<webhook-url>" ["<passphrase>"]` — generates `v1.<salt>.<iv>.<ciphertext>` AES-GCM token.
  - `node scripts/generate-favicon.mjs` — regenerates `public/favicon.ico` from `public/favicon.svg`.
  - `node pack-repo.mjs` — regenerates tracked `full-codebase.txt` snapshot (skips `.env*` and lockfiles; don't hand-edit it).

## Toolchain gotchas

- TypeScript is `~7.0.2`; strict/null checks apply even though `tsconfig.app.json` has no `strict` flag. `tsconfig.app.json` enables `verbatimModuleSyntax`, `erasableSyntaxOnly`, `noUnusedLocals`, `noUnusedParameters`, and only includes `src/`.
- `vite.config.ts` sets `base: '/vertex-editor/'` for GitHub Pages. Runtime asset URLs must respect `import.meta.env.BASE_URL` (see `publicAssetUrl` in `src/dashboard/mockDashboardData.ts`), not root-absolute `/...`.
- `.github/workflows/deploy.yml` builds and deploys on pushes to `main`.
- `.gitignore` ignores `*.vproj` and `.env.*`. Built-in template bundles (`public/templates/*.vproj`) exist locally and in `dist/templates/` but are not tracked; clean-checkout deploys omit them unless force-added or the ignore rule is changed. `.env.local` is local-only (encrypted webhook URL + passphrase); never commit secrets.
- `VITE_*` values are compiled into the client bundle (no server backend). Feedback webhook config can be overridden by `.env.local` (`VITE_ENCRYPTED_WEBHOOK_URL`, `VITE_WEBHOOK_PASSPHRASE`) or localStorage key `vertex.feedbackEncryptedWebhook`.

## Architecture

- SPA with no router: `src/main.tsx` → `src/App.tsx`. `App.tsx` owns screen state (`dashboard` | `editor` | `export`), project CRUD, template/import handling, bulk upload/export management, and passes handlers into `Dashboard` / `EditorShell`.
- `src/components/EditorShell.tsx` is the monolithic editor (timeline, canvas preview, clip inspector, recording UI). Pure timeline math/effects live in `src/timeline/*` and `src/effects/*`.
- Export is entirely client-side in `src/export/exporter.ts` (Canvas + Web Audio + MediaRecorder); no server rendering.
- Persistence:
  - Project JSON: IndexedDB `web-video-editor-db`, store `projects` (`src/storage/db.ts`).
  - Media blobs: OPFS `projects/<projectId>/<assetId>.bin` (`src/storage/opfs.ts`).
  - Exports: metadata in localStorage (`vertex_export_history_v1`), video blobs in OPFS under pseudo-project `__vertex_exports__` (`src/export/exportHistory.ts`).
  - Folders, upload/export name overrides, notifications, feedback, bulk-upload ID: localStorage keys prefixed `vertex.` (and `wve_last_active_project_id`).
- `.vproj` bundles are JSZip archives containing `project.json` + `media/<assetId>.bin`. Import (`src/storage/bundle.ts`) remaps project/asset/clip IDs and drops assets without media; route all imports through `importRawProjectBundle`.
- `src/dashboard/mockDashboardData.ts` is not mock-only: it defines built-in template entries, preset options, storage keys, and the default community manifest URL (`VITE_COMMUNITY_TEMPLATES_MANIFEST_URL` overrides it). Community templates are untrusted external bundles with size/extension checks and a 10-minute sessionStorage manifest cache (`src/dashboard/communityTemplates.ts`); preserve those limits.
- `src/feedback/*` sends feedback from the browser to a client-side AES-GCM-obfuscated webhook (max 3 submissions / 400 words, overrideable in dev via localStorage `vertex.devUnlimitedFeedback`).
