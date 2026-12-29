-- JD leaves short notes explaining each codebase (what the files do, how they fit).
alter table public.jd_sites add column if not exists notes jsonb not null default '[]'::jsonb check (jsonb_typeof(notes) = 'array');
