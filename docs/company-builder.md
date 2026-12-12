# Company builder: "JD, make me a million-dollar company"

December 2026. You chose this flow on 11 December 2026: **JD offers three ideas, then builds the one
the owner taps**, followed by **a Launch Manager offer with a quote**.

## What the owner sees

1. **Three ideas.** The owner asks for a company in their own words ("make me a million-dollar
   company", "what business should I start?", "help me start a side hustle"). JD searches the web
   first when the search key is set (demand, competitors, prices). It then shows three idea cards.
   Each card has the pitch, price, start-up cost, time to the first sale, customers, the maths to
   $1M a year, the biggest risk and a **Build** button. JD marks its pick. **Nothing is created
   yet.**
2. **One tap on Build.** The chat sends the chosen idea in Execute mode. JD then sets the business
   up in one step (`launch_business`):
   - creates the business (or continues it when the same person taps Build again the same day);
   - moves the chat into it;
   - saves up to 8 key decisions, the maths to $1M, the location and the launch plan. These are
     saved to **that business's memory only**;
   - creates up to 4 JD Cloud tables besides Contacts (for example Orders, or Products and
     prices), within the business's JD Cloud plan;
   - saves a launch checklist of up to 12 tasks.

   JD then writes the plan in the same reply:
   - the maths to $1M as a table;
   - the first 7 days and a 90-day plan;
   - ready-to-send drafts (a WhatsApp message, a social post and a cold email);
   - the risks, each with a cheap way to test it.

   The card lists what was set up and has an **Open business** button.
3. **Keep cooking: the Launch Manager.** Under the plan, the chat quotes a Launch Manager. This is a
   continuous Business Strategy Advisor hire that works through the launch plan, one part per round.
   At the default rate the quote is:
   - ₦1,500 an hour;
   - 30-minute rounds;
   - up to 4 hours a day (₦6,000);
   - 7 days;
   - at most ₦48,000.

   Only an owner or admin can approve it, with one tap. A reload never starts a second hire,
   because the request id is fixed per business and brief. Nothing is charged while charging is
   off. The hire then appears on the Specialists page, where it can be paused or stopped.

## Rules

- **Approval:**
  - Nothing outside JD happens without approval.
  - The Build tap is the owner's go-ahead to create the business inside JD. It is the only message
    that skips the high-impact approval gate, and only when the text is exactly what the button
    sends.
  - The Launch Manager starts only after its quote is approved.
- **Who and which mode:**
  - Only workspace owners, admins and managers can build.
  - In Ask or Plan mode, JD explains that Build needs Execute mode. Those modes are never offered
    `launch_business`.
- **Specialists:** the company builder never offers a specialist on the same turn.
- **Growing an existing business is not a new company.** "Grow my business into a million-dollar
  company" gets ordinary help.
- **No promises.** JD never claims the business is registered, funded or has customers. It never
  promises $1M: it shows the maths and what has to be true.

## How it is built

- **Modules in `supabase/functions/_shared/`:**
  - `jd-launch.mjs`: intent detection, the turn guidance that forces the first tool, tables, plan,
    the Launch Manager brief and JD's instructions.
  - `jd-launch-control.mjs`: the Build message and idea cleaning. It is shared with the app.
  - `jd-capabilities.mjs`: the list of everything JD can do. It goes into JD's instructions on
    every turn, and `get_jd_capability_inventory` reports it.
- **Runtime tools** (`jd-agent-runtime.ts`):
  - `search_the_web`: live search in JD's own chat, within the daily allowance per business;
  - `suggest_business_ideas`;
  - `launch_business`;
  - `create_business_cloud_table`;
  - `quote_jd_cloud_plan`.
- **App:**
  - `src/chat/LaunchCards.jsx`: the idea cards, the summary of what was set up and the Launch
    Manager quote;
  - `src/chat/launch-cards.mjs`;
  - `src/cloud/CloudPlanQuote.jsx`.
- **Tests:**
  - `scripts/test-company-builder.mjs`;
  - `scripts/test-launch-cards-ui.mjs`;
  - `scripts/test-cloud-plans-database.mjs`.

  They run in `npm run test:cloud`.
- **Layout test:** `scripts/test-launch-cards-layout.mjs` checks the cards and the JD Cloud plan
  in Chromium at phone, tablet and desktop widths, in both themes. It checks contrast, ring edges,
  sideways overflow and 44px JD Cloud controls. It runs in CI's "core layouts" suite.

## Going live

- **The app:** goes live through Vercel on merge.
- **The server half:** needs **JD Production Functions Direct Release** (Actions → Run workflow).
  This covers the tools, the instructions and the Build approval rule.
- **JD Cloud plans:** need migration `20261211100000_jd_cloud_plans_and_launch.sql`. It also
  records `created_via = 'launch'`. Without it, a Build records the business as `manual` and
  works otherwise.
