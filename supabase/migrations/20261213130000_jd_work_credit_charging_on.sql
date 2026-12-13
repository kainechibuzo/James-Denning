-- Switch on work-credit charging. One delivered specialist round uses one
-- credit (included monthly allowance first, then purchased top-ups). Holds
-- happen on approve; failed or undelivered work releases the hold.
-- Prepaid Naira specialist credit (jd_specialist_credit_policy) stays off so
-- a round is never taken from both ledgers.

update public.jd_work_credit_policy
set charging_enabled = true,
    updated_at = clock_timestamp()
where id = true and charging_enabled is distinct from true;
