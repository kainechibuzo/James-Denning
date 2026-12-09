# JD Cloud vs Lovable Cloud: features, an open-source model, and the gaps JD can use

Research, 8 December 2026. **Decided 9 December 2026:** JD Cloud starts with business data
(built: see `docs/jd-cloud/README.md`); backends for the apps JD builds come later through
Supabase for Platforms (application drafted in `docs/jd-cloud/supabase-for-platforms-application.md`).
It answers three questions:
what Lovable Cloud offers, what JD already runs for a business ("JD Cloud" today),
and where JD can win. An open-source backend (InsForge) is used as the reference for
what to borrow.

## In short

- **Lovable Cloud is a backend for apps that people build in Lovable.** It is a rented
  Supabase project (database, sign-in, files, functions, jobs, logs) billed in US-dollar
  credits. JD is aimed at a different job: **doing the business's work** (research,
  plans, forecasts, standing assignments) with quotes, approvals and caps.
- **Lovable is moving towards JD's ground.** Chats outside projects (21 Sep), project
  memory (30 Oct) and Automations, recurring work started from a chat (11 Nov), all
  arrived this autumn. JD's lead on "agents that work for you on a schedule, inside a
  budget" is real but will not last on its own.
- **Gaps JD can use now:** naira prices and Paystack billing; spend control you can
  explain (quote, approve, cap, receipt, PDF); a promise that the business owns its
  data; NDPA-ready defaults; and a phone-first, poor-network-tolerant app.
- **Borrow from InsForge (Apache-2.0):** a usage-metered model gateway, a memory API on
  pgvector, an MCP server that lets the business's own coding agents read its backend,
  and forward-only migrations kept in git (JD already does the last one).

## 1. Lovable Cloud: what you get

Lovable calls it the "built-in backend". It runs on Supabase's open-source stack, but
Lovable owns the project.

| Area | What it does |
| --- | --- |
| Database | Tables and record editing, an SQL editor, row-level-security review, daily backups with restore. Since 7 Oct 2026, database changes are written as Drizzle migrations. |
| Users (auth) | Email with password or one-time codes; Google and Apple sign-in; "Sign in with Lovable". Since 7 Dec 2026: CAPTCHA (hCaptcha or Turnstile) enforced by the backend, and new Apple setups need your own Apple keys. |
| Storage | File buckets, private by default, signed links. |
| Realtime | Live updates in the app. |
| Edge functions | Server code for webhooks and background work, with performance monitoring. |
| Jobs | Scheduled tasks and their run history. |
| Secrets | API keys stored for the app (Lovable asks for Stripe or Resend keys when needed). |
| Logs and usage | Searchable logs across functions, database, auth and storage; a 90-day cost view. |
| Emails and forms | Branded email from your domain; form submissions saved and emailed. |
| Payments | Built-in Stripe or Paddle (Pro plan and up); a Paystack connector for businesses that already use Paystack. |
| AI in the app | Chatbots, summaries, image generation and semantic search with no API keys, billed at provider cost. |
| Drafts | Each draft gets its own backend with example data (since 16 Nov 2026). |
| Agent permissions | Each backend action is Always, Ask or Never. Changing the database defaults to Always; changes that break compatibility default to Never. |
| Enterprise | SIEM audit export, workspace policies, organisations, IdP group mapping, admin approval before the backend is switched on, EU inference. |

**Pricing and limits.** One credit balance pays for building, the backend and in-app AI.
Pro is $25 a month for 100 credits; top-ups are $15 per 50. The plan grants monthly Cloud
and AI credits that do not roll over. At zero credits the backend pauses (the site stays
up). The region is fixed at creation: Americas, Europe or Asia-Pacific (single countries
only on Enterprise, on request). Database sizes go from Tiny to X-Large without published
specs, a resize briefly drops the database, and disk only grows.

**Lock-in.** There is no Supabase dashboard, no service-role key and no direct Postgres
connection. The export includes the database and users (with password hashes) but not
stored files, function code, secrets or OAuth settings, and only once a day while the
backend is running. There is no one-click move to your own Supabase project.

**Payments in Nigeria.** The built-in providers are Stripe and Paddle. The Paystack
connector sends each payment through Paystack's checkout: it cannot charge a saved card
(so no one-click renewals or usage-based charges) and cannot send payouts.

## 2. JD today: what JD's backend already runs for a business

"JD Cloud" as proposed (holding each business's data or the apps JD builds) is not
built. This is what the current backend (Supabase project, Edge Functions, Postgres
functions, Vercel front end) already gives every workspace:

| Area | What JD does today | Where |
| --- | --- | --- |
| Workspaces and roles | Multi-tenant workspaces; owner, admin, manager, staff, finance, HR and contractor roles; invites, Google sign-in, password recovery. | `src/App.jsx`, `profiles` |
| Businesses | A portfolio of businesses per workspace, each with its own chats, memory (facts JD remembers) and settings (mode, response style, approvals, tone, brand voice, model). | `jd_businesses`, `src/shell/BusinessWorkspace.jsx` |
| JD chat | Ask, Plan and Execute modes; structured answers; attachments; history, branching and a visual workspace. JD gives the research, plan or draft in its first reply. | `supabase/functions/jd-automation` |
| Specialists | Eight specialists (frontend developer, market research, finance and forecast, security review, product and UX, operations planner, business strategy, quality assurance), each quoted in naira before it starts. | `jd-specialist-*` |
| Hires | Standing assignments on a schedule or "work continuously" through a plan, with a round length, a daily cap, an end date, pause, stop and an automatic pause after three failures. | `jd_specialist_hires` |
| Reports | Every specialist and team run on one page; each report downloads as a PDF. | `src/specialists/` |
| Durable work | A job queue, a worker, a per-minute dispatch tick, cancellation, a run monitor and an approvals centre with idempotent decisions. | `jd-execution-worker`, `jd_execution_jobs` |
| Connectors | JD Connect: remote MCP servers with per-provider grants (read-only by default) and approvals for writes; OAuth and token connectors such as GitHub. | `jd-connect`, `docs/jd-connect-mcp.md` |
| JD as a server | `jd-mcp` lets a signed-in person's own AI tools call JD's tools over MCP (OAuth-protected). | `supabase/functions/jd-mcp` |
| Projects | Initiatives with chat, preview and publish. | `src/shell/ProjectWorkspace.jsx` |
| Operations | Tasks and checklists, hiring pages, document intelligence, monitors, digests and email. | `jd-business-*`, `send-email` |
| Billing | Builder plans paid in naira through Paystack: ₦29,900 for one month up to ₦289,900 for twelve. Specialist time is priced at ₦1,500 an hour (charging is currently off). | `jd-builder-plans.mjs`, `jd-billing` |
| Usage and audit | Token usage per run, audit events, admin dashboard. | `usage.summary`, `jd_audit_events` |
| Apps | A PWA and an Android app (Capacitor). | `public/sw.js`, `capacitor.config.json` |

## 3. Side by side

| | Lovable Cloud | JD today | InsForge (open source) |
| --- | --- | --- | --- |
| Built for | Apps made in Lovable | Running a business's work | Coding agents building apps |
| Database, auth, files | Yes (rented Supabase) | Yes, for JD's own product; not offered to businesses | Yes, self-host or cloud |
| Agents that do the work | Automations from chats (new) | Specialists, hires, teams, approvals | No |
| Spend control | Credits; backend pauses at zero | Quote, approve, cap per round and day, end date, receipts | Usage tracking per project |
| Currency | US dollars | Naira | US dollars (cloud) |
| Local payments | Paystack connector (checkout only) | Paystack billing built in | None |
| African region | No (Americas, Europe, APAC) | No (Supabase has 17 regions, none in Africa) | Wherever you self-host |
| Export / own your data | Partial; no direct database access | Not offered yet | Full (Apache-2.0) |
| Agent access to the backend | Lovable's own agent only | JD Connect (client) and jd-mcp (server) | MCP server and CLI for any agent |
| Model gateway | Lovable AI (no keys) | OpenRouter (Gemini 3.1 Flash Lite default) | OpenAI-compatible gateway via OpenRouter, metered per project |

## 4. Open-source inspiration

- **InsForge** (Apache-2.0) is the closest open-source match to "Lovable Cloud for
  agents": Postgres with pgvector, auth, S3-compatible storage, Deno edge functions,
  site deploys and an OpenAI-compatible model gateway, driven by an MCP server or CLI
  so an agent can read schemas, function metadata and logs, run migrations and debug
  what it built. It also has a memory API on pgvector. Self-hosting is one Docker
  Compose stack, several projects per host.
- **Dyad** (Apache-2.0, with a source-available pro folder) is a local app builder. The
  user connects their own Supabase or Neon project, so the database is always theirs;
  its built-in instructions require row-level security on every table, and it checks
  for injection and auth gaps before publishing.
- **Appwrite** offers messaging across email, SMS and push providers, hosting (Sites),
  and a migration path between its cloud and self-hosted instances without code changes.
- **Supabase self-hosted** is the same stack Lovable rents, and JD already runs on
  Supabase.

What JD can borrow, smallest first:

1. **A metered model gateway per business** (InsForge). JD already routes through
   OpenRouter; recording tokens and naira cost per business, per specialist and per
   hire would turn the usage page into a bill people can check, and make charging safe
   to switch on.
2. **Memory with search** (InsForge memory API). Business memory is a list of facts
   today. pgvector recall would let specialists find the relevant facts and earlier
   reports instead of the latest few.
3. **An MCP view of the business for its own agents** (InsForge). Extend `jd-mcp` so a
   business's developer, or Cursor or Claude Code, can read its reports, runs and data
   with read-only scopes. Lovable does not expose its backend this way.
4. **"Your data is yours"** (Dyad). Make export complete (data, files, reports) and,
   when JD Cloud exists, let a business claim its project into its own Supabase
   organisation (Supabase for Platforms supports a claim flow; Bolt already offers it).
5. **Messaging that reaches Nigerian customers** (Appwrite's model). Reports and
   approvals delivered by WhatsApp and SMS, not only email.

## 5. Gaps JD can exploit

1. **Work, not infrastructure.** Lovable sells a place to run an app; JD sells finished
   work. Lead with the specialist that researches the market, the hire that keeps a
   competitor watch every six hours, and the PDF on the owner's phone. Lovable's
   Automations (11 Nov 2026) show they are coming; JD's quotes, caps and receipts are
   the difference to protect.
2. **Naira end to end.** Lovable credits are in dollars ($25 a month, $15 per 50
   credits), and naira cards can carry foreign-transaction fees and dollar limits.
   JD already sells Builder plans in naira through Paystack. Next: naira credit top-ups
   for specialist time, and Paystack saved-card renewals and usage charges, which the
   Lovable Paystack connector cannot do.
3. **Spend you can explain.** Lovable's single credit balance pays for building, the
   backend and in-app AI, and the backend pauses when it runs out. JD already shows a
   quote before work, approves once with a cap, limits each day, stops at an end date
   and pauses after repeated failures. Make the cost of every run visible and
   downloadable next to its report.
4. **NDPA-ready by default.** Neither Lovable Cloud nor Supabase offers an African
   region. JD can ship the paperwork Nigerian businesses need (DPIA drafts, records of
   cross-border transfers, data-subject request handling; the specialist brief rules
   already cover the NDPA and GAID) and, later, an African-hosted option for larger
   customers. Region choice is a location control, not compliance on its own.
5. **Ownership.** Lovable gives no direct database access and a partial export. If JD
   Cloud holds business data, a full export and a "move it to your own Supabase" claim
   path from day one is a strong selling point.
6. **Phone first, weak networks.** JD is a PWA and an Android app, and most owners
   will use it on a phone over mobile data. The fix in this pull request (lists that
   never load for good) is part of being dependable on those networks. Offline drafts
   and WhatsApp delivery of reports and approvals would widen the gap; neither is part
   of Lovable Cloud's built-in features.

## 6. Suggested next steps (still research until you decide)

1. Switch on per-business usage and naira cost per run (gap 3), then charging.
2. Naira top-ups for specialist time on Paystack, with saved-card renewals (gap 2).
3. Decide the three open JD Cloud questions: business data first or apps JD builds
   (recommendation: data first); pricing (allowance inside Builder plans plus naira
   top-ups); and whether to apply to Supabase for Platforms (needed to create and hand
   over projects per business).
4. If JD Cloud goes ahead: full export and the claim path from the first release.

## Sources

- Lovable docs, built-in backend: https://docs.lovable.dev/features/cloud
- Lovable docs, payments: https://docs.lovable.dev/features/payments
- Lovable docs, Paystack connector: https://docs.lovable.dev/integrations/paystack
- Lovable plans and 2026 milestones: https://nhimg.org/lovable-guide
- Lovable auth changes on 7 Dec 2026: https://dev.to/eric_culus/lovables-sign-in-with-apple-now-needs-your-own-apple-keys-g67
- InsForge repository: https://github.com/InsForge/insforge
- InsForge pricing and features: https://www.myaiexp.com/en/items/ai-ecosystem/insforge
- Dyad and Supabase: https://supabase.com/partners/catalog/dyad and https://www.dyad.sh/blog/base44-vs-lovable
- Open-source app builders compared: https://www.empyre.dev/articles/open-source-lovable-alternatives
- Appwrite self-hosting: https://appwrite.io/docs/advanced/self-hosting
- Supabase regions: https://supabase.com/docs/guides/platform/regions
- JD repository: files named in section 2.
