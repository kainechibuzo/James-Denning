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
| Your own tables | Tables you design (orders, stock, suppliers, deliveries…), as many as the business's plan holds. Columns can be text, long text, number, date, email, phone, web address, a choice from a list, or yes/no. |
| Import and export | Import CSV, export any table as CSV, or export everything (all tables, all rows and the opt-out list) as one JSON file. The business can take its data with it at any time. |
| Opt-outs | An opt-out list per business. Opting out sticks: an import or an edit cannot opt someone back in. Only a deliberate "They asked to hear from us again" removes an address. |
| Usage | Rows used against the allowance, tables, live web searches in the last 24 hours, outreach emails in the last 30 days, and the number of opt-outs. |
| Agents | JD reads and writes the same data. In a business chat, JD can read a table (`get_business_cloud_data`) and save rows such as prospects (`create_business_cloud_rows`). The Outreach agent's prospects can be saved to Contacts, and its emails go only to people who have not opted out. |
| Your own AI tools | The same two tools are published by JD's MCP server (`jd-mcp`, OAuth-protected) as `jd_native_get_business_cloud_data` and `jd_native_create_business_cloud_rows`, so a business's own Claude, ChatGPT or Cursor can read and update its JD Cloud data with the signed-in person's permissions. |

**Who can use it:** workspace owners, admins and managers.

**Plans per business** (you chose monthly plans on 11 December 2026). Table counts include
Contacts:

| Plan | Price | Tables | Rows |
| --- | --- | --- | --- |
| Free | ₦0 | 5 | 1,000 |
| Growth | ₦5,000 a month | 20 | 10,000 |
| Scale | ₦15,000 a month | 50 | 100,000 |

**Fixed limits on every plan:**
- 40 columns per table;
- 8 KB per row;
- 500 rows per save (imports are chunked automatically).

**Getting a bigger plan** works like specialist time: a quote, then one tap on Approve.
- **Where quotes come from:**
  - JD prepares one in the chat (`quote_jd_cloud_plan`) when a business needs more room or the
    owner asks;
  - the Cloud panel shows the plan and offers the next plan up, prominently once the business is
    at its limit.
- **Who can do what:** owners, admins and managers can ask for a quote; only owners and admins
  approve or decline it.
- **Expiry:** a quote holds for 7 days, and a new quote replaces an open one.
- **Checks on approval:** the database checks again that the business's data fits the plan and
  that the price list has not changed.
- **Going back to Free:** an owner or admin can switch back to Free from the Cloud panel. It works
  only when the data fits, and nothing is deleted.

**Charging:** charging is off, like specialist time. Approved plans are recorded as "not charged"
until charging is switched on. Businesses that existed before the plans keep their data; a
business over the Free limits keeps everything and cannot add more until it moves to a bigger
plan.

## How it is built

- **Database**: migration `20261209102000_jd_cloud_business_data.sql`. It adds:
  - the tables `jd_cloud_tables`, `jd_cloud_rows` (each row is a JSON object checked against its table's columns), `jd_cloud_suppressions` and `jd_outreach_batches`;
  - the `jd_cloud_*` and `jd_outreach_batch_*` functions.
- **Server**: `cloud.*` and `outreach.*` actions in `jd-automation`, handled by `supabase/functions/_shared/jd-cloud-service.ts`.
- **App**: `src/cloud/` (the Cloud screen, CSV, calls) and `src/outreach/` (the Outreach kit and the send dialog).
- **Live search allowance**: migration `20261209101000_jd_agent_web_search.sql`, used by `supabase/functions/_shared/jd-agent-web-search.mjs`.
- **Plans**:
  - migration `20261211100000_jd_cloud_plans_and_launch.sql`:
    - the price list `jd_cloud_plan_catalogue()`;
    - `jd_cloud_plan_quotes` and `jd_cloud_business_plans`;
    - `jd_cloud_plan_quote`, `_decide` and `_cancel`;
    - the limits in `jd_cloud_table_save` and `jd_cloud_rows_save` now come from the plan;
  - `supabase/functions/_shared/jd-cloud-plans.mjs` is the same price list for the server and the
    app;
  - `src/cloud/CloudPlan.jsx` and `src/cloud/CloudPlanQuote.jsx`.
- **Company builder**: JD sets up a new business's tables. See [`../company-builder.md`](../company-builder.md).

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
2. **Charging the plans**: Paystack billing for Growth and Scale once charging is switched on.
   The approved plans and the usage figures above are what it will bill.
3. **Backends for apps JD builds**: a Supabase project per app through Supabase for
   Platforms, with a claim flow so an owner can move the project into their own Supabase
   organisation. This needs Supabase's approval first; the application is drafted in
   [`supabase-for-platforms-application.md`](./supabase-for-platforms-application.md).

## Going live

**The plans (11 December 2026):**
1. Apply `20261211100000_jd_cloud_plans_and_launch.sql`, with your approval, after merge.
2. Run **JD Production Functions Direct Release**.

Until both are done, the Cloud panel shows no plan, and the old limits (20 tables, 10,000 rows)
still apply.

**The first release** (9 December 2026). The steps in order:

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
