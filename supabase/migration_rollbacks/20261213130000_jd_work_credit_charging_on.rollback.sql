-- Rollback for 20261213130000_jd_work_credit_charging_on.sql.
-- Turns work-credit charging off. Existing holds stay until they settle.

update public.jd_work_credit_policy
set charging_enabled = false,
    updated_at = clock_timestamp()
where id = true;
