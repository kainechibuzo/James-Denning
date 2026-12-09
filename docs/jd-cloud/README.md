# JD Cloud

JD Cloud is where a business keeps its own data inside JD. You chose (9 December 2026)
**business data now, backends for the apps JD builds later**. This page covers the first
release and the plan after it.

## What the first release does

Each business gets a data space of its own. Open a business, then tap **Cloud** in its
header.

| Part | What it does |
| --- | --- |
| Contacts | A built-in table of people and organisations: name, email, phone, organisation, role, website, city, status (new, contacted, replied, customer, opted out), lawful basis (consent, legitimate interest, existing customer, not recorded), source, tags, notes, last contacted. |
| Your own tables | Up to 19 more tables you design (orders, stock, suppliers, deliveries…). Columns can be text, long text, number, date, email, phone, web address, a choice from a list, or yes/no. |
| Import and export | Import CSV, export any table as CSV, or export everything (all tables, all rows and the opt-out list) as one JSON file. The business can take its data with it at any time. |
| Opt-outs | An opt-out list per business. Opting out sticks: an import or an edit cannot opt someone back in. Only a deliberate "They asked to hear from us again" removes an address. |
| Usage | Rows used against the allowance, tables, live web searches in the last 24 hours, outreach emails in the last 30 days, and the number of opt-outs. |
| Agents | JD reads and writes the same data. In a business chat, JD can read a table (`get_business_cloud_data`) and save rows such as prospects (`create_business_cloud_rows`). The Outreach agent's prospects can be saved to Contacts, and its emails go only to people who have not opted out. |
| Your own AI tools | The same two tools are published by JD's MCP server (`jd-mcp`, OAuth-protected) as `jd_native_get_business_cloud_data` and `jd_native_create_business_cloud_rows`, so a business's own Claude, ChatGPT or Cursor can read and update its JD Cloud data with the signed-in person's permissions. |

**Who can use it:** workspace owners, admins and managers.

**Beta limits per business:**
- 20 tables;
- 40 columns per table;
- 10,000 rows;
- 8 KB per row;
- 500 rows per save (imports are chunked automatically).

**Charging:** charging is off, like specialist time. The usage figures are what a future naira
allowance would count.

## How it is built

- **Database**: migration `20261209102000_jd_cloud_business_data.sql`. It adds:
  - the tables `jd_cloud_tables`, `jd_cloud_rows` (each row is a JSON object checked against its table's columns), `jd_cloud_suppressions` and `jd_outreach_batches`;
  - the `jd_cloud_*` and `jd_outreach_batch_*` functions.
- **Server**: `cloud.*` and `outreach.*` actions in `jd-automation`, handled by `supabase/functions/_shared/jd-cloud-service.ts`.
- **App**: `src/cloud/` (the Cloud screen, CSV, calls) and `src/outreach/` (the Outreach kit and the send dialog).
- **Live search allowance**: migration `20261209101000_jd_agent_web_search.sql`, used by `supabase/functions/_shared/jd-agent-web-search.mjs`.

Every rule that matters is enforced in the database, so no client can skip it:
- who may act;
- that a business only reaches its own data;
- value checks by column type;
- contact de-duplication by email or phone;
- sticky opt-outs;
- the limits.

Browsers cannot call the functions or read the tables. Only the server (service role)
can, on behalf of the signed-in person.

## Data location and the NDPA

JD Cloud data lives in JD's existing Supabase project in `eu-west-1` (Ireland), with JD's
other data. Supabase has no African region. That makes this a cross-border transfer under
the Nigeria Data Protection Act 2023 (sections 41 to 43, GAID 2025 Schedule 5). Each
business should record the basis for it in its privacy notice; Contacts keeps a lawful-basis
field per person for this. Region choice is a location control, not compliance on its own.

## Next phases

1. **Files and forms** (next): file storage per business (private buckets, signed links)
   and simple forms whose answers land in a table.
2. **Naira allowance**: an allowance inside the Builder plans plus naira top-ups through
   Paystack once charging is switched on. The usage figures above are the meter.
3. **Backends for apps JD builds**: a Supabase project per app through Supabase for
   Platforms, with a claim flow so an owner can move the project into their own Supabase
   organisation. This needs Supabase's approval first; the application is drafted in
   [`supabase-for-platforms-application.md`](./supabase-for-platforms-application.md).

## Going live

The steps in order:

1. **Database:** apply the three December 9 migrations (with your approval, after merge).
   They are:
   - `20261209100000_jd_outreach_specialist_role.sql`
   - `20261209101000_jd_agent_web_search.sql`
   - `20261209102000_jd_cloud_business_data.sql`
2. **Server:** run **JD Production Functions Direct Release** (Actions → Run workflow) so
   jd-automation, the worker and jd-mcp carry the new code.
3. **Live search:** add the `SERPAPI_API_KEY` Edge Function secret. See
   [`../outreach-and-search.md`](../outreach-and-search.md).
4. **The app** goes live through Vercel on merge.

The rollbacks are in `supabase/migration_rollbacks/`. The JD Cloud rollback refuses to run
while any business data exists.
