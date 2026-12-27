-- Signup RLS fix: add industry_type column and allow authenticated inserts
-- This unblocks the client-side first-time signup flow

alter table schools add column if not exists industry_type text default 'general';

-- Drop any conflicting policies first
drop policy if exists "schools_insert_authenticated" on schools;
drop policy if exists "schools_insert_self" on schools;
drop policy if exists "profiles_insert_self" on profiles;

-- Allow authenticated users to insert schools (for workspace creation)
create policy "schools_insert_authenticated" on schools
  for insert to authenticated
  with check (true);

-- Allow authenticated users to insert their own profile row
create policy "profiles_insert_self" on profiles
  for insert to authenticated
  with check (auth.uid() = id);
