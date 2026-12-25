# New UI integration notes (December 2026)

The frontend was replaced with the TypeScript + Tailwind 4 build from
`james-denning-ui-build-brief.zip`. Source lives in `src/` (`.tsx`/`.ts`),
entry is `src/main.tsx`, theme tokens are CSS variables in `src/index.css`.

## Go-live checklist (from the build brief)

1. `src/data/contracts.ts` – verify every entry marked `assumed` against
   `supabase/functions/`, including payload and response shapes
   (`src/data/preview.ts` shows the shapes the screens read).
2. Entries with `fn: "db"` (settings, permissions, audit, email logs,
   notifications, inbox, maintenance) show "unavailable" in live mode until
   mapped to real endpoints. Keep workspace scoping.
3. `src/App.tsx` – table names for profiles, organisations and permissions
   (`schools` is still used for the workspace row; `role_permissions` /
   `user_permissions` column names are assumed).
4. Chat history must return `answerTo` on user messages so answered blocks
   stay answered.
5. Inactivity timeout uses 5 minutes in live mode until settings are mapped.

## Behaviour notes

- Without `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` the app offers a
  **design preview** (`src/data/preview.ts`, in-memory sample data). With them
  configured — as in this repo's `.env` — the app runs in live mode and the
  preview button is not offered.
- Routing is path-based: `/` is the workspace (chat default), `/admin` the
  admin dashboard, `/oauth/consent`, `/apply/:slug`. `vercel.json` already
  rewrites all paths to `index.html`.
- The build is **not** single-file: code splitting, the PWA manifest and the
  CSP (`script-src 'self'`) are preserved. `vite-plugin-singlefile` from the
  brief was intentionally not adopted.
- `mobile.html` / `vite.mobile.config.js` build the same `src/main.tsx` entry
  for the Capacitor shell; `npm run build` (web) is what `cap sync` consumes.

## Test suite status

The `scripts/test-*.mjs` suites and most npm `test:*` scripts assert against
the removed JSX UI (`src/App.jsx`, `src/AppDemo.jsx`, `src/pages/*`, …) and
will fail until they are rewritten for the new architecture. `verify:web`
(build + `scripts/verify-web-build.mjs`) has been updated and passes.
Backend-only suites that do not import `src/` still apply.
