# JD production Edge Function catch-up

## Purpose

`.github/workflows/deploy.yml` is now a one-button, manual-only production catch-up workflow. Select **master** in GitHub Actions and run **Supabase Deploy**. There are no profile, project, SHA, confirmation, migration or function-list inputs.

The workflow checks out the exact commit selected by GitHub Actions, targets the fixed production project `thklwiybjuhrjqrrxyid`, downloads deployed Edge Function source, compares each repository function with its deployed source, and deploys only missing or source-outdated functions. Deployment is sequential. It downloads production source again afterward and fails if any comparable function remains out of sync.

## Safety boundaries

- Manual dispatch only, and only when the selected ref is `master`.
- The production project ref is hardcoded and checked: `thklwiybjuhrjqrrxyid`.
- Uses the existing `SUPABASE_ACCESS_TOKEN` secret. If it is unavailable, the workflow stops before changing functions.
- Uses the pinned Supabase CLI version 3.2.0 and the supported `functions download` / `functions deploy` commands.
- Preserves the repository's explicit `verify_jwt` setting for every deployed function. Missing JWT configuration causes a hard failure.
- Deploys one function at a time and stops at the first deployment failure.
- Does not apply database migrations, delete remote-only functions, prune, invoke workers, change secrets, or change database configuration.
- Does not deploy a function that is already source-matched.
- A partial deployment is possible if a later function fails. The workflow attempts a fresh source comparison afterward and retains the exact partial-state report in the Actions summary.

## Source comparison

The planner starts at each repository function's `index.ts`, follows relative imports, and compares those source files against the downloaded deployed function package. It normalizes the known repository-to-deployment shared-module path rewrite from `../_shared/` to `./_shared/`.

Functions absent from production are marked missing and deployed. Functions present in production but with changed source are deployed. Functions that exist remotely but no longer exist in the repository are reported as remote-only and are never deleted.

Three handlers were previously returned by the platform source inspection only as bundled/inlined output: `jd-business-platform`, `jd-connect-oauth`, and `jd-business-oauth-callback`. If their downloaded source cannot be compared to repository source because of that packaging difference, the planner reports them as **unverified** and does not redeploy them merely because the source representation differs. This avoids turning a packaging mismatch into an unnecessary production deployment. They require a separate source-parity investigation.

The comparison covers deployed source files and their relative-import dependency closure. The platform download does not provide the deployed `deno.lock` as a comparable source file, so dependency-lock parity is not independently proven by this workflow. A successful source comparison is not a substitute for runtime acceptance testing.

## Run procedure

1. Open the repository's GitHub Actions page.
2. Select **Supabase Deploy**.
3. Select branch **master** and run the workflow. No other inputs are required.
4. Review the job log and final summary. The summary reports missing, outdated, up-to-date, unverified and remote-only functions.
5. If the job fails during deployment, inspect the post-deployment report before any retry. Do not assume the release was atomic.

## Verification and recovery

The workflow verifies catch-up by downloading production source again and rerunning the same comparison. A remaining comparable difference fails the job. This proves source-level alignment for comparable functions, not that every function's business behaviour, external integration or secrets are healthy.

Deployment is sequential, not atomic, and there is no automatic rollback. If a deployment fails, record exactly which function calls completed and use the post-deployment report to identify remaining differences. Do not blindly rerun if a deployment outcome is uncertain. Use a separately reviewed recovery procedure if restoration is required.

No database migration is part of this workflow. Schema changes remain subject to their own reviewed migration process.
