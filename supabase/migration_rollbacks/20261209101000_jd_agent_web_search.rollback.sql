-- Rollback for 20261209101000_jd_agent_web_search.sql.
-- Removes the search ledger and its two functions. Specialists keep working
-- without live search: the worker treats a failed reservation as "no search"
-- and the report says facts need confirming. The search history is lost.

drop function if exists public.jd_agent_web_search_settle(uuid, jsonb);
drop function if exists public.jd_agent_web_search_reserve(uuid, uuid, uuid, text[], integer, integer);
drop table if exists public.jd_agent_web_searches;
