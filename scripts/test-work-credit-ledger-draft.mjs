import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db = new PGlite();
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const school=id(1), other=id(2);
const one = async (sql,args=[]) => (await db.query(sql,args)).rows[0];
before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.schools(id uuid primary key);
    create table public.jd_billing_payments(id uuid primary key, school_id uuid, status text, verified_at timestamptz, purpose text, currency text, plan_key text, period_months integer, amount_minor bigint, invoice_id uuid, credit_pack_key text);
    create table public.jd_billing_invoices(id uuid primary key, school_id uuid, status text, idempotency_key uuid, currency text, paid_minor bigint, total_minor bigint, period_start timestamptz, period_end timestamptz);`);
  await db.exec(readFileSync('docs/billing-drafts/work-credit-ledger.sql','utf8'));
  await db.query('insert into schools values ($1), ($2)',[school,other]);
  await db.query(`insert into jd_work_credit_accounts_v2(school_id,purchased_balance) values ($1,10)`,[school]);
  await db.query(`insert into jd_work_credit_allowances_v2(school_id,period_start,period_end,granted) values ($1, now()-interval '1 day',now()+interval '1 day',20)`,[school]);
});
after(async () => db.close());
const reserve = (s,i,n) => one('select jd_work_credit_reserve_v2($1,$2,$3) result',[s,i,n]).then(x=>x.result);
const settle = (s,i,d) => one('select jd_work_credit_settle_v2($1,$2,$3) result',[s,i,d]).then(x=>x.result);

test('included-first holds, idempotency, no overdraft and release', async () => {
  assert.deepEqual(await reserve(school,id(100),23),{status:'held',included:20,purchased:3,reused:false});
  assert.deepEqual(await reserve(school,id(100),23),{status:'held',included:20,purchased:3,reused:true});
  await assert.rejects(reserve(school,id(100),22));
  await assert.rejects(reserve(other,id(100),23));
  await assert.rejects(reserve(school,id(101),8), e => e.code === 'JD402');
  assert.deepEqual(await settle(school,id(100),false),{status:'released',reused:false});
  assert.deepEqual(await settle(school,id(100),false),{status:'released',reused:true});
  await assert.rejects(settle(school,id(100),true));
  assert.deepEqual(await reserve(school,id(102),23),{status:'held',included:20,purchased:3,reused:false});
  assert.deepEqual(await settle(school,id(102),true),{status:'captured',reused:false});
  assert.deepEqual(await settle(school,id(102),true),{status:'captured',reused:true});
  assert.equal(Number((await one('select purchased_balance from jd_work_credit_accounts_v2 where school_id=$1',[school])).purchased_balance),7);
  assert.equal((await one('select used from jd_work_credit_allowances_v2 where school_id=$1',[school])).used,20);
  await assert.rejects(settle(other,id(102),true));
});

test('held allowance remains capturable after its period ends and is not reused', async () => {
  const s=id(3); await db.query('insert into schools values ($1)',[s]);
  await db.query(`insert into jd_work_credit_allowances_v2(school_id,period_start,period_end,granted) values ($1,now()-interval '1 day',now()+interval '1 day',20)`,[s]);
  await reserve(s,id(103),5);
  await db.query(`update jd_work_credit_allowances_v2 set period_end=now()-interval '1 second' where school_id=$1`,[s]);
  await assert.rejects(reserve(s,id(104),1),e=>e.code==='JD402');
  await settle(s,id(103),true);
  assert.equal((await one('select used from jd_work_credit_allowances_v2 where school_id=$1',[s])).used,5);
});

test('draft objects cannot be accessed by app roles',async()=>{
  const p=await one(`select has_table_privilege('authenticated','public.jd_work_credit_accounts_v2','select') as auth_read,
    has_function_privilege('service_role','public.jd_work_credit_reserve_v2(uuid,uuid,integer)','execute') as service_execute`);
  assert.equal(p.auth_read,false); assert.equal(p.service_execute,false);
});


test('verified plan invoices grant calendar allowances once; legacy and unverified payments are rejected', async () => {
  const s=id(20), payment=id(21), invoice=id(22);
  await db.query('insert into schools values ($1)',[s]);
  await db.query(`insert into jd_billing_invoices values ($1,$2,'paid',$3,'NGN',2790000,2790000,'2027-01-31T12:00:00Z','2027-04-30T12:00:00Z')`,[invoice,s,payment]);
  await db.query(`insert into jd_billing_payments values ($1,$2,'succeeded',now(),'plan','NGN','builder_3m',3,2790000,$3,null)`,[payment,s,invoice]);
  const grant=()=>one('select jd_work_credit_grant_plan_v2($1,$2) result',[s,payment]).then(x=>x.result);
  assert.deepEqual(await grant(),{granted_periods:3,reused:false});
  assert.deepEqual(await grant(),{granted_periods:3,reused:true});
  const periods=(await db.query('select period_start,period_end,granted from jd_work_credit_allowances_v2 where school_id=$1 order by period_start',[s])).rows;
  assert.equal(periods.length,3); assert.equal(new Date(periods[1].period_end).toISOString(),'2027-03-31T12:00:00.000Z');
  const bad=id(23); await db.query(`insert into jd_billing_payments values ($1,$2,'succeeded',now(),'plan','NGN','builder_3m',3,7990000,$3,null)`,[bad,s,invoice]);
  await assert.rejects(one('select jd_work_credit_grant_plan_v2($1,$2)',[s,bad]));
  await db.query('update jd_billing_payments set verified_at=null where id=$1',[payment]);
  await assert.rejects(grant());
});

test('only verified paid top-ups create purchased credits, once',async()=>{
  const s=id(30),payment=id(31),invoice=id(32); await db.query('insert into schools values ($1)',[s]);
  await db.query(`insert into jd_billing_invoices values ($1,$2,'paid',$3,'NGN',250000,250000,null,null)`,[invoice,s,payment]);
  await db.query(`insert into jd_billing_payments values ($1,$2,'succeeded',now(),'work_credit','NGN',null,null,250000,$3,'work_10')`,[payment,s,invoice]);
  const grant=()=>one('select jd_work_credit_grant_topup_v2($1,$2) result',[s,payment]).then(x=>x.result);
  assert.deepEqual(await grant(),{credits:10,reused:false});
  assert.deepEqual(await grant(),{credits:10,reused:true});
  assert.equal(Number((await one('select purchased_balance from jd_work_credit_accounts_v2 where school_id=$1',[s])).purchased_balance),10);
  await assert.rejects(one('select jd_work_credit_grant_topup_v2($1,$2)',[other,payment]));
});
