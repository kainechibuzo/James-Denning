# JD autonomous agent runtime

## Product contract

JD is an organisation-wide agent, not a scripted chatbot. It receives an objective, reasons over available workspace context, chooses registered tools, executes bounded steps, inspects results, and returns a verifiable outcome. The workspace is derived server-side from the authenticated user's `profiles.school_id`; client-supplied tenant IDs are never trusted.

## Agent loop

1. Authenticate the Supabase user JWT and resolve their profile/workspace.
2. Load bounded conversation history and create an idempotent automation run.
3. Send the objective and only role-authorised tool definitions to the configured model provider.
4. Validate every returned function name and JSON argument payload against the server-side registry.
5. Execute eligible tools, return structured outputs to the model, and continue for at most eight turns.
6. Persist tool events, assistant response, run result and audit events.
7. Stop safely on timeout, provider error, permission denial, unknown tool, or turn limit.

The model runtime supports OpenRouter, NVIDIA NIM and Wekoya through server-side provider selection. Set `JD_MODEL_PROVIDER=openrouter` (default) with `OPENROUTER_API_KEY`, `JD_MODEL_PROVIDER=nvidia_nim` with `NVIDIA_NIM_API_KEY`, or `JD_MODEL_PROVIDER=wekoya` with `WEKOYA_API_KEY`. Wekoya defaults to the OpenAI-compatible base URL `https://wekoya-api.wekoya.tech/v1`; optionally override it with `WEKOYA_BASE_URL`. Wekoya requests use `/chat/completions`, including streaming and tool-call conversion. For Wekoya, the default model is `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`; configure `JD_MODEL_NAME` to select another model and use `JD_MODEL_FAST_NAME` / `JD_MODEL_REASONING_NAME` for optional routing overrides. The two supplied Nemotron IDs are `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` and `nvidia/nemotron-3.5-super-vl-120b-a12b`. NVIDIA NIM defaults to `https://integrate.api.nvidia.com/v1` and also uses OpenAI-compatible Chat Completions. OpenRouter remains configured with `JD_MODEL_BASE_URL` and optional `OPENROUTER_SITE_URL`. Provider keys and model selection remain server-side Supabase Edge Function secrets and must never be exposed through `VITE_*` variables.

## Available tools in this first runtime slice

- `get_workspace_overview`: aggregate workspace identity and member/hiring counts; admin, manager and bursar roles.
- `get_hiring_pipeline`: role titles and application counts by status, without applicant contact details; admin and manager roles.
- `get_billing_snapshot`: aggregate billing totals and counts, without individual records; admin, manager and bursar roles.
- `get_business_expense_anomalies`: advisory budget-utilisation, category-outlier and spend-spike analysis over approved/paid business expenses; admin and manager roles. Currency is isolated and no records are changed.
- `get_business_kpi_trends`: monthly cleared cash, approved expenses, opportunities, resolved support cases and customer trends; admin and manager roles. Money is grouped by currency and the response includes source counts, truncation flags and known limitations.

These are read-only tools. The model cannot execute arbitrary SQL, arbitrary HTTP requests, shell commands, or unregistered functions.

## Autonomy and risk

- Low-risk read tools can run autonomously when exposed to the authenticated role.
- Medium-risk writes must be explicitly registered, permission-checked server-side, idempotent, and reversible or have a compensating action.
- High-impact actions (payments, refunds, external communications, permanent deletion, permission changes, legal submissions) remain blocked pending a real approval workflow.
- Critical actions are disabled by default.

Natural-language keyword classification is only an additional conservative pause, not the security boundary. The security boundary is the server-side tool registry and each tool's own authorization checks.

## Persistence and tenant isolation

The control-plane migration creates conversations, messages, runs, steps, approvals and audit events. RLS scopes user access to the workspace derived from `profiles.school_id`. The Edge Function verifies the user JWT before using the service-role client; the service key is never sent to the browser. The function endpoint is configured with `verify_jwt = true`.

## Current limits — do not overclaim

This is not full ChatGPT-level parity. The source now includes bounded tool calling, tenant-scoped read tools, streamed responses, durable background execution, retries/checkpoints, and private generated-document drafts. Those source capabilities are not automatically production-live: the JD automation runtime and execution worker must be deployed and authenticated smoke tests must pass. Remaining gaps include user-uploaded file ingestion, image/PDF understanding in chat, spreadsheet imports, broad department write tools, scheduled workflow execution, web research, and complete end-to-end approval UX. Do not claim a capability is live until its deployment, UI, policy and integration tests are verified.

## Next build milestones

1. File intake: secure upload, content extraction, spreadsheet/PDF parsing, prompt-injection isolation, preview and deduplication.
2. Read tools across all enabled industry modules, using a permission matrix rather than a school-only feature set.
3. Write tools for reversible CRUD operations, each with strict schema, role checks, idempotency, validation and post-write verification.
4. Approval workflow for high-impact actions, including approver role checks, expiry, rejection, and audit.
5. Durable worker queue, resumable run state, bounded retries and compensation.
6. Streaming chat, conversation search, attachments and activity timeline.
7. Evaluation suite for tool correctness, cross-tenant isolation, prompt injection, replay, duplicate imports, partial failures and approval bypass.

## API

`POST /functions/v1/jd-automation`

- `{ action: "submit", message, conversationId?, idempotencyKey?, triggerType? }` creates and runs an agent request.
- `{ action: "history", conversationId }` returns up to 100 messages in that conversation.

A valid Supabase user JWT is required. No service key is exposed to the client.

## Socrates-inspired response architecture (JD-232)

JD now uses the OpenRouter Responses API in streaming mode. The shared SSE reader consumes response events, forwards only user-visible text deltas to the worker, and retains the terminal response for tool handling and usage accounting. The execution worker writes partial assistant text into the same tenant-scoped jd_messages row, throttled to at most one persistence update per 800 ms; the authenticated execution.job.status action returns that message while the run is active, and ChatHome refreshes it on a 1.2-second active-job poll. Queue, lease, checkpoint, retry and terminal-state RPCs remain unchanged.

The runtime requests up to 6,144 output tokens per model round and continues responses cut off specifically by max_output_tokens, for at most two continuations. It checkpoints conversation input, continuation text/count and active model. Incomplete function-call output is never executed; JD asks the model to finish the call or returns a partial-completion result when the continuation budget is exhausted. Per-request telemetry includes first_token_ms and latency_ms.

Optional task-routing secrets can be set in Supabase Edge Function secrets:
- JD_MODEL_NAME: default model (defaults to google/gemini-3.1-flash-lite, which production uses). A business can override it with its `model` setting.
- JD_MODEL_FAST_NAME: optional model for short/simple requests.
- JD_MODEL_REASONING_NAME: optional model for strategy, forecasts, policies and other deep work.
- JD_MODEL_TIMEOUT_MS: total timeout for one streamed model response (defaults to 120000, capped at 300000). The worker lease is renewed independently while the response streams.

Routing only selects a rung when its secret is explicitly configured; otherwise the configured default is retained. Model IDs must support function calling (and the Responses API, unless they are Gemini models).

For explicitly requested document creation, admins, managers and bursars can use create_business_document_draft. It creates private TXT, Markdown, CSV, JSON, DOCX, XLSX or PPTX drafts in the existing jd-business-documents bucket and registers them in jd_business_documents with extraction_status=completed. Source content is capped at 95 KB and generated output at 10 MB. XLSX content uses a bounded sheets/rows JSON structure; PPTX content uses a bounded slides/bullets JSON structure; DOCX content uses Markdown. Drafts return a one-hour signed download URL when signing succeeds. A draft is not sent, published or applied to organisation records. Source projects can be saved as separate files with validated relative paths, one generated file per tool round, so later files can use the earlier saved-file context. This is a staged file-artifact workflow, not a full IDE workspace or a file-upload feature.

The runtime already executes independent tool calls in parallel. JD retains that behaviour rather than copying Socrates' single-call-per-round loop. Existing read tools remain tenant-scoped and role-filtered; the new file tool is a narrowly scoped private-draft write and is not a general-purpose record mutation tool.

## Validation and deployment status

These changes are source-level implementation only until the PR's CI, staging streaming check, private-draft storage test, continuation/resume test and tenant-isolation checks pass. No production Edge Function deployment or database migration is included in JD-232.