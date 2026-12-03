-- Rollback for 20261202180000_jd_approval_idempotency_reconciliation.sql
-- Restore pre-migration decision semantics and job finalization semantics.
-- Keep the one-time repair of already-terminal approvals: reversing verified
-- completion state would falsify the execution ledger.

create or replace function public.jd_decide_approval(
 p_approval_id uuid,p_actor_id uuid,p_decision text,p_note text default null
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_school uuid;v_approval public.jd_approvals%rowtype;v_now timestamptz:=clock_timestamp();
begin
 if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Invalid approval decision' using errcode='22023'; end if;
 select school_id into v_school from public.profiles where id=p_actor_id and role in ('owner','admin') for share;
 if v_school is null then raise exception 'Only workspace administrators can decide approvals' using errcode='42501'; end if;
 select * into v_approval from public.jd_approvals where id=p_approval_id and school_id=v_school for update;
 if not found then raise exception 'Approval request not found' using errcode='P0002'; end if;
 if v_approval.status<>'pending' then raise exception 'Approval request has already been decided' using errcode='40001'; end if;
 if v_approval.expires_at<=v_now then
  update public.jd_approvals set status='expired',updated_at=v_now where id=p_approval_id and school_id=v_school;
  insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json) values(v_school,p_actor_id,v_approval.run_id,'approval.expired',jsonb_build_object('approval_id',p_approval_id,'expired_by','decision_guard'));
  return jsonb_build_object('id',p_approval_id,'status','expired','execution_status',v_approval.execution_status);
 end if;
 update public.jd_approvals set status=p_decision,decided_by=p_actor_id,decision_note=left(coalesce(p_note,''),2000),decided_at=v_now,updated_at=v_now
  where id=p_approval_id and school_id=v_school returning * into v_approval;
 insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json) values(v_school,p_actor_id,v_approval.run_id,'approval.'||p_decision,jsonb_build_object('approval_id',p_approval_id,'execution_status',v_approval.execution_status));
 return jsonb_build_object('id',v_approval.id,'status',v_approval.status,'execution_status',v_approval.execution_status,'decided_by',v_approval.decided_by,'decided_at',v_approval.decided_at,'decision_note',v_approval.decision_note);
end;
$function$;
revoke all on function public.jd_decide_approval(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.jd_decide_approval(uuid,uuid,text,text) to service_role;

create or replace function public.jd_finish_execution_job(
 p_job_id uuid,p_lease_token uuid,p_terminal_status text,p_error_code text default null,p_error_message text default null
) returns boolean language plpgsql security definer set search_path='' as $function$
declare v_job public.jd_execution_jobs%rowtype;v_now timestamptz:=now();
begin
 if p_terminal_status is null or p_terminal_status not in ('completed','partially_completed','failed','cancelled') then raise exception 'Invalid terminal execution status' using errcode='22023'; end if;
 update public.jd_execution_jobs set status=p_terminal_status,lease_owner=null,lease_token=null,lease_expires_at=null,
  last_error_code=case when p_terminal_status in ('failed','partially_completed') then left(coalesce(p_error_code,last_error_code,'worker_error'),100) else null end,
  last_error_message=case when p_terminal_status in ('failed','partially_completed') then left(coalesce(p_error_message,last_error_message,'Execution failed'),1000) else null end,
  completed_at=v_now,updated_at=v_now
 where id=p_job_id and status='running' and lease_token=p_lease_token and lease_expires_at>v_now returning * into v_job;
 if not found then return false; end if;
 update public.jd_automation_runs set status=p_terminal_status,completed_at=v_now,updated_at=v_now where id=v_job.run_id and school_id=v_job.school_id;
 insert into public.jd_audit_events(school_id,actor_id,run_id,event_type,event_json)
 values(v_job.school_id,v_job.requested_by,v_job.run_id,'execution.'||p_terminal_status,
  jsonb_build_object('job_id',v_job.id,'attempt_count',v_job.attempt_count,'error_code',case when p_terminal_status in ('failed','partially_completed') then left(coalesce(p_error_code,'worker_error'),100) else null end));
 return true;
end;
$function$;
revoke all on function public.jd_finish_execution_job(uuid,uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.jd_finish_execution_job(uuid,uuid,text,text,text) to service_role;
