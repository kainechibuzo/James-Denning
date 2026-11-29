# Business portfolio — per-business elevation

Status: implemented in the repository; **the database migration is not applied anywhere**. Until
`supabase/migrations/20261129100000_jd_business_portfolio.sql` is applied and the edge functions are
redeployed, every business-scoped surface degrades honestly to the pre-migration behaviour described
below. No phase of this work has been verified against a live database.

## What changed

The Businesses directory previously listed a single current workspace plus blueprint-derived and
registered businesses. The elevation makes a registered business a real working context:

- **Businesses directory** (`businesses` page) lists registered businesses from the `businesses.list`
  edge action alongside the current workspace and Operations blueprints. Each registered business
  opens a **per-business workspace** (`BusinessWorkspace`, lazy-loaded).
- **Per-business workspace** pins everything to one venture:
  - Chats are loaded with `businessId`; new conversations created there are linked to the business.
  - Initiatives (projects) are listed/created with `businessId`; the New Project modal binds the
    business it was opened from.
  - A **business memory** panel reads/writes facts scoped to the business
    (`businesses.memory.list|save|forget`).
  - **Business settings** control the default execution mode, response style, approval behaviour,
    business-memory toggle and tone/voice notes (`businesses.settings.update`).
- The global Projects page (`projects`) shows a business tag on initiatives nested under a business.
- The agent runtime resolves the active conversation's business and scopes `get_business_memory` /
  `remember_business_fact` to it, with organisation-wide fallback before migration.

## Pre-migration degradation contract

Nothing fakes success when the backend is missing:

| Surface | Behaviour before migration |
|---|---|
| `businesses.*` edge actions | `503` with `code: "backend_not_applied"` |
| Chat submission with `businessId` | `503` "Business-scoped chats are not enabled on this server yet…" |
| `projects.list/create/update` with `businessId` | `503`; without `businessId`, legacy org-wide behaviour |
| `history.list` with `businessId` | `503`; without, legacy conversations |
| Agent memory tools with business scope | throw `backend_not_applied`; without scope, org-wide memory |
| `BusinessWorkspace` UI | renders an explicit "backend not applied" empty state with a Back action |
| `BusinessesHub` | shows a dismissible notice with Retry; rows still render |

## Files

- Migration: `supabase/migrations/20261129100000_jd_business_portfolio.sql` — `jd_businesses`
  registry, `business_id` columns on conversations/projects/tasks/business memory, partial unique
  indexes, `jd_link_conversation_business` RPC. **Apply only with explicit authorisation; it has not
  been applied.**
- Edge: `_shared/jd-businesses-service.ts`, `_shared/jd-memory-upsert.mjs`, `jd-automation/index.ts`,
  `_shared/jd-chat-submission.mjs`, `_shared/jd-projects-service.ts`, `_shared/jd-agent-runtime.ts`.
- Web: `src/shell/BusinessWorkspace.jsx`, `src/shell/BusinessesHub.jsx`, `src/shell/ProjectsHub.jsx`,
  `src/AppDemo.jsx`, `src/chat/ChatHome.jsx`.
- Test fixture: `scripts/fixtures/site-ui-client.mjs` stubs the `businesses.*` actions.

## Verification status

Passing locally: `test-lovable-shell`, `test-businesses-hub`, `test-projects-hub`,
`test-business-foundation`, `test-chat-attachments`, `test-agent-recommendations`,
`test-capability-contract`, `test-backend-release-plan`, `test-agent-workforce-runtime`,
`test-conversation-interactions-database`; `vite build` succeeds. The migration and edge functions
have NOT been applied or deployed anywhere, browser layout tests were not runnable in the current
environment (no local Chromium), and no live data was read or written. Applying the migration and
verifying the full path on staging remains pending.
