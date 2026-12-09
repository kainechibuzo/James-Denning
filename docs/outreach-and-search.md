# Outreach agent, email through an email MCP, and live web search

Added 9 December 2026. Covers the **Outreach & Distribution Agent** (the ninth specialist),
sending outreach email through the business's own email MCP connection, one-tap sharing to
other channels, and live Google search through SerpAPI for the search-enabled specialists.

## Live web search (SerpAPI)

**Who searches:** three specialists get numbered search results with their brief and cite
them as [S1], [S2] and so on. A report that used search shows "Used live web search
(N sources)" and a Sources list.
- the Market Research Analyst;
- the Business Strategy Advisor;
- the Outreach & Distribution Agent.

**How a run searches:**
1. The specialist's brief goes to a short planning call that writes up to three Google
   queries. Queries never carry personal data, links or keys.
2. The searches are reserved against the allowances (`jd_agent_web_search_reserve`).
3. They run through SerpAPI (Google, Nigeria, English, five results each) with a hard time
   limit.
4. Each outcome is recorded.

Search uses at most about a third of a run's working time. With no key, or once the
allowance is used, the run still goes ahead and the report marks facts to confirm.

**Turning it on** (one JD key for everyone, as decided on 9 December):
1. Create a SerpAPI account and copy the API key (serpapi.com/manage-api-key).
2. In Supabase: Project Settings → Edge Functions → Secrets → add `SERPAPI_API_KEY` with
   the key. Do not paste the key into chat or commit it.
3. Optionally tune the limits (Edge Function secrets, whole numbers):

| Secret | Default | Meaning |
| --- | --- | --- |
| `JD_WEB_SEARCH_PER_RUN` | 3 | Searches per specialist run (1–5). |
| `JD_WEB_SEARCH_BUSINESS_DAILY_LIMIT` | 20 | Searches per business (or per workspace for chats outside a business) in any 24 hours. |
| `JD_WEB_SEARCH_PLATFORM_DAILY_LIMIT` | 60 | Searches across all of JD in any 24 hours. |

**Sizing the platform limit to your plan:** SerpAPI counts only successful searches, and so
does JD.

| SerpAPI plan | Searches a month | Platform limit to set |
| --- | --- | --- |
| Free | 250 | 8 |
| Starter, $25 | 1,000 | 30 |
| Developer, $75 | 5,000 | 160 |

The key is read by the worker only. It never reaches a browser, a specialist or a run
record.

## The Outreach & Distribution Agent

**Quoting and hiring:** quoted, approved, hired on a schedule or set to work continuously
like any specialist (₦1,500 an hour while charging is off).

**What the report covers:**
1. who to reach;
2. a prospect list from live search results;
3. a first email and two follow-ups;
4. ready-to-post messages for WhatsApp, LinkedIn, X, Facebook, Instagram and SMS;
5. a two-week channel plan;
6. NDPA compliance and opt-outs;
7. tracking.

**Contacts are never invented.** After the report, JD lifts the ready-to-use parts into an
**Outreach kit**. A prospect keeps an email or phone number only if that exact address or
number appeared in the search results.

**Under the report, the Outreach kit offers:**
- **Emails:**
  - copy any email;
  - or **Send…** it from the business's own email (see below).
- **Posts:**
  - one-tap **Share on WhatsApp / LinkedIn / X / Telegram**, or **Open in messages** for SMS;
  - copy for Instagram, which has no share link;
  - copy for Facebook, which shares a page rather than text.
- **Prospects:**
  - save the chosen ones to the business's JD Cloud contacts, recorded as found in public
    sources (legitimate interest), with the source link;
  - or email the ones with a public address.

## Sending email through the business's email MCP

JD never sends outreach from JD's own domain. Email goes out from the business's own
domain through **Resend's hosted MCP server** (`https://mcp.resend.com/mcp`), connected in
JD Connect with a Resend API key.

**One-time setup:**
1. In Resend: verify the sending domain (SPF and DKIM; add DMARC), then create an API key
   named JD with sending access.
2. In JD: Connectors → Resend → paste the key. The connection is private to the person who
   connects it, and the token is stored encrypted on JD's server.

**Each send:**
1. **Write:** in the send dialog, write or adjust the email, the From address (on the
   verified domain) and up to 50 recipients. Each email is personalised with
   `{first_name}` and `{company}`.
2. **Review:** JD holds back anyone on the business's opt-out list or with an invalid
   address. It records the batch, then asks JD Connect for an approval of the exact
   emails (Resend's `send-batch-emails` tool, one personalised email per recipient).
3. **Approve and send:** the person approves in the app. Only then does JD Connect send.
   - The batch carries an idempotency key, so a retry never sends twice.
   - Every email carries an opt-out line and a `List-Unsubscribe` header.
4. **Afterwards:** recipients are marked contacted in JD Cloud. New recipients are added
   as contacts if the sender asked for that.
   - "Don't send" declines the approval.
   - An approval expires after 15 minutes.

Opt-outs are recorded per business. Marking a contact opted out, or adding an address to
the opt-out list, stops JD from emailing it again.

## Compliance notes (Nigeria)

- **Business contacts** found in public sources can be contacted under legitimate
  interest, with an easy opt-out in every message.
- **Consumers and WhatsApp** need consent.
- **Act on opt-outs at once**, and keep where each contact came from. JD Cloud stores the
  source and the lawful basis per contact.
- **Data location:** JD's data is hosted in the EU (Supabase `eu-west-1`), so record the
  basis for the cross-border transfer in the business's privacy notice (NDPA 2023 ss 41 to
  43; GAID 2025 Schedule 5).

## Release steps

See [`jd-cloud/README.md`](./jd-cloud/README.md#going-live).
- **Database:** three migrations, with your approval.
- **Server:** the functions deploy.
- **Live search:** the `SERPAPI_API_KEY` secret.
- **Email:** the business connects Resend.
