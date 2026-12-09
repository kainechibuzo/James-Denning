# Supabase for Platforms: application draft (JD Cloud phase 3)

Drafted 9 December 2026 for **JD Cloud phase 3: backends for the apps JD builds**. Nothing
here has been submitted. Review the answers, adjust anything marked *(confirm)*, then send
them through Supabase's "Contact us" form for Supabase for Platforms
(supabase.com/solutions/ai-builders).

## What Supabase for Platforms gives us, and what needs approval

From Supabase's documentation, as of December 2026:

| Feature | Available | Notes |
| --- | --- | --- |
| Create projects through the Management API (`POST /v1/projects`), smart region selection (`americas`, `emea`, `apac`), health checks | To any organisation now | Every project is billed as a normal Supabase project: Micro compute, about $10 a month each on Pro. |
| Configure auth, Data API, storage, realtime and edge functions; deploy functions through the API; API keys; branching | To any organisation now | |
| Platform Kit (an embeddable mini dashboard) | Now | |
| **Nano instances that scale to zero** | Approval needed | This is what makes one project per app affordable: idle apps cost almost nothing. |
| **Migrations API** and **restore points** | Approval needed | Lets JD change an app's schema safely and roll back. |
| **Claim flow** (`GET /v1/oauth/authorize/project-claim`) | Approval needed | Lets an owner move an app's project into their own Supabase organisation while JD keeps OAuth access to help. |

So JD can start building with ordinary Micro projects. The approval is what makes the
economics and the ownership promise work.

## Answers for the form

**Company:** James Denning (JD), an AI operations platform for Nigerian small and
medium-sized businesses. Web app, installable PWA and Android app. *(confirm the legal entity name)*

**What we build:** JD runs a business's work with AI agents: research, planning, outreach,
specialists on standing assignments, all quoted and approved in naira. JD also builds
software for its businesses: websites and small apps (booking pages, order trackers,
customer portals). Those apps need a real backend: database, sign-in, file storage and
functions.

**Why Supabase for Platforms:** each app JD builds should get its own Supabase project,
owned by JD's organisation while the business is on JD, with a one-click claim into the
business's own Supabase organisation whenever they want full control. We already run JD
itself on Supabase (project `thklwiybjuhrjqrrxyid`: Postgres, Auth, Edge Functions,
pg_cron, pgmq).

**Expected volume:** *(confirm)*
- First 6 months: 50 to 200 app projects.
- First year: up to 1,000 app projects.
- Most apps are small, with tens to a few thousand end users, and idle for much of the day.
  This is why Nano scale-to-zero matters.

**Regions:** EMEA by default (closest to Nigeria; there is no African region), using smart
region selection.

**Features requested:**
- Nano instances with scale to zero;
- the Migrations API;
- restore points;
- the claim flow.

**How we will use them:**
1. A business asks JD for an app. JD creates a Supabase project through the Management API,
   in JD's central organisation.
2. JD writes the schema as migrations through the Migrations API, with a restore point
   before each change. Row-level security is on every table by default.
3. The app's Supabase URL and publishable key go into the app JD deploys. The secret key
   stays on JD's server.
4. The owner sees their app's data in JD (Platform Kit), next to the business data JD
   Cloud already holds.
5. At any time the owner can claim the project into their own Supabase organisation. JD
   keeps OAuth access to keep helping.

**Billing to our customers:** JD sells plans in naira through Paystack. App backends would
come from a monthly allowance inside the Builder plans, with naira top-ups. JD pays
Supabase.

**Security and data protection:**
- RLS is on every table.
- Secret keys never reach browsers.
- Projects are created per app, with no shared tenancy between businesses' apps.
- We follow the Nigeria Data Protection Act 2023 and the GAID 2025, including recording
  the basis for cross-border transfers.

**Contact:** *(your name, email and phone)*

## The technical plan once approved

1. **Provisioning service:** a server-side `apps.backend.create` action that:
   - creates the project (Nano, smart region `emea`);
   - stores its reference and an encrypted database password;
   - polls health until services are `ACTIVE_HEALTHY`.
2. **Migrations:** JD writes forward-only migrations per app, with a restore point before
   each change.
3. **Ownership:**
   - a **Claim my app's backend** button that starts the claim flow;
   - JD's records mark the project as claimed and keep OAuth access for help;
   - full export is always available before and after a claim.
4. **Billing:**
   - a per-business count of app projects and their compute hours, in the JD Cloud usage
     panel;
   - charged in naira once charging is switched on.
5. **Limits:**
   - a cap on projects per business;
   - pausing idle apps (Nano does this itself).

Until approval, the safe path is to keep app data in JD Cloud tables (phase 1). Any app
JD builds before then can read and write a business's JD Cloud data through
`jd-automation`, and move to its own project later.
