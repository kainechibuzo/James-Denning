# CLAUDE.md — JAMES-DENNING agent context

Read this file and [README.md](README.md) at the start of every session.

## Product

JAMES-DENNING is an idea-to-business platform operated through JD, an AI operations
assistant. The roadmap and acceptance gates are in
[docs/JD_MASTER_EXECUTION_CHECKLIST.md](docs/JD_MASTER_EXECUTION_CHECKLIST.md) and
[docs/JD_CHECKLIST_STATUS.md](docs/JD_CHECKLIST_STATUS.md). Upgrade history is in
[upgrades/](upgrades/).

The codebase started life as a school portal. All school features were removed;
only some database names remain. Do not reintroduce school, student, teacher,
grading, fees or academic-term concepts. See [docs/LEGACY_SCHEMA.md](docs/LEGACY_SCHEMA.md).

## Architecture

The frontend was replaced in December 2026 with the TypeScript + Tailwind 4 UI
from the build brief (see [docs/UI_REWRITE.md](docs/UI_REWRITE.md) for the
integration notes and go-live checklist).

- `src/App.tsx` — boot (session → profile → workspace → role → grants), routing,
  toasts, inactivity timeout. `src/main.tsx` — entry, Capacitor bootstrap, SW.
- `src/shell/Shell.tsx` — workspace shell, navigation, RBAC.
- `src/features/` — page-level features (chat, businesses, cloud, operations,
  specialists, hiring, billing, admin, settings, skills, connectors).
- `src/config/` — routes (`access.ts`), permission catalogues.
- `src/data/` — `contracts.ts` lists EVERY server operation (the wiring
  checklist; `assumed` entries are unverified), `client.ts` is the Supabase
  edge-function client, `preview.ts` is the design-preview backend used when
  Supabase env vars are absent.
- `src/ui/kit.tsx` — shared components; `src/utils/` — `cn`, csv, pdf helpers.
- `supabase/functions/` — JD edge functions, `manage-account`, email functions.
  Server-side `db`-style access still lives behind these; the browser only
  holds publishable credentials under RLS.

## Conventions

- TypeScript + React 18, Tailwind 4 utilities with theme tokens defined as CSS
  variables in `src/index.css` (`bg`, `surface`, `ink`, `muted`, `accent`, …).
  Dark theme via `:root[data-theme="dark"]`.
- Lucide icons only. No emoji icons.
- Every server operation must be declared in `src/data/contracts.ts` and routed
  through the `invoke` client — never call `supabase.functions.invoke` ad hoc.
- Keep workspace scoping (`school_id`) on every privileged call.
- `npm run typecheck` (`tsc --noEmit`) must stay clean; strict mode is on.
- Never put server secrets in `VITE_*` variables.
- Roles are defined in `src/config/access.ts` (`admin`, `owner`, `manager`,
  `staff`, `finance`, `hr`, `contractor`, `viewer`); page access is enforced
  by `routeAllowed` in the shell.
- Most `scripts/test-*.mjs` suites still assert against the removed JSX UI and
  fail until rewritten — do not treat their failures as regressions in the new
  UI, but do not delete them either; backend-only suites still apply.

## Before pushing

```bash
npm run verify:web      # build:web + scripts/verify-web-build.mjs
npm run build:mobile
npm run typecheck
# plus any backend suite touched (scripts/test-*.mjs that do not read src/)
```

Pushing to `master` deploys the Vercel project `james-denning`. Keep
`package-lock.json` in sync with `package.json` (Vercel runs `npm ci`).
