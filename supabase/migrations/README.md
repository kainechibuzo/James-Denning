# Supabase migration history reconciliation

Project: `thklwiybjuhrjqrrxyid` (James-Denning, production)

Reconciled against the live `supabase_migrations.schema_migrations` history on 2026-12-01.

## Rules

- Only forward migrations belong directly in `supabase/migrations/`.
- A forward migration's filename prefix must exactly equal the version recorded in the target project's `schema_migrations` table when that migration has already been applied.
- Do not rename an unapplied migration to an already-applied version, fabricate placeholder SQL, or edit remote migration history to make the lists appear aligned.
- Files not confirmed as applied belong in `supabase/migrations_pending/` so they remain excluded from normal Supabase CLI migration discovery.
- Rollback scripts are kept in `supabase/rollback/` and `supabase/migration_rollbacks/`; they are manual recovery references, never forward migrations.
- Before applying any pending migration, inspect its full SQL and dependencies against the live schema, rehearse it in an isolated database, then explicitly approve the production release.
- Never bypass `.github/workflows/deploy.yml` release gates with a direct Edge Function overwrite. Production requires an exact reviewed SHA and same-SHA staging acceptance.
- CI source-contract checks detect missing handler imports/routes and migration filename drift; they do not prove remote deployment parity. Use the deployment manifest and live Supabase function inventory for that.

## Reconciliation result (post-2026-11-26 remediation)

- Remote production migration records: 137 (verified against the live ledger on 2026-12-01)
- Local forward migration files in `supabase/migrations/`: 126 (all 126 filenames match production versions; 0 local-only versions)
- Pending/unapplied migration SQL files in `supabase/migrations_pending/`: 0
- Remote records without a standalone local forward SQL file: 11 (9 inline hardening/backfill records plus 2 skill-import pause records; each is listed below)

## Applied after the 2026-12-01 reconciliation

- `20261206200000_jd_specialist_hires.sql` (standing specialist hires, PR #216): applied to production on 2026-12-07 at 01:16 UTC and recorded under the same version. The database fetched the reviewed file from merge commit `fa7f341` and checked its MD5 (`830f19354df5a33fd923c00ed7d18160`) before running it. The SQL and its migration-history row went in as one transaction, and the full SQL is stored in the history row. Before applying, the 9 live functions it depends on were compared against the rehearsed definitions; all matched except the `jd_dispatch_tick` test stub, which differs on purpose. The migration was rehearsed in PGlite (`npm run test:specialist-hires`): forward, rollback and re-apply. Rollback: `supabase/migration_rollbacks/20261206200000_jd_specialist_hires.rollback.sql`.

## Filename corrections (`e248518`)

The following SQL files were already represented in production history under a different version prefix. Their SQL bytes were preserved; only their filenames were changed to the exact recorded production version:

- `20261117130000_jd_agent_registry.sql` → `20261121194612_jd_agent_registry.sql`
- `20261118080000_jd_workspace_read_services.sql` → `20261118105244_jd_workspace_read_services.sql`
- `20261118100000_jd_connector_oauth.sql` → `20261118105306_jd_connector_oauth.sql`
- `20261118100001_jd_workspace_refresh_leases.sql` → `20261118105315_jd_workspace_refresh_leases.sql`
- `20261118120000_jd_connector_pasted_tokens.sql` → `20261118113318_jd_connector_pasted_tokens.sql`
- `20261119120000_jd_connector_outcome_unknown.sql` → `20261119055738_jd_connector_outcome_unknown.sql`
- `20261119150000_jd_approval_expiration_lifecycle.sql` → `20261119193606_jd_approval_expiration_lifecycle.sql`
- `20261119151000_jd_task_provenance_atomic.sql` → `20261119193608_jd_task_provenance_atomic.sql`
- `20261120084500_jd_commercial_billing.sql` → `20261124135133_jd_commercial_billing.sql`
- `20261121100000_jd_conversation_interactions.sql` → `20261121084947_jd_conversation_interactions.sql`
- `20261121150000_jd_approved_execution_release.sql` → `20261123094028_jd_approved_execution_release.sql`
- `20261121180000_jd_agent_execution_engine.sql` → `20261121194615_jd_agent_execution_engine.sql`
- `20261122120000_jd_skills_catalog.sql` → `20261122073215_jd_skills_catalog.sql`
- `20261122210000_jd_skills_autonomous.sql` → `20261122190743_jd_skills_autonomous.sql`
- `20261122220000_jd_discovery_autonomy.sql` → `20261122222208_jd_discovery_autonomy.sql`
- `20261124090000_jd_workforce_assignments.sql` → `20261123133630_jd_workforce_assignments.sql`
- `20261124110000_jd_workforce_control_centre.sql` → `20261123164820_jd_workforce_control_centre.sql`
- `20261124130000_jd_specialist_run_approval_billing.sql` → `20261124135136_jd_specialist_run_approval_billing.sql`
- `20261124130000_jd_workforce_lifecycle_and_employee_budgets.sql` → `20261123164824_jd_workforce_lifecycle_and_employee_budgets.sql`
- `20261124150000_harden_workforce_event_trigger.sql` → `20261123164842_harden_workforce_event_trigger.sql`
- `20261124170000_jd_approved_workforce_activation.sql` → `20261124175434_jd_approved_workforce_activation.sql`
- `20261124170000_jd_specialist_quote_only_estimates.sql` → `20261124175427_jd_specialist_quote_only_estimates.sql`
- `20261125090000_jd_run_discovery_link.sql` → `20261123141255_jd_run_discovery_link.sql`
- `20261125110000_jd_finish_error_details.sql` → `20261124184202_jd_finish_error_details.sql`


## Recent filename reconciliation (2026-11-29)

Two local filenames were corrected to match versions already recorded in production; SQL bytes were preserved:

- 20261128120000_jd_projects_and_modes.sql → 20261129145733_jd_projects_and_modes.sql
- 20261127230000_jd_admin_intelligence_snapshot.sql → 20261128101041_jd_admin_intelligence_snapshot.sql

The chat-attachments migration was reconciled without reapplying SQL: the pending file `20261129233000_jd_chat_attachments.sql` was moved to `supabase/migrations/20261130054525_jd_chat_attachments.sql`, matching the production ledger. Live checks on 2026-12-01 confirmed the table columns, constraints, indexes, RLS enablement, service-role-only table grants, private bucket, size limit, and MIME allowlist. No production migration was executed during this reconciliation.


A production security fix was applied on 2026-12-01 as migration `20261201091817_revoke_client_execute_team_usage_trigger`: the `SECURITY DEFINER` trigger function `public.jd_workforce_apply_team_usage_budget()` had its `EXECUTE` grant revoked from `PUBLIC`, `anon`, and `authenticated`; its existing `service_role` grant and trigger remain intact. Live privilege checks confirmed `anon` and `authenticated` cannot execute it, while `service_role` and `postgres` can. The migration file uses the exact version returned by the production ledger.

## Rehearsed & applied migrations (2026-11-26)

All 8 previously isolated files in `supabase/migrations_pending/` were audited against live production column/constraint/policy contracts, rehearsed in isolated PGlite (forward → rollback → re-apply), applied to `thklwiybjuhrjqrrxyid` (or correlated where byte-identical), and moved into `supabase/migrations/` under their exact recorded `schema_migrations` version prefixes:

- `20261121170000_jd_execution_retry_cancel_recovery.sql` → `20261121170702_jd_execution_retry_recovery_message_actions.sql` (byte-identical to recorded production version `20261121170702`)
- `20261120130000_jd_billing_payment_finalization.sql` → `20261126082931_jd_billing_payment_finalization.sql`
- `20261124195000_jd_workforce_specialist_catalogue.sql` → `20261126083710_jd_workforce_specialist_catalogue.sql`
- `20261124180000_jd_workforce_private_chat.sql` → `20261126083717_jd_workforce_private_chat.sql` (hardened with `set search_path = pg_catalog` and explicit `revoke all` on trigger function)
- `20261117120000_jd_usage_ledger.sql` → `20261126083846_jd_usage_ledger.sql` (hardened with `internal_service_only_deny_client_roles` policies on `jd_usage_accounts`, `jd_usage_runs`, and `jd_usage_events`)
- `20261116210000_jd_retry_run_integrity.sql` → `20261126083857_jd_retry_run_integrity.sql`
- `20261116203000_jd_atomic_task_assignment.sql` → `20261126083906_jd_atomic_task_assignment.sql` (runtime remains gated behind `TASK_ASSIGNMENT_RELEASE = "legacy"` / `BACKEND_TASK_ASSIGNMENT_RELEASE = 'legacy'`)
- `20261117220000_jd_atomic_execution_cancel.sql` → `20261126083917_jd_atomic_execution_cancel.sql` (runtime remains gated behind `EXECUTION_CANCELLATION_RELEASE = 'legacy'` / `BACKEND_CANCELLATION_RELEASE = 'legacy'`)

## Production-applied versions without local forward SQL

The following 11 versions exist in production history without a standalone forward SQL file in this repository snapshot. The first 9 are inline hardening or backfill records; the final 2 are skill-import pause controls. Their exact SQL source was not recoverable from the current repository branch, so no placeholder or reconstructed forward migration has been added:

- `20261124072310` — `harden_workforce_assignment_rpc_and_trigger_search_path`
- `20261124104630` — `harden_auth_identity_helpers_search_path`
- `20261124180657` — `explicit_deny_policies_for_internal_tables`
- `20261124195540` — `jd_business_foundation_backfill`
- `20261124195549` — `jd_employee_assignment_attribution_backfill`
- `20261124195605` — `jd_workforce_shadow_usage_backfill`
- `20261124195625` — `jd_workforce_team_budgets_backfill`
- `20261124195801` — `jd_workforce_assignment_lifecycle_backfill`
- `20261124195807` — `harden_workforce_assignment_read_rpc_backfill`
- `20261127082045` — `pause_skill_import_completion_during_conflict_investigation`
- `20261127082112` — `pause_skill_import_creation_during_conflict_investigation`

## Edge Function alignment (2026-11-29)

- Deployed `jd-billing` (`verify_jwt: true`) and `jd-paystack-webhook` (`verify_jwt: false`). Since 2026-12-02 checkout is **enabled** in production: `PAYSTACK_SECRET_KEY`, `PAYSTACK_WEBHOOK_SECRET`, `JD_APP_URL` and `JD_BILLING_CHECKOUT_ENABLED=true` are all set, and the first `builder_1m` purchase succeeded. `PAYSTACK_PLATFORM_PLAN_CODE` is not needed for prepaid Builder checkout (no recurring `plan` parameter is sent).
- Deleted confirmed-obsolete legacy Edge Functions (`preauth-lookup`, `verify-payment`, and `clever-processor`) from `thklwiybjuhrjqrrxyid`; active `manage-account` (v19) remains untouched. The 20 deployed functions are ACTIVE, but ACTIVE status is not source parity. On 2026-11-29, production `jd-automation` v37 was confirmed behind master: its bundle lacks the `projects.*` and `businesses.*` imports/routes. Do not mark this release complete until the reviewed release workflow deploys the exact source SHA and authenticated smoke tests pass.

## Historical migration source recovery (2026-12-01)

All 11 records listed above are already applied in production; they are not pending migrations. A GitHub commit-history lookup for each exact expected migration path returned zero commits, so the original SQL files cannot be recovered from this repository's Git history. The following is a classification of their **current live effects**, not a byte-for-byte reconstruction of the original SQL:

| Production version | Classification | Live evidence / recovery result |
|---|---|---|
| `20261124072310` — workforce assignment RPC/trigger search-path hardening | Security hardening | Current workforce assignment RPCs use an empty function search path (`search_path = ''`) and schema-qualified object references. Exact original ALTER/CREATE statements unavailable. |
| `20261124104630` — auth identity helper search-path hardening | Security hardening | `auth_role()`, `auth_school_id()`, `auth_student_id()`, and `auth_teacher_id()` currently have `search_path=pg_catalog`. |
| `20261124180657` — explicit deny policies for internal tables | RLS hardening | 89 policies named `internal_service_only_deny_client_roles` currently exist across `public`; the inspected policy definitions deny `anon` and `authenticated` with false USING/WITH CHECK expressions. |
| `20261124195540` — business foundation backfill | Data backfill | Current snapshot: 0 `jd_businesses` rows and 7 `jd_business_memory` rows. The live rows cannot be attributed to this migration without the original SQL/audit record. |
| `20261124195549` — employee assignment attribution backfill | Data backfill | Current snapshot: 0 workforce assignment, employee, and team rows; there are no current records from which to reconstruct the historical UPDATE/INSERT. |
| `20261124195605` — workforce shadow usage backfill | Data backfill | Current snapshot: 0 employee-usage, usage-run, and usage-event rows. Original source unavailable. |
| `20261124195625` — workforce team-budget backfill | Data backfill | Current snapshot: 0 workforce team and team-budget rows. Original source unavailable. |
| `20261124195801` — workforce assignment lifecycle backfill | Data backfill | Current snapshot: 0 workforce assignment-lifecycle rows. Original source unavailable. |
| `20261124195807` — workforce assignment read-RPC hardening backfill | RPC/security hardening | `jd_read_workforce_assignments` and `jd_read_workforce_assignment_lifecycle` currently exist as tenant/role-checked SECURITY DEFINER read RPCs with an empty search path. Exact original migration SQL unavailable. |
| `20261127082045` — pause skill-import completion | Temporary operational control | Current `jd_complete_skill_import` is executable only by `service_role`; its present function body contains no explicit pause guard. The current automation route gates `skills.*` through `JD_SKILLS_ENABLED`, whose configured value cannot be read through the available secret inventory. 20 skill-import rows currently exist. The original temporary pause implementation and its removal/supersession point are not recoverable. |
| `20261127082112` — pause skill-import creation | Temporary operational control | Current `jd_create_skill_import` is executable only by `service_role`; its present function body contains no explicit pause guard. The same runtime feature-flag limitation applies. The original temporary pause implementation and its removal/supersession point are not recoverable. |

The 11 original SQL files must remain classified as **historical source unavailable** until an archived deployment artifact, operator export, or backup containing their exact SQL is found. Do not create executable placeholder migrations or reapply reconstructed statements against production. The catalog observations above are evidence of current state only; they do not prove the exact historical order or row-level changes.

## Edge Function source-parity audit (2026-12-01)

Production lists 20 ACTIVE functions, and the repository contains matching directories for all 20; no missing function names were found. Source retrieval for `jd-billing` and `jd-paystack-webhook` failed repeatedly through the Supabase management API, so their source parity remains unverified.

Direct source comparisons identified five clear drift candidates:

- `jd-connect`: production v22 lacks the repository's Agent200 MCP endpoint/configuration import.
- `scheduled-digest`: deployed source has a double-escaped whitespace expression in Bearer-token parsing; repository source has the correct whitespace expression.
- `send-email-batch`: same double-escaped Bearer-token parsing discrepancy.
- `send-email`: production v14 lacks the repository's optional SES `ReplyTo` support.
- `manage-account`: production v20 lacks the repository's deduplication of standard and preset settings before the `school_settings` upsert.

Three apparent differences are deployment-root import rewrites only (`jd-business-document-worker`, `jd-business-ops-worker`, and `jd-business-monitor-worker`); the deployed paths use `./_shared` where the repository uses `../_shared`. `jd-business-report-share` matches exactly. The `jd-business-platform`, `jd-connect-oauth`, and `jd-business-oauth-callback` payloads are returned as bundled output with inlined shared modules, so a raw text comparison to their source entrypoints is not a valid parity test. Their bundle-level dependency comparison remains a separate verification item.

The three core functions `jd-mcp`, `jd-automation`, and `jd-execution-worker` have exact entrypoint matches and the inspected shared runtime modules also match the repository. The 20 live JWT settings match the intended handler model except that `public-careers` was deployed with `verify_jwt=false` but had no explicit repository config entry; an explicit `[functions.public-careers]` setting has now been added to `supabase/config.toml`.

Secret values are not exposed by the available Supabase management interface. The source-level environment-variable references were inventoried, but presence/value of each project secret must be confirmed in the Supabase dashboard or an authorized secrets inventory. Recent function edge logs showed no 5xx responses in the inspected 24-hour window; this is not a substitute for authenticated smoke tests.

## Deployment discipline

1. Re-fetch production migration history immediately before every release.
2. Compare exact version prefixes, not approximate filenames or migration names alone.
3. Check live objects and dependencies before applying pending SQL.
4. Apply only an explicitly reviewed release set; never push unreviewed SQL blindly.
5. Deploy dependent Edge Functions only after their required database objects exist.
6. Verify the recorded migration versions, function versions, logs, and security/performance advisors after release.

## Nigeria-first Builder NGN billing (2026-12-01)

`20261201120000_jd_builder_ngn_plans.sql` adds NGN currency support to the billing
tables, persists `plan_key`/`period_months` on `jd_billing_payments`, adds the
server-side plan catalogue functions, and replaces `jd_billing_finalize_payment`
with an idempotent version that extends an existing paid period instead of
resetting it. Rollback reference:
`supabase/rollback/20261201120000_jd_builder_ngn_plans.rollback.sql`.

Not applied to production by this branch. Before applying: rehearse it against a
copy of the live schema (it drops and re-adds three currency CHECK constraints
and alters `jd_billing_payments`/`jd_billing_subscriptions`), confirm no NGN rows
exist from an earlier manual test, and obtain explicit release approval.
`PAYSTACK_PLATFORM_PLAN_CODE` is no longer required once this codepath is
deployed — Builder checkout uses fixed-amount one-time NGN transactions.

Tests: `npm run test:billing` and `npm run test:billing-database` (offline,
PGlite; no charges).

### Builder NGN migration rehearsal (2026-12-02)

`20261201120000_jd_builder_ngn_plans.sql` was **rehearsed, then applied to
production on 2026-12-02** through the Supabase connector. Applied state was
verified afterwards: currency CHECKs are `('NGN','USD')` on all three tables,
the new columns exist, both Builder guards exist, the four functions exist and
are service-role only, and the pre-existing USD subscription row is byte
identical (`plan_key=platform_monthly_v1`, `plan_key_v2` NULL, `version` 1).
Note the connector returned no version stamp, so
`supabase_migrations.schema_migrations` has no row for this migration.

The rehearsal below is the pre-flight evidence and still runs in CI.
The organisation has one Supabase project (`thklwiybjuhrjqrrxyid`, production)
and database branching is not provisioned, so no separate development/staging
database exists to apply it to. Instead,
`scripts/test-builder-migration-rehearsal.mjs` reconstructs the deployed schema
shape plus the live billing rows and applies the migration in a single
transaction, then exercises rollback and re-apply:

```
npm run test:billing-migration   # 12 passing
```

Verified against live production read-only on 2026-12-01: the currency CHECKs are
named `jd_billing_*_currency_check` (Postgres derives `<table>_<column>_check`),
so the migration's original constraint names were correct. The migration now
also resolves those constraints **by definition**, so a database built from a
differently-named baseline cannot silently keep a USD-only guard. Current data:
1 subscription (trialing, legacy USD 19), 0 payments, 0 invoices, 1 audit event —
all preserved unchanged by the rehearsal.
