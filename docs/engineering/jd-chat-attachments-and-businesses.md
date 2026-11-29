# Chat attachments + Businesses suite — frontend contracts (migrations pending)

Status: **frontend shipped in PR #176; backend NOT applied.** The owner applies migrations via GPT. Until these actions exist server-side, the UI degrades honestly: it never reports a fake success, shows a "not enabled on this server yet" note, and blocks the related action.

## 1. Chat attachments

### Client → server actions (via `jd-automation` edge function)

**`chat.attachment.prepare`** — request upload slot

```json
{ "action": "chat.attachment.prepare", "fileName": "invoice.pdf", "mimeType": "application/pdf", "byteSize": 240123 }
```

Expected response (HTTP 200):

```json
{ "bucket": "jd-chat-attachments", "path": "<org_id>/<conversation_or_user_scope>/<uuid>-<safe_name>", "token": "<signed upload token>" }
```

Client then uploads the file with `supabase.storage.from(bucket).uploadToSignedUrl(path, token, file)`.

**`chat.attachment.confirm`** — register the stored object

```json
{ "action": "chat.attachment.confirm", "path": "<path from prepare>", "fileName": "invoice.pdf", "mimeType": "application/pdf", "byteSize": 240123 }
```

Expected response (HTTP 200):

```json
{ "attachment": { "id": "att_…", "path": "<path>", "fileName": "invoice.pdf", "byteSize": 240123, "kind": "pdf" } }
```

### Submit payload

`POST` body for the chat submit gains an optional array: `"attachmentIds": ["att_…"]`. IDs are only included for files whose confirm returned an `id`. Server should only accept attachment ids that belong to the caller's organisation and are in `ready` state.

### Limits (client-enforced; mirror server-side)

- Max 15 MB per file, max 10 files per message.
- Allowlisted extensions/MIME classes: images (png/jpg/jpeg/webp/gif/svg), pdf, Office documents (doc/docx/xls/xlsx/ppt/pptx), plain text/csv/markdown/json, archives (zip).

### Required backend work (owner applies)

- Storage bucket `jd-chat-attachments` (private) + RLS policies scoped by organisation.
- Table, e.g. `jd_chat_attachments(id uuid pk, organisation_id uuid → organisations, conversation_id uuid null, created_by uuid → auth.users, path text unique, file_name text, mime_type text, byte_size int, status text check in ('pending','ready','failed'), created_at timestamptz)`.
- RLS: org isolation on select/insert; `created_by = auth.uid()` or org admin for insert.
- Signed upload token issuance in `chat.attachment.prepare` (service role) with org-scoped path; `chat.attachment.confirm` validates the object exists in storage and flips status to `ready`.
- Unknown-action tolerance: if the actions are absent, `jd-automation` should keep returning its usual "unknown action" error — the client detects this (`isBackendUnavailableError`) and shows the migration note instead of failing cryptically.

### Client behaviour today

- Paperclip button in the composer; file picker with accept list; validation errors shown inline per file chip.
- Chips clear only after a successful submit; send is blocked while any upload is pending or failed (`attachmentsBlocking`), with a tooltip explaining why.
- On unregistered backend, the chip row shows the migration note; no attachment is ever claimed as uploaded.

## 2. Businesses suite (`jd_businesses`)

Org-oriented directory of registered businesses (distinct from Operations `jd_organisation_blueprints` and from software workspace projects).

### Actions (via `jd-automation`)

**`businesses.list`** — `{ "action": "businesses.list" }` → `{ "businesses": [ { id, name, industry, description, status, owner_name, created_at } ] }` (caller's organisation only).

**`businesses.create`** — `{ "action": "businesses.create", "name": "…", "industry": "…", "description": "…" }` → `{ "business": { … } }`. Name ≥ 2 chars; trim/limit like `projects.create` (name 140, industry 120, description 1000).

**`businesses.update`** — `{ "action": "businesses.update", "businessId": "…", "name"?, "industry"?, "description"?, "status"? }` → `{ "business": { … } }`. `status` limited to `active|archived`. Owner/admin only (mirror `projects.update` owner/admin gate).

**`businesses.delete`** — `{ "action": "businesses.delete", "businessId": "…" }` → `{ "ok": true }`. Owner/admin only. Hard delete of the business row; linked workspace projects are NOT deleted automatically.

### Suggested schema (owner applies)

```sql
create table jd_businesses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references jd_organisations(id) on delete cascade,
  name text not null check (char_length(name) >= 2),
  industry text,
  description text,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_by uuid references auth.users(id),
  owner_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index jd_businesses_org_created_idx on jd_businesses (organisation_id, created_at desc);
alter table jd_businesses enable row level security;
-- SELECT: org members; INSERT/UPDATE/DELETE: org owner/admin
```

RLS must enforce organisation isolation; service role performs the writes after the role check, mirroring the Operations blueprint service.

### Client behaviour today

- Registered businesses render alongside the current organisation and Operations blueprints; pin/sort/search/filter unchanged.
- Create/edit modal, archive/restore, and type-to-confirm delete are wired to the actions above.
- If `businesses.list` errors with unknown action / not implemented, the hub shows `BUSINESSES_BACKEND_NOTE` ("The businesses suite isn't enabled on this server yet…"), renders no invented rows, and all mutating actions surface the same note on failure. Nothing is ever marked registered without a server-confirmed row.
- Non-privileged roles (non-owner/admin) see the directory read-only and trigger no backend calls.

## Verification

- JSDOM suites: `npm run test:chat-attachments` (7/7), `npm run test:businesses` (9/9, includes create/archive/delete flows via mocked `invoke`), `npm run test:projects-hub` (4/4, rename flow).
- These tests mock the edge function; they prove UI wiring only, not the backend contract. End-to-end verification happens after the owner applies the migrations.
