# Reviewed JD backend compatibility release

This is a release procedure, **not authorisation to deploy**. No environment, credential, approval variable or staging fixture is provisioned by merging the code. The intended first release carries the capability fixes while preserving the shipping legacy assignment contract. It does not enable checked assignment or checked cancellation, or apply the retry/cancellation migrations. Both cancellation source gates must also remain `legacy`; the planner rejects early switches. The [atomic cancellation candidate procedure](JD_CANCELLATION_RELEASE.md) describes the separate staging evidence and reviewed release-plan change required before activation.

## 1. Why this exists

The frontend currently sends `operations.task.assign`. The checked-only backend added earlier rejects that action with 409, so deploying it unchanged would break the shipping UI. `jd-task-assignment-release.mjs` now makes the server's release choice explicit:

| Backend mode | Legacy request | Checked request | Exact task read |
|---|---|---|---|
| `legacy` (shipping) | Existing scoped, nontransactional update | Rejected before database access | Role/tenant-scoped read |
| `checked` (testable, not enabled) | Rejected; never upgraded with a freshly read version | Existing service-only CAS/audit RPC | Role/tenant-scoped read |
| invalid | Denied | Denied | Denied |

The choice is a reviewed source constant, not an HTTP field, environment guess or error-triggered fallback. Both shipping constants must remain `legacy` for this release path. The compatibility handler retains owner/admin/manager authority, task and assignee tenant filters and the existing eligible assignee roles. It reports `auditRecorded: false`; **legacy assignment still lacks transactional eligibility checks, compare-and-swap and a transactional audit record.** Cross-request races remain a reason to finish the separately staged checked-assignment release. Task auto-assignment is unchanged.

## 2. What the workflow can and cannot do

`.github/workflows/deploy.yml` is manual-only, master-only, source-SHA pinned and serialized without cancellation. Its default is **prepare an artifact, do not deploy**. It has no `db push --include-all`, no `--no-verify-jwt`, no `JD_SECRETS_JSON`, no generic deploy-all command and no post-deploy worker invocation. The dormant obsolete `deploy.yml.` duplicate was removed to avoid accidental activation.

Migrations are an explicit per-dispatch opt-in: behind all of the reviewed-SHA gates above, `apply_migrations: true` runs a `supabase db push --dry-run` preview and then applies the reviewed `supabase/migrations` manifest with `--skip-vault`, against the same project ref. It requires `SUPABASE_DB_PASSWORD` (and the existing `SUPABASE_ACCESS_TOKEN`) in the release environment. The merge-to-master inspection workflow does not dispatch releases or apply migrations; it only identifies a candidate function profile. A missing `SUPABASE_DB_PASSWORD` logs a loud warning and **skips the push without failing the release** — function releases are never blocked by database credentials; a failed push, however, must never be auto-retried: review the partial state in `supabase_migrations.schema_migrations` first. The release summary records the apply outcome (`applied` / `skipped-missing-db-password` / `not-selected`). While the password is unset, the database is kept current through the Supabase connection at merge time; merged master must not drift.

The database-side dispatch heartbeat (migration `20261125120000_jd_dispatch_tick`) keeps retries dispatching from inside Postgres when GitHub's scheduler cron skips ticks. It reads the worker secret from Supabase Vault (`jd_worker_secret`) and stays a documented no-op until that secret is inserted; the GitHub dispatcher cron remains enabled as defence in depth.

The workflow now supports two explicit, mutually exclusive function profiles. It never deploys all 20 functions:

**Core runtime profile (3 functions)** — only for reviewed changes to the core agent runtime:
- `jd-automation` — user JWT required at the gateway; internal actor/profile checks remain.
- `jd-execution-worker` — its dedicated server-side secret validation remains; no dispatcher invocation is performed by this workflow.
- `jd-mcp` — its existing OAuth/user authentication remains.

**Parity repair profile (5 functions)** — only for the five confirmed deployed-source drift candidates:
- `jd-connect` — Agent200 MCP endpoint/configuration support; gateway JWT remains disabled because the handler verifies user JWTs and service-role calls itself.
- `scheduled-digest` — fixes the deployed Bearer-token whitespace parsing discrepancy; gateway JWT remains enabled.
- `send-email` — adds the repository's optional SES `ReplyTo` support; gateway JWT remains enabled.
- `send-email-batch` — fixes the deployed Bearer-token whitespace parsing discrepancy; gateway JWT remains enabled.
- `manage-account` — deduplicates standard and preset settings before the `school_settings` upsert; gateway JWT remains disabled because public registration and authenticated admin actions are handled inside the function.

The parity profile is allowlisted to exactly those five names. Its generated config explicitly preserves the live JWT values: `jd-connect=false`, `scheduled-digest=true`, `send-email=true`, `send-email-batch=true`, and `manage-account=false`. The core profile retains its original three names and JWT settings. Shared `.ts` and `.mjs` helpers are copied, excluding test files; the worker's nested `./_shared` layout is included only for the core profile. The generated config has a local project label and no production project binding, migrations or auth configuration. Every source file is hashed. Source/manifest mismatch, unexpected files, symlinks, early mode switches and JWT-setting drift stop packaging/verification.

The merge-to-master workflow only identifies whether a PR changed exactly one allowlisted entrypoint family. It never dispatches a deployment or applies migrations: production normally requires independently recorded staging acceptance. A separately gated `direct_production: true` exception is available only for the exact five-function `parity` profile, only against the production project, and only with a distinct confirmation phrase plus the production GitHub environment's independent reviewer approval. It does not apply to the core profile or migrations. If neither or both function groups changed, the inspection reports no unambiguous profile. This audit PR changes neither profile's entrypoint files, so merging it must not redeploy the three already-matching core functions.

**This is a source artifact, not a compiled runtime bundle.** The repository `deno.lock` is included in each artifact to pin the dependency graph used by Deno, but staging must still verify actual resolution and deployed function metadata/code hashes. The pinned deployment CLI is 3.2.0. The Edge Bundle Validation workflow refreshes remote ESM lock hashes on PRs and then performs frozen dependency resolution and type-checks all eight core/parity release candidates. The core-only bundle generated by that validation workflow is for CI evidence; the protected release planner generates the selected three- or five-function artifact. Do not treat a source SHA alone as proof that the deployed runtime has identical dependencies.

## 3. Independent approvals and environment setup

A maintainer must create and review the GitHub environment `supabase-production` for direct-production releases. The staged path additionally requires `supabase-staging`. Configure required independent reviewers, prevent self-review where supported, restrict deployments to `master`, and limit who can edit environment variables/secrets. An environment name alone does not prove protections exist. Missing approval variables fail closed even if GitHub creates an unprotected empty environment automatically. Direct production depends on the production environment's required-reviewer protection being configured; verify that setting in GitHub before using the exception.

Set environment-scoped variables through an authorised maintainer, **not through the agent's test run**:

| Variable | Requirement |
|---|---|
| `JD_BACKEND_PROJECT_REF` | The actual target project ref. Production must be `thklwiybjuhrjqrrxyid`. |
| `JD_STAGING_PROJECT_REF` | Staged path only: independently verified genuinely isolated staging ref. Required to match the target for staging; known production/legacy refs are forbidden. An unrelated project is not staging. |
| `JD_BACKEND_RELEASE_APPROVED_SHA` | Full lowercase 40-character commit SHA approved for this environment. Must equal the checked-out dispatch commit. |
| `JD_BACKEND_APPROVAL_REFERENCE` | HTTPS issue/PR/review comment URL in `kainechibuzo/James-Denning`, containing the independent review and evidence. The script validates URL shape only, not its contents or the reviewer's independence. |
| `JD_BACKEND_STAGING_VERIFIED_SHA` | Staged production path only: same exact SHA independently accepted in isolated staging. No automatic setter exists; direct-production parity mode does not use it. |

Supply `SUPABASE_ACCESS_TOKEN` only as an environment secret with appropriate project permissions. Never put credentials in chat, Git, workflow inputs or evidence. The preparation script does not read this secret; the workflow exposes it only to the optional deploy step. No database password is used.

The variables are operator attestations, not cryptographic proof or live acceptance. Anyone who can change both source and approvals could undermine them; repository/environment governance and independent review are required. No workflow run here establishes those external protections.

## 4. Staging procedure

1. Review the exact source commit and require its PR/post-merge CI, including `test:backend-release`, task, execution, capability and browser tests. Inspect the full diff from the currently deployed functions, not just the newest PR: earlier merged backend changes may also be undeployed.
2. Establish a separate Supabase staging project, synthetic two-tenant accounts/records and staging-only integrations. Do not repurpose a production tenant or an unrelated project. Reconcile schema history deliberately; this workflow never pushes SQL.
3. Approve that exact master commit for staging and set the variables above. Dispatch **Supabase Deploy** on master with matching `release_sha`, the intended `release_profile` (`parity` for the five source-drift repairs), `release_stage=staging`, confirmation `deploy-reviewed-jd-backend`, and `deploy_functions=false`.
4. Review the uploaded source manifest/artifact. Ensure the database contains the existing RPC/schema dependencies. The artifact includes the gated checked handler, but must not invoke the undeployed checked RPC in legacy mode.
5. After independent approval, dispatch the same commit with `deploy_functions=true`. If master has changed, the expected-SHA check refuses an old SHA against a newer checkout; review the new commit instead. This workflow does not silently deploy a moving branch or check out an arbitrary input revision.
6. Verify in staging with actual authenticated users: legacy manual/auto assignment; list read-back; denied roles; cross-tenant task/member attempts; malformed/spoofed inputs; uncertain responses; capability inventory and actual safe reads; requested internal task/memory persistence; preview-only outputs; approval requests versus execution; and consistent chat/worker/MCP behaviour. Do not use a real hire, publication, payment or legal commitment as a test.
7. Retain expected/actual results, source and deployed hashes/versions, JWT/RLS checks, record IDs, audit limitations, browser evidence, dependency resolution, reviewer and timestamps in restricted evidence where appropriate. A successful CLI deploy or synthetic test is not this acceptance.

### Direct production parity repair (staging intentionally skipped)

Use this exception only when the operator has explicitly chosen production-only repair and accepts the additional risk of deploying without a staging rehearsal. It is restricted in code to `release_profile=parity`, `release_stage=production`, and the production project ref `thklwiybjuhrjqrrxyid`. The core profile remains on the staged path. The GitHub `supabase-production` environment must have independently configured required reviewers, restricted `master` deployments, and the correct `SUPABASE_ACCESS_TOKEN` secret; the workflow environment approval is mandatory even when direct mode is selected. The operator must independently review the exact commit and set `JD_BACKEND_RELEASE_APPROVED_SHA` to that full SHA and `JD_BACKEND_APPROVAL_REFERENCE` to the review/evidence URL. The separate workflow confirmation must be exactly `deploy-reviewed-jd-backend-direct-production`. Dispatch with `direct_production=true`, `release_profile=parity`, `release_stage=production`, exact `release_sha`, `deploy_functions=false` for artifact-only preparation, and `apply_migrations=false`. Review the artifact and plan before a second approved dispatch with `deploy_functions=true`. Do not set `staging_verified_sha`; it is intentionally not used by this path.

The direct path does not make production safe by assertion: no rehearsal, synthetic tenant testing or staging runtime proof occurs. Before deployment, inspect the full diff against deployed code, confirm the production database already contains every dependency, retain prior deployed versions/hashes for recovery, and confirm no in-flight operational impact. After deployment, verify each of the five function versions and source/dependency hashes, then run bounded authenticated smoke tests for Agent200 MCP, digest authorization, SES ReplyTo behaviour, batch email authorization, and account settings deduplication. Check logs and error rates. If any function fails, the sequential deployment stops; record exactly which functions changed and do not retry blindly. There is no automatic rollback. Never enable migrations as part of this direct parity release.

The direct-production switch is an explicit release-mode approval, not an unattended default. The workflow remains manual-only and source-SHA pinned. No production release is authorised by this document.

## 5. Partial deployment, rollback and checked-mode transition

The selected profile's CLI deploys are sequential, **not atomic** (three functions for `core`, five for `parity`). On failure, the workflow stops; it does not retry in a weaker mode or automatically roll back. Record exactly which functions changed, avoid further unrelated changes, and have the release owner assess in-flight workers and client compatibility. Retain the prior known-good function source/dependency artifact and deployed metadata *before* releasing. Artifacts expire after 30 days in the default workflow; archive approved recovery evidence in the organisation's protected release storage.

This workflow is not a general rollback engine: it requires the exact current master SHA and legacy mode. A rollback requires a separately reviewed procedure/artifact and explicit authorisation; never change JWT settings, run broad migrations or invoke workers as a workaround. Restoring legacy behaviour after a future checked-mode rollout would reduce guarantees and must not be an automatic fallback.

The atomic assignment migration and retry-integrity migration remain separate staging/release gates. Enabling checked assignment requires schema validation, multi-session concurrency/audit testing, coordinated server/frontend activation and old-client handling. The legacy-only release planner intentionally refuses that mode until its own contract is deliberately updated and reviewed.
