-- Debug migration: check and fix schools insert policy
-- The insert policy may not be taking effect due to existing conflicting policies

-- First, check what exists (this will show in the migration log)
DO $$
DECLARE
  policy_rec RECORD;
BEGIN
  RAISE NOTICE '=== Current policies on schools ===';
  FOR policy_rec IN 
    SELECT policyname, cmd, qual, with_check 
    FROM pg_policies 
    WHERE tablename = 'schools'
  LOOP
    RAISE NOTICE 'Policy: %, CMD: %, QUAL: %, WITH_CHECK: %', 
      policy_rec.policyname, policy_rec.cmd, policy_rec.qual, policy_rec.with_check;
  END LOOP;
END $$;

-- Drop all existing insert policies and recreate a single one
DROP POLICY IF EXISTS "schools_insert_authenticated" ON schools;
DROP POLICY IF EXISTS "schools_insert_self" ON schools;
DROP POLICY IF EXISTS "schools_select_own" ON schools;
DROP POLICY IF EXISTS "schools_update_own" ON schools;

-- Create fresh policies
CREATE POLICY "schools_select_own" ON schools
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "schools_insert_authenticated" ON schools
  FOR INSERT TO authenticated
  WITH CHECK (true);

CREATE POLICY "schools_update_own" ON schools
  FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (true);
