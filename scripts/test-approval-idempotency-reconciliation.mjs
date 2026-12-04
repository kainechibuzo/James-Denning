import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const automationSource = readFileSync("supabase/functions/jd-automation/index.ts", "utf8");
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const migration = readFileSync("supabase/migrations/20261202180000_jd_approval_idempotency_reconciliation.sql", "utf8");
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const ids = { school:id(1), actor:id(2), secondActor:id(3), staleRun:id(4), staleJob:id(5), staleApproval:id(6) };

before(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create table public.profiles(id uuid primary key,school_id uuid not null,role text not null);
    create table public.jd_automation_runs(
      id uuid primary key,school_id uuid not null,status text not null,
      completed_at timestamptz,updated_at timestamptz not null default now()
    );
    create table public.jd_approvals(
      id uuid primary key,school_id uuid not null,run_id uuid not null,requested_by uuid not null,
      status text not null,execution_status text not null,
      execution_result_json jsonb not null default '{}'::jsonb,expires_at timestamptz not null,
      decided_by uuid,decided_at timestamptz,decision_note text,updated_at timestamptz not null default now(),
      constraint approval_status_check check(status in ('pending','approved','rejected','expired','cancelled')),
      constraint approval_execution_status_check check(execution_status in ('not_executed','queued','running','completed','failed','cancelled'))
    );
    create table public.jd_execution_jobs(
      id uuid primary key,school_id uuid not null,run_id uuid not null,requested_by uuid not null,
      status text not null,attempt_count integer not null default 0,lease_owner text,lease_token uuid,
      lease_expires_at timestamptz,last_error_code text,last_error_message text,
      completed_at timestamptz,updated_at timestamptz not null default now()
    );
    create table public.jd_audit_events(
      id bigint generated always as identity primary key,school_id uuid not null,actor_id uuid,
      run_id uuid,event_type text not null,event_json jsonb not null,created_at timestamptz not null default now()
    );
  `);
  await db.query("insert into public.profiles values($1,$2,'owner'),($3,$2,'admin')",
    [ids.actor,ids.school,ids.secondActor]);
  await db.query("insert into public.jd_automation_runs(id,school_id,status) values($1,$2,'completed')",
    [ids.staleRun,ids.school]);
  await db.query(`insert into public.jd_execution_jobs(
    id,school_id,run_id,requested_by,status,attempt_count,completed_at
  ) values($1,$2,$3,$4,'completed',1,now())`,[ids.staleJob,ids.school,ids.staleRun,ids.actor]);
  await db.query(`insert into public.jd_approvals(
    id,school_id,run_id,requested_by,status,execution_status,execution_result_json,
    expires_at,decided_by,decided_at
  ) values($1,$2,$3,$4,'approved','queued',jsonb_build_object('job_id',$5::uuid),
    now()+interval '1 hour',$4,now())`,
    [ids.staleApproval,ids.school,ids.staleRun,ids.actor,ids.staleJob]);
  await db.exec(migration);
});
after(async () => { await db.close(); });

async function seedPending(approvalId, runId) {
  await db.query("insert into public.jd_automation_runs(id,school_id,status) values($1,$2,'awaiting_approval')",
    [runId,ids.school]);
  await db.query(`insert into public.jd_approvals(
    id,school_id,run_id,requested_by,status,execution_status,expires_at
  ) values($1,$2,$3,$4,'pending','not_executed',now()+interval '1 hour')`,
    [approvalId,ids.school,runId,ids.actor]);
}
async function decide(approvalId,actorId,decision,note="Reviewed") {
  return (await db.query("select public.jd_decide_approval($1,$2,$3,$4) result",
    [approvalId,actorId,decision,note])).rows[0].result;
}

test("migration reconciles the stale queued approval from its exact completed job receipt",async()=>{
  const row=(await db.query("select status,execution_status,execution_result_json->>'terminal_status' terminal from public.jd_approvals where id=$1",
    [ids.staleApproval])).rows[0];
  assert.deepEqual(row,{status:"approved",execution_status:"completed",terminal:"completed"});
  const audit=(await db.query("select event_type,event_json->>'job_id' job_id from public.jd_audit_events")).rows;
  assert.deepEqual(audit,[{event_type:"approval.execution_reconciled",job_id:ids.staleJob}]);
  await db.exec(migration);
  assert.equal((await db.query("select count(*)::int count from public.jd_audit_events")).rows[0].count,1);
});

test("same actor and same decision replay returns immutable receipt without duplicate audit",async()=>{
  const approval=id(20),run=id(21);await seedPending(approval,run);
  const first=await decide(approval,ids.actor,"approved","Original note");
  const replay=await decide(approval,ids.actor,"approved","Different retry note");
  assert.equal(first.idempotent_replay,false);assert.equal(replay.idempotent_replay,true);
  assert.equal(replay.decision_note,"Original note");
  const events=(await db.query("select event_type from public.jd_audit_events where event_json->>'approval_id'=$1",[approval])).rows;
  assert.deepEqual(events.map(x=>x.event_type),["approval.approved"]);
});

test("different actor or opposite decision cannot replay someone else's decision",async()=>{
  const approval=id(22),run=id(23);await seedPending(approval,run);
  await decide(approval,ids.actor,"approved");
  await assert.rejects(db.query("select public.jd_decide_approval($1,$2,'approved',null)",[approval,ids.secondActor]),{code:"40001"});
  await assert.rejects(db.query("select public.jd_decide_approval($1,$2,'rejected',null)",[approval,ids.actor]),{code:"40001"});
  assert.equal((await db.query("select count(*)::int count from public.jd_audit_events where event_json->>'approval_id'=$1",[approval])).rows[0].count,1);
});

test("concurrent identical decisions serialize to one decision and one audit event",async()=>{
  const approval=id(24),run=id(25);await seedPending(approval,run);
  const [a,b]=await Promise.all([
    decide(approval,ids.actor,"approved","Concurrent approve"),
    decide(approval,ids.actor,"approved","Concurrent approve"),
  ]);
  assert.equal(a.status,"approved");assert.equal(b.status,"approved");
  assert.equal([a.idempotent_replay,b.idempotent_replay].filter(Boolean).length,1);
  assert.equal((await db.query("select count(*)::int count from public.jd_audit_events where event_json->>'approval_id'=$1",[approval])).rows[0].count,1);
});

async function seedRunningJob({approvalId,runId,jobId,leaseToken,executionStatus="queued"}) {
  await db.query("insert into public.jd_automation_runs(id,school_id,status) values($1,$2,'running')",[runId,ids.school]);
  await db.query(`insert into public.jd_approvals(
    id,school_id,run_id,requested_by,status,execution_status,execution_result_json,
    expires_at,decided_by,decided_at
  ) values($1,$2,$3,$4,'approved',$5,jsonb_build_object('job_id',$6::uuid),
    now()+interval '1 hour',$4,now())`,
    [approvalId,ids.school,runId,ids.actor,executionStatus,jobId]);
  await db.query(`insert into public.jd_execution_jobs(
    id,school_id,run_id,requested_by,status,attempt_count,lease_owner,lease_token,lease_expires_at
  ) values($1,$2,$3,$4,'running',2,'test-worker',$5,now()+interval '1 hour')`,
    [jobId,ids.school,runId,ids.actor,leaseToken]);
}

test("completed worker finalization reconciles the exact approval atomically and stale worker retry is a no-op",async()=>{
  const approval=id(30),run=id(31),job=id(32),lease=id(33);
  await seedRunningJob({approvalId:approval,runId:run,jobId:job,leaseToken:lease});
  const first=(await db.query("select public.jd_finish_execution_job($1,$2,'completed') finished",[job,lease])).rows[0].finished;
  const retry=(await db.query("select public.jd_finish_execution_job($1,$2,'completed') finished",[job,lease])).rows[0].finished;
  assert.equal(first,true);assert.equal(retry,false);
  const state=(await db.query("select execution_status,execution_result_json->>'terminal_status' terminal from public.jd_approvals where id=$1",[approval])).rows[0];
  assert.deepEqual(state,{execution_status:"completed",terminal:"completed"});
  const events=(await db.query("select event_type from public.jd_audit_events where run_id=$1 order by id",[run])).rows.map(x=>x.event_type);
  assert.deepEqual(events,["execution.completed","approval.execution_reconciled"]);
});

test("partially completed worker run maps to supported failed approval state and preserves terminal detail",async()=>{
  const approval=id(40),run=id(41),job=id(42),lease=id(43);
  await seedRunningJob({approvalId:approval,runId:run,jobId:job,leaseToken:lease,executionStatus:"running"});
  await db.query("select public.jd_finish_execution_job($1,$2,'partially_completed','partial','Some steps failed')",[job,lease]);
  const state=(await db.query("select execution_status,execution_result_json->>'terminal_status' terminal from public.jd_approvals where id=$1",[approval])).rows[0];
  assert.deepEqual(state,{execution_status:"failed",terminal:"partially_completed"});
});

test("cancelled worker run reconciles approval to cancelled",async()=>{
  const approval=id(50),run=id(51),job=id(52),lease=id(53);
  await seedRunningJob({approvalId:approval,runId:run,jobId:job,leaseToken:lease});
  await db.query("select public.jd_finish_execution_job($1,$2,'cancelled')",[job,lease]);
  assert.equal((await db.query("select execution_status from public.jd_approvals where id=$1",[approval])).rows[0].execution_status,"cancelled");
});

test("finish RPC remains service-role-only with a pinned search path",async()=>{
  const grants=(await db.query(`select
    has_function_privilege('anon','public.jd_finish_execution_job(uuid,uuid,text,text,text)','EXECUTE') anon,
    has_function_privilege('authenticated','public.jd_finish_execution_job(uuid,uuid,text,text,text)','EXECUTE') authenticated,
    has_function_privilege('service_role','public.jd_finish_execution_job(uuid,uuid,text,text,text)','EXECUTE') service`)).rows[0];
  assert.deepEqual(grants,{anon:false,authenticated:false,service:true});
  const config=(await db.query("select prosecdef,proconfig from pg_proc where oid='public.jd_finish_execution_job(uuid,uuid,text,text,text)'::regprocedure")).rows[0];
  assert.equal(config.prosecdef,true);assert.ok(config.proconfig.includes('search_path=""'));
});

test("approval decision replay recovers a missing durable job without duplicate release",()=>{
  const replay=automationSource.indexOf("if(result?.idempotent_replay===true)");
  const replayEnd=automationSource.indexOf('if(result?.status==="expired")',replay);
  const replayBlock=automationSource.slice(replay,replayEnd);
  const release=replayBlock.indexOf('admin.rpc("jd_release_approved_execution"');
  const dispatch=replayBlock.indexOf('/functions/v1/jd-execution-worker');
  const response=replayBlock.lastIndexOf("return json({");
  assert.ok(replay>=0&&replayEnd>replay,"same-actor replay branch is present");
  assert.ok(release>=0&&release<response,"replay retries durable release before its response");
  assert.ok(dispatch>release&&dispatch<response,"queued replay job can be dispatched before the replay response");
  assert.ok(replayBlock.includes('["queued","running","completed"].includes(releasedStatus)'),"only an existing durable job state is accepted");
  assert.ok(replayBlock.includes('if(releasedStatus==="queued")'),"only queued jobs are dispatched again");
});
