-- Private, tenant-scoped JD chat attachments.
-- Uploads are initiated and confirmed only through the authenticated jd-automation
-- Edge Function. Clients receive short-lived signed upload tokens, never bucket
-- listing or object-read privileges.

create table if not exists public.jd_chat_attachments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  conversation_id uuid references public.jd_conversations(id) on delete set null,
  created_by uuid not null references auth.users(id) on delete cascade,
  path text not null unique,
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  mime_type text not null check (length(mime_type) between 1 and 160),
  byte_size bigint not null check (byte_size between 1 and 15728640),
  status text not null default 'pending' check (status in ('pending','ready','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours')
);

create index if not exists jd_chat_attachments_tenant_owner_idx
  on public.jd_chat_attachments (school_id, created_by, status, created_at desc);
create index if not exists jd_chat_attachments_conversation_idx
  on public.jd_chat_attachments (school_id, conversation_id, created_at)
  where conversation_id is not null;

alter table public.jd_chat_attachments enable row level security;
revoke all on public.jd_chat_attachments from public, anon, authenticated;
grant all on public.jd_chat_attachments to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'jd-chat-attachments',
  'jd-chat-attachments',
  false,
  15728640,
  array[
    'image/png','image/jpeg','image/webp','image/gif','image/svg+xml',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain','text/csv','text/markdown','application/json','application/zip',
    'application/x-zip-compressed'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

comment on table public.jd_chat_attachments is
  'Private chat attachment registry. All reads/writes are mediated by authenticated Edge Functions and tenant-scoped service-role queries.';
