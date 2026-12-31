import { createClient, FunctionsFetchError, FunctionsHttpError, type SupabaseClient } from "@supabase/supabase-js";
import { OPS, type Op } from "./contracts";
import { availableWorkCredits, normalizeBilling } from "./billing-normalization";
import { hireReason } from "./hire-normalization";

const env = (import.meta as unknown as { env: Record<string, string | undefined> }).env;
export const SUPABASE_URL = env.VITE_SUPABASE_URL;
const SUPABASE_KEY = env.VITE_SUPABASE_ANON_KEY;
export const CONFIGURED = Boolean(SUPABASE_URL && SUPABASE_KEY);
export const supabase: SupabaseClient | null = CONFIGURED ? createClient(SUPABASE_URL!, SUPABASE_KEY!) : null;

/** The backend does not offer this. Never substitute data for it. */
export class UnavailableError extends Error {}
/** A write may or may not have happened. Read back before doing anything else. */
export class UncertainError extends Error {}

export type Payload = Record<string, any>;
export type Invoke = (op: Op, payload?: Payload) => Promise<any>;

/**
 * Steps carry the model's own tool name — the worker stores
 * `String(event.name || "unknown")` — so the key is free-form and grows with
 * the registry. Render it as words rather than an identifier, and never infer
 * an outcome from it.
 */
const humanTool = (key: unknown) => {
  const raw = String(key ?? "").trim();
  return raw ? raw.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Workspace step";
};

/**
 * Edge functions return snake_case rows; the screens read the camelCase
 * shapes shown in preview.ts. Normalise the ops whose real response shape is
 * confirmed against supabase/functions. Unknown ops pass through untouched.
 */
function normalizeLive(op: Op, data: any): any {
  if (!data || typeof data !== "object") return data;
  switch (op) {
    case "historyList": {
      // Real: { conversations: [{id,title,status,project_id,business_id,updated_at,created_at}], scheduled }
      const rows = Array.isArray(data.conversations) ? data.conversations : data.items;
      if (!Array.isArray(rows)) return data;
      return {
        ...data,
        items: rows.map((c: any) => ({
          id: c.id,
          title: c.title,
          scope: c.scope ?? (c.business_id ? "business" : c.project_id ? "project" : "workspace"),
          scopeId: c.scopeId ?? c.business_id ?? c.project_id ?? null,
          updatedAt: c.updatedAt ?? c.updated_at ?? c.created_at,
          archived: c.archived ?? c.status === "archived",
        })),
        nextCursor: data.nextCursor ?? null,
      };
    }
    case "history": {
      // Real: { messages: [{id,role,content,content_json,created_at}], nextCursor }
      const msgs = Array.isArray(data.messages) ? data.messages : [];
      return {
        ...data,
        messages: msgs.map((m: any) => ({
          ...m,
          text: m.text ?? m.content ?? "",
          createdAt: m.createdAt ?? m.created_at,
          answerTo: m.answerTo ?? m.content_json?.answer_to ?? m.content_json?.answerTo ?? null,
        })),
      };
    }
    case "submit": {
      // Real: { conversationId, run, job: {id,status}, queued, ... }
      return { ...data, jobId: data.jobId ?? data.job?.id ?? null };
    }
    case "jobStatus": {
      // Real: { job: {...}, run, steps, assistantMessage }
      const status = data.job?.status ?? data.run?.status ?? data.status;
      // Step error_message is the worker's raw String(event.error) truncated to
      // 240 chars, so it can carry provider bodies or stack fragments. Say the
      // step failed and point at diagnostics; the curated copy already reached
      // the message row as p_safe_error_message.
      return {
        ...data,
        status,
        activity: (data.steps ?? []).map((s: any) =>
          s.error_message ? `${humanTool(s.tool_key)} — failed; the recorded detail is in diagnostics` : humanTool(s.tool_key)
        ),
      };
    }
    case "cloudDecide": {
      // Real actions are cloud.plan.approve / cloud.plan.decline / cloud.plan.cancel.
      return data;
    }
    case "cloudTableSave": {
      // Real cloud.table.save: { table: {...} }; the screen reads r.id.
      const table = data.table && typeof data.table === "object" ? data.table : null;
      return table ? { ...data, ...table, id: table.id } : data;
    }
    case "projList": {
      // Real: { projects: [{id,name,description,status,pinned,metadata_json,business_id,updated_at}] }
      const rows = Array.isArray(data.projects) ? data.projects : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((p: any) => ({
          ...camelizeRow(p),
          summary: p.description ?? p.metadata_json?.summary ?? "",
          archived: p.status === "archived" || p.archived === true,
          published: p.metadata_json?.published === true || p.status === "published",
        })),
      };
    }
    case "bizList": {
      // Real: { businesses: [{id,name,industry,description,status,pinned,settings,...}] }
      const rows = Array.isArray(data.businesses) ? data.businesses : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((b: any) => ({
          ...camelizeRow(b),
          archived: b.status === "archived" || b.archived === true,
        })),
      };
    }
    case "projCreate":
    case "projUpdate":
    case "bizCreate":
    case "bizUpdate": {
      // Real writes return { project } / { business }; screens read the entity fields.
      const entity = data.project ?? data.business;
      return entity ? { ...data, ...camelizeRow(entity), id: entity.id } : data;
    }
    case "execRuns": {
      // Real execution.monitor.list: { runs, jobs, steps } — steps carry tool_key
      // per run, and the attempt figures live on the job rows, not the run.
      const runs = Array.isArray(data.runs) ? data.runs : data.items;
      if (!Array.isArray(runs)) return { ...data, items: [] };
      const steps = Array.isArray(data.steps) ? data.steps : [];
      const jobs = Array.isArray(data.jobs) ? data.jobs : [];
      return {
        ...data,
        items: runs.map((r: any) => {
          const own = jobs.filter((j: any) => j.run_id === r.id);
          const attempt = own.reduce((m: number, j: any) => Math.max(m, Number(j.attempt_count ?? j.attemptCount ?? 0) || 0), 0);
          const ceiling = own.reduce((m: number, j: any) => Math.max(m, Number(j.max_attempts ?? j.maxAttempts ?? 0) || 0), 0);
          return {
            ...camelizeRow(r),
            title: r.request_text ?? r.title ?? "JD run",
            // Only report a figure the server actually recorded; a blank cell is
            // honest, an invented 0 implies the run was never attempted.
            attempts: attempt || undefined,
            maxAttempts: ceiling || undefined,
            steps: steps.filter((s: any) => s.run_id === r.id).map((s: any) => humanTool(s.tool_key ?? s.toolKey)),
          };
        }),
      };
    }
    case "workforce": {
      // Real workforce.control.snapshot: { employees, teams, members, assignments, ... }
      const emps = Array.isArray(data.employees) ? data.employees : data.items;
      if (!Array.isArray(emps)) return { ...data, items: [] };
      const teamName = new Map((Array.isArray(data.teams) ? data.teams : []).map((t: any) => [t.id, t.name]));
      return {
        ...data,
        items: emps.map((e: any) => {
          const c = camelizeRow(e);
          return {
            ...c,
            name: c.displayName ?? c.name ?? "Specialist",
            team: c.department ?? (e.team_id ? teamName.get(e.team_id) : undefined) ?? c.roleTitle ?? "",
            status: c.lifecycleState ?? c.status ?? "active",
          };
        }),
      };
    }
    case "usage": {
      // Real usage.summary: { summary: { runs, total_tokens, ... }, byDay, byModel }
      const s = data.summary ?? {};
      return {
        ...data,
        items: [],
        credits: "shadow",
        rounds: s.runs ?? 0,
        shadowMinutes: 0,
        totalTokens: s.total_tokens ?? s.totalTokens ?? 0,
        reportedRuns: s.reported_runs ?? s.reportedRuns ?? 0,
      };
    }
    case "connectors": {
      // Real: { servers: [{id,name,host,status,oauth_provider_id,grant:{access_level,...}}] }
      const rows = Array.isArray(data.servers) ? data.servers : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((s: any) => {
          const r = camelizeRow(s);
          const prov = String(s.oauth_provider_id ?? "");
          const providerId = prov.startsWith("token:") ? prov.slice(6) : prov || undefined;
          const setup = prov.startsWith("token:") ? "API key" : prov ? "Sign-in" : "MCP gateway";
          return {
            ...r,
            providerId,
            area: "Connected services",
            setup,
            guide: "",
            grant: r.grant?.accessLevel ?? r.grant?.access_level ?? "read_only",
          };
        }),
      };
    }
    case "approvals": {
      // Real: { approvals: [{id,server_id,tool_name,arguments,status,expires_at,...}] }
      const rows = Array.isArray(data.approvals) ? data.approvals : data.items;
      if (!Array.isArray(rows)) return { ...data, items: [] };
      return {
        ...data,
        items: rows.map((a: any) => ({
          ...camelizeRow(a),
          approvalId: a.id,
          provider: a.server_name ?? a.server_id ?? "JD connector",
          tool: a.tool_name ?? a.tool,
          args: a.arguments ?? a.args,
          expires: a.expires_at ?? a.expires,
        })),
      };
    }
    case "skills": {
      // Real: {catalog:{skills:[...],versions,imports,reviews}} → UI {items:[{id,name,source,version,status,notes,hash,importer,...}]}
      const catalog = data.catalog ?? data;
      const skills = Array.isArray(catalog.skills) ? catalog.skills : [];
      const versions = Array.isArray(catalog.versions) ? catalog.versions : [];
      const imports = Array.isArray(catalog.imports) ? catalog.imports : [];
      const bySkill = new Map(versions.map((v: any) => [v.skill_id ?? v.skillId, v]));
      const byImport = new Map(imports.map((i: any) => [i.skill_id ?? i.skillId, i]));
      return {
        ...data,
        items: skills.map((s: any) => {
          const v: any = bySkill.get(s.id) || {};
          const imp: any = byImport.get(s.id) || {};
          return {
            id: s.id,
            name: s.name,
            source: s.source ?? "catalogue",
            version: s.currentVersion ?? v.version ?? v.current_version ?? "",
            status: s.status ?? "draft",
            notes: v.note ?? s.notes ?? "",
            hash: v.contentHash ?? s.hash ?? s.package_hash ?? s.packageHash ?? "",
            importer: imp.importedBy ?? s.importer ?? "",
          };
        }),
      };
    }
    case "runs": {
      // Real agent.hire.list: {hiring:{...hires}} → UI {items:[{id,requestId,kind,role,status,cadence,delivered,max,brief,reason,report,createdAt}],credits}
      const hiring = data.hiring ?? data;
      const hires = Array.isArray(hiring.hires) ? hiring.hires : [];
      return {
        ...data,
        items: hires.map((h: any) => ({
          id: h.id ?? h.hire_id,
          requestId: h.requestId ?? h.request_id ?? null,
          kind: h.kind ?? (h.repeating || h.cadence === "continuous" ? "plan" : "run"),
          role: h.role ?? h.specialist ?? h.specialist_role ?? "",
          status: h.status ?? "pending",
          cadence: h.cadence ?? "",
          delivered: h.delivered ?? h.reports_done ?? h.rounds_dispatched ?? h.rounds_completed ?? 0,
          max: h.max ?? h.max_reports_total ?? h.rounds ?? 0,
          brief: h.brief ?? "",
          reason: hireReason(h),
          report: h.report ?? null,
          createdAt: h.createdAt ?? h.created_at ?? "",
        })),
        credits: availableWorkCredits(hiring.work_credit) ?? hiring.credits ?? "—",
      };
    }
    case "hiring": {
      // Real hiring.pipeline.get → UI shape
      return {
        ...data,
        enabled: data.enabled ?? false,
        roles: Array.isArray(data.roles) ? data.roles.map((r: any) => ({
          id: String(r.id ?? r.roleId ?? ""),
          slug: r.slug ?? "",
          title: r.title ?? "",
          summary: r.summary ?? r.description ?? "",
          description: r.description ?? "",
          expectations: r.expectations ?? "",
          priceRange: r.priceRange ?? "",
          priceNote: r.priceNote ?? "",
          published: r.published === true || r.status === "published",
          status: r.status ?? "",
        })) : [],
        applications: Array.isArray(data.applications) ? data.applications.map((app: any) => ({
          id: String(app.id ?? app.applicationId ?? ""),
          roleId: String(app.roleId ?? ""),
          name: app.name ?? "",
          email: app.email ?? "",
          phone: app.phone ?? "",
          qualifications: app.qualifications ?? "",
          price: app.price ?? app.askingPrice ?? "",
          status: app.status ?? "new",
          messages: Array.isArray(app.messages) ? app.messages.map((m: any) => ({
            from: m.from ?? (m.sender === "candidate" ? "candidate" : "owner"),
            text: m.text ?? m.body ?? "",
            at: m.at ?? m.createdAt ?? m.created_at ?? "",
          })) : [],
        })) : [],
        hires: Array.isArray(data.hires) ? data.hires.map((h: any) => ({
          id: String(h.id ?? ""),
          applicationId: String(h.applicationId ?? ""),
          roleId: String(h.roleId ?? ""),
          name: h.name ?? "",
          status: h.status ?? "",
          quota: h.quota ?? {},
          progress: h.progress ?? 0,
          entries: Array.isArray(h.entries) ? h.entries : [],
        })) : [],
      };
    }
    case "billing": {
      return normalizeBilling(data);
    }
    case "cloudGet": {
      // Real cloud.overview → UI normalise tables/usage/optOuts/plan/quote
      const tables = Array.isArray(data.tables) ? data.tables : [];
      const usage = data.usage ?? {};
      const plan = typeof data.plan === "string" ? data.plan : (data.plan?.key ?? "free");
      const q = data.quote && typeof data.quote === "object" ? data.quote : null;
      return {
        ...data,
        business: data.business ?? { id: "", name: "" },
        tables: tables.map((t: any) => ({
          id: t.id,
          name: t.name,
          systemKey: t.systemKey ?? t.system_key ?? null,
          count: t.row_count ?? t.count ?? 0,
          columns: Array.isArray(t.columns) ? t.columns.map((c: any) => ({
            ...camelizeRow(c),
            name: c.name ?? c.key,
            label: c.label ?? c.name ?? c.key,
            options: Array.isArray(c.options) ? c.options : undefined,
          })) : [],
        })),
        usage: {
          rows: usage.rows ?? 0,
          rowLimit: usage.row_limit ?? usage.rowLimit ?? 0,
          tables: usage.tables ?? 0,
          ...(usage.emails30d !== undefined || usage.emails_sent_30d !== undefined ? { emails30d: usage.emails30d ?? usage.emails_sent_30d } : {}),
          ...(usage.searches24h !== undefined || usage.searches_24h !== undefined ? { searches24h: usage.searches24h ?? usage.searches_24h } : {}),
        },
        optOuts: Array.isArray(data.optOuts) ? data.optOuts : (Array.isArray(data.opt_outs) ? data.opt_outs : []),
        plan,
        quote: q ? {
          ...q,
          id: q.id ?? q.quote_id,
          plan: q.plan ?? q.plan_key,
          planName: q.planName ?? q.plan_name,
          expires: q.expires ?? q.expires_at,
          amountMinor: q.amountMinor ?? q.amount_minor,
        } : null,
      };
    }
    case "rowsList": {
      // Real cloud.rows.list → {rows:[{id,data:{...},source,...}],total}
      const rows = Array.isArray(data.rows) ? data.rows : [];
      return {
        ...data,
        // Keep row keys exactly as the table's column keys (snake_case).
        rows: rows.map((r: any) => (r && r.data && typeof r.data === "object" ? { ...r.data, id: r.id } : r)),
        total: data.total ?? 0,
      };
    }
    case "outreach": {
      // Real outreach.kit.get → normalise optOuts arrays
      return {
        ...data,
        optOuts: Array.isArray(data.optOuts) ? data.optOuts : [],
        emails: Array.isArray(data.emails) ? data.emails : [],
        posts: Array.isArray(data.posts) ? data.posts : [],
        prospects: Array.isArray(data.prospects) ? data.prospects : [],
      };
    }
    case "platform": {
      // Real jd-business-platform list → {items:[row]} where each kind has its own columns.
      const items = Array.isArray(data.items) ? data.items : [];
      return {
        ...data,
        items: items.map((r: any) => {
          const period = r.period_start && r.period_end ? `${r.period_start} → ${r.period_end}` : "";
          return {
            id: r.id,
            name: r.name ?? r.title ?? r.category ?? r.description ?? "",
            detail: [r.description, r.email, r.amount, r.stage, r.customer_type, period].filter((x: any) => x !== undefined && x !== null && x !== "").join(" · "),
            status: r.status ?? r.stage ?? r.extraction_status ?? "",
          };
        }),
      };
    }
    case "platformRevenue":
    case "platformKpi":
    case "platformForecast":
    case "platformHealth":
    case "platformGenerateReport":
    case "platformSla":
    case "platformSlaSave":
    case "platformIntegrations":
      return data;
    case "workflows": {
      // Real workflow.draft.list → {workflows,versions,execution_enabled:false}
      const wfs = Array.isArray(data.workflows) ? data.workflows : [];
      const versions = Array.isArray(data.versions) ? data.versions : [];
      const latestVersion = (w: any) => versions
        .filter((v: any) => v.workflow_id === w.id)
        .sort((a: any, b: any) => Number(b.version_no ?? 0) - Number(a.version_no ?? 0))[0];
      return {
        ...data,
        items: wfs.map((w: any) => {
          const v: any = latestVersion(w) ?? {};
          const nodes = Array.isArray(v.definition_json?.nodes) ? v.definition_json.nodes : [];
          const steps = Array.isArray(w.steps) ? w.steps : nodes.map((n: any) => n?.config?.task || n?.config?.action || n?.type).filter(Boolean);
          return {
            id: w.id,
            name: w.title ?? w.name ?? "",
            version: w.latest_version_no ?? w.version ?? 0,
            status: w.status ?? "draft",
            steps,
            expectedVersion: w.expected_version ?? w.expectedVersion ?? 0,
            versionId: w.latest_version_id ?? w.versionId ?? v.id ?? null,
          };
        }),
        executionEnabled: data.execution_enabled ?? data.executionEnabled ?? false,
      };
    }
    case "schedules": {
      // Real operations.schedule.list → {schedules:[{id,title,frequency,local_time,timezone,priority,assigned_to,active}]}
      const rows = Array.isArray(data.schedules) ? data.schedules : (Array.isArray(data.items) ? data.items : []);
      return {
        ...data,
        items: rows.map((s: any) => {
          const r = camelizeRow(s);
          return {
            ...r,
            time: r.localTime ?? r.time ?? "",
            assignee: r.assignedTo ?? r.assignee ?? (r.autoAssign ? "Auto-assign" : ""),
            paused: s.paused !== undefined ? !!s.paused : (s.active !== undefined ? !s.active : !!r.paused),
          };
        }),
      };
    }
    case "tasks": {
      // Real operations.task.list → {tasks:[...]} (no top-level members list)
      const items = Array.isArray(data.items) ? data.items : [];
      return {
        ...data,
        members: Array.isArray(data.members) ? data.members : [],
        items: items.map((t: any) => ({
          ...camelizeRow(t),
          assignee: t.assigned_to ? String(t.assigned_to) : "",
          history: Array.isArray(t.history) ? t.history : [],
          members: Array.isArray(t.members) ? t.members : [],
        })),
      };
    }
    case "intelligence": {
      // Real intelligence.snapshot → server-computed findings (business data).
      if (Array.isArray(data.findings)) {
        return { ...data, findings: data.findings.map((f: any) => ({ title: String(f.title ?? ""), basis: String(f.basis ?? "") })) };
      }
      const findings: any[] = [];
      const snap = data.snapshot ?? data;
      const describe = (v: any) => (v && typeof v === "object" ? JSON.stringify(v) : String(v));
      if (snap.people) findings.push({ title: "People", basis: describe(snap.people) });
      if (snap.finance) findings.push({ title: "Finance", basis: describe(snap.finance) });
      if (snap.performance) findings.push({ title: "Performance", basis: describe(snap.performance) });
      if (snap.operations) findings.push({ title: "Operations", basis: describe(snap.operations) });
      if (snap.communications) findings.push({ title: "Communications", basis: describe(snap.communications) });
      return { ...data, findings: findings.length ? findings : [] };
    }
    case "blueprint": {
      // Real organisation.blueprints.list → normalise blueprint_json into sections
      const bps = Array.isArray(data.blueprints) ? data.blueprints : [];
      return {
        ...data,
        items: bps.map((bp: any) => {
          let sections: any[] = [];
          try { sections = bp.blueprint_json?.departments ? Object.values(bp.blueprint_json.departments) : []; } catch { sections = []; }
          return {
            id: bp.id,
            title: bp.title ?? "",
            industry: bp.industry ?? "",
            status: bp.status ?? "",
            sections: Array.isArray(sections) ? sections : [],
            createdAt: bp.createdAt ?? bp.created_at ?? "",
            updatedAt: bp.updatedAt ?? bp.updated_at ?? "",
          };
        }),
      };
    }
    case "capabilities": {
      // Real capabilities.report → normalise to items
      const cap = data.capabilities ?? data.items ?? [];
      return {
        ...data,
        items: Array.isArray(cap) ? cap.map((c: any) => ({
          name: c.name ?? "",
          status: c.status ?? "",
          note: c.note ?? "",
        })) : [],
      };
    }
    case "registry": {
      // Real registry.read → normalise to items
      const reg = data.registry ?? data;
      const agents = Array.isArray(reg.agents) ? reg.agents : [];
      return {
        ...data,
        items: agents.map((a: any) => ({
          id: a.id ?? "",
          name: a.name ?? "",
          version: a.version ?? a.current_version ?? "",
          evaluation: a.evaluation ?? "",
          review: a.review ?? "",
          authority: a.authority ?? "",
        })),
      };
    }
    case "foundation": {
      // Real foundation.list → {documents:[...]} (NOT versions/departments)
      const docs = Array.isArray(data.documents) ? data.documents : [];
      return {
        ...data,
        items: docs.map((d: any) => ({
          id: d.id ?? "",
          kind: d.kind ?? "",
          title: d.title ?? "",
          currentVersion: d.current_version ?? d.currentVersion ?? 0,
          createdAt: d.createdAt ?? d.created_at ?? "",
        })),
      };
    }
    case "notifications": {
      // Real notifications.get → flatten data.settings to top-level fields
      const settings = data.settings ?? data;
      return {
        ...data,
        ...settings,
        settings: undefined,
      };
    }
    case "publicRole": {
      // Real public-careers role {slug}: {ok:true,data:[{id,title,summary,...}]}
      // UI ApplyPage expects {role:{title,summary,description,...}, organisation}
      const row = Array.isArray(data.data) ? data.data[0] : (data.data ?? {});
      const ok = data.ok === false ? false : true;
      return {
        ok,
        error: data.error ?? undefined,
        role: {
          id: String(row?.id ?? ""),
          slug: row?.slug ?? "",
          title: row?.title ?? "",
          summary: row?.summary ?? row?.description ?? "",
          description: row?.description ?? "",
          expectations: row?.expectations ?? "",
          priceRange: row?.priceRange ?? row?.price_min ?? "",
          priceNote: row?.priceNote ?? row?.price_note ?? "",
          published: row?.published === true || row?.status === "published",
          status: row?.status ?? "",
        },
        organisation: row?.org_name ?? row?.organisation ?? row?.orgName ?? "",
      };
    }
    case "publicThread": {
      // Real public-careers thread {token} → {ok:true,application:{id,status,...},role:{title,slug},messages:[{id,sender,sender_name,body,created_at}]}
      // UI Thread expects {status,messages:[{from,text,at}]}
      const app = data.application ?? {};
      const role = data.role ?? {};
      return {
        ok: data.ok === false ? false : true,
        error: data.error ?? undefined,
        status: app?.status ?? data.status ?? "",
        role: { id: String(role?.id ?? ""), title: role?.title ?? "", slug: role?.slug ?? "" },
        applicationId: app?.id ?? "",
        askingPrice: app?.asking_price ?? app?.askingPrice ?? "",
        messages: Array.isArray(data.messages) ? data.messages.map((m: any) => ({
          id: m.id ?? "",
          from: (m.sender === "candidate" || m.sender === "applicant") ? "candidate" : (m.from ?? "owner"),
          text: m.text ?? m.body ?? "",
          at: m.at ?? m.createdAt ?? m.created_at ?? "",
        })) : [],
      };
    }
    case "publicApply": {
      // Real public-careers submit: {ok:true,id,token}; UI reads r?.token
      return data;
    }
    case "publicMessage": {
      // Real public-careers message {ok:true,message}
      return data;
    }
    case "siteGet":
    case "siteSave":
    case "sitePublish":
    case "siteBuild": {
      // Real jd-site: {ok, site: {id, title, slug, files, notes, status, url, updatedAt}}
      return data;
    }
    case "sitePublic": {
      // Real jd-site public: {ok, site: {title, html}}
      return data;
    }
    case "teamGet": {
      // Real jd-team get: {ok, canManage, you, members, messages, memos, invites, key}
      return {
        ...data,
        members: Array.isArray(data.members) ? data.members.map((m: any) => ({ ...camelizeRow(m), isYou: m.isYou ?? m.is_you ?? false })) : [],
        messages: Array.isArray(data.messages) ? data.messages.map((m: any) => ({ id: m.id, authorId: m.authorId ?? m.author_id, authorName: m.authorName ?? m.author_name, body: m.body, at: m.at ?? m.created_at, mine: m.mine ?? false })) : [],
        memos: Array.isArray(data.memos) ? data.memos.map((m: any) => ({ id: m.id, title: m.title, body: m.body, authorName: m.authorName ?? m.created_by_name ?? m.author_name ?? "", updatedAt: m.updatedAt ?? m.updated_at ?? m.created_at })) : [],
        invites: Array.isArray(data.invites) ? data.invites.map((i: any) => ({ id: i.id, email: i.email, role: i.role, status: i.status, createdAt: i.createdAt ?? i.created_at })) : [],
      };
    }
    case "overview": {
      // Real operations.overview: {counts: {"Open tasks": N, ...}, recent: [{id, action, actor, at}]}
      return data;
    }
    case "hiring": {
      // Real hiring.pipeline.get: {roles: [{id, title, status, ...}], applications: [...], hires: [...], quotas: [...]}
      const roles = Array.isArray(data.roles) ? data.roles : [];
      const apps = Array.isArray(data.applications) ? data.applications : [];
      return {
        ...data,
        roles: roles.map((r: any) => camelizeRow(r)),
        applications: apps.map((a: any) => camelizeRow(a)),
      };
    }
    case "inbox": {
      // Real inbox.list: {items: [{id, text, at, read, route}]}
      const items = Array.isArray(data.items) ? data.items : [];
      return {
        ...data,
        items: items.map((n: any) => ({
          id: n.id, text: n.text, at: n.at ?? n.created_at, read: n.read ?? !!n.read_at, route: n.route ?? n.link_page ?? null,
        })),
      };
    }
    case "audit": {
      // Real audit.list: {items: [{id, at, actor, action, entity, ...}]}
      return data;
    }
    case "notifications": {
      // Real notifications.get: {settings: {...}}
      return data;
    }
    case "hireQuote": {
      // Real agent.hire.quote: {rounds, rateMinorPerHour, roundSeconds, dailyCapSeconds, endsAt, plan, estimatedAmountMinor, currency, credits, sufficient}
      return data;
    }
    case "hireControl": {
      // Real agent.hire.control: {hire: {hire_id, status, ...}, round}
      return data;
    }
    case "runReport": {
      // Real agent.hire.report: {title, body, at} or {error}
      return data;
    }
    case "cloudQuote": {
      // Real cloud.plan.quote: pass through
      return data;
    }
    case "platformRevenue":
    case "platformKpi":
    case "platformForecast":
    case "platformHealth": {
      // Business platform analytics: pass through (UI reads specific fields)
      return data;
    }
    case "platform": {
      // Real list: {items: [...]}
      const pItems = Array.isArray(data.items) ? data.items : [];
      return { ...data, items: pItems.map((r: any) => camelizeRow(r)) };
    }
    case "platformIntegrations": {
      // Real integration.catalog: {integrations, service_checks, service_alerts}
      return data;
    }
    case "reviewCentre": {
      // Real approvals.list: {approvals: [{id, run_id, requested_by, status, reason, title, action_key, risk_level, proposal_json, audience_text, execution_status, execution_result_json, decision_note, decided_by, decided_at, expires_at, created_at}]}
      const approvals = Array.isArray(data.approvals) ? data.approvals : [];
      return {
        ...data,
        approvals: approvals.map((a: any) => ({
          ...a,
          title: a.title ?? a.proposal_json?.title ?? null,
          reason: a.reason ?? "",
          action_key: a.action_key ?? null,
          risk_level: a.risk_level ?? null,
          proposal_json: a.proposal_json ?? null,
          audience_text: a.audience_text ?? null,
          execution_status: a.execution_status ?? "not_executed",
          execution_result_json: a.execution_result_json ?? null,
        })),
      };
    }
    case "reviewDecide": {
      // Real approvals.decide: {approval, execution: {status, jobId, message}, conversationId}
      return data;
    }
    case "connectorOAuthProviders": {
      // Real providers: {providers: [...]}
      return data;
    }
    case "connectorOAuthStart": {
      // Real start: {authorization_url, expires_at}
      return data;
    }
    case "settings": {
      // Real settings.get → flat map passes through
      return data;
    }
    case "permissions": {
      // Real permissions.get → pass through
      return data;
    }
    case "mail": {
      // Real mail.list → pass through
      return data;
    }
    default: {
      // Generic list adapter: many endpoints return { <plural>: [...] } with
      // snake_case rows while screens read `items` with camelCase fields.
      // Synthesise `items` (camelCased one level deep) so lists never crash
      // on `.map`/`.find`. Nested payloads like content_json are untouched.
      const out = { ...data };
      for (const key of LIST_KEYS) {
        const arr = out[key];
        if (Array.isArray(arr)) { out.items = arr.map(camelizeRow); break; }
      }
      // Screens also read named list fields directly (d.tables, d.versions…);
      // default every known list key to [] so a mismatched response renders an
      // empty state instead of crashing the tree.
      if (!Array.isArray(out.items)) out.items = [];
      for (const key of LIST_KEYS) if (out[key] === undefined) out[key] = [];
      return out;
    }
  }
}

const LIST_KEYS = [
  "items", "projects", "businesses", "conversations", "tasks", "runs", "jobs", "steps",
  "workflows", "schedules", "records", "rows", "messages", "approvals", "connectors",
  "servers", "tools", "hires", "roles", "applications", "skills", "specialists", "teams",
  "departments", "notifications", "entries", "results", "catalogue", "registry", "plans",
  "tables", "threads", "vacancies", "candidates", "memory", "memories", "documents",
  "files", "events", "logs", "log", "people", "members", "assignments", "proposals",
  "quotes", "children", "versions", "policies", "outbox", "transactions", "payments",
  "findings", "recent", "emails", "posts", "prospects", "activity", "optOuts", "optOutsList",
];

const camel = (s: string) => s.replace(/_([a-zA-Z0-9])/g, (_m, c: string) => c.toUpperCase());
const camelizeRow = (v: any): any =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v).map(([k, x]) => [camel(k), x]))
    : v;

export function liveInvoke(workspaceId: string | null): Invoke {
  return async (op, payload = {}) => {
    const c = OPS[op];
    if (!supabase) throw new UnavailableError("Supabase is not configured.");
    if (c.fn === "db") throw new UnavailableError(`“${c.action}” has not been mapped to a database method yet.`);
    if (c.fn !== "public-careers" && c.fn !== "manage-account" && c.fn !== "jd-site" && !workspaceId) throw new UnavailableError("No active workspace.");
    // A stable request id survives retries of the same intent so the server can
    // de-duplicate (e.g. duplicate hire approvals). It is taken from payload
    // request_id/requestId set by useActionWith, with a fresh UUID fallback.
    const requestId = requestIdFrom(payload);
    // Request-shape alignment for ops whose real contract differs from the
    // preview contract (see contracts.ts — entries still marked "assumed").
    // Every write gets the stable requestId injected; request metadata is stripped
    // from flat-payload writes (settings.save, notifications.save) so it never
    // reaches the server or leaks into non-UUID identifiers.
    let body: Payload = { ...payload, action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}) };
    let invokeFn = c.fn;
    if (c.write) {
      body = writeBody(c.fn, c.action, workspaceId, payload, requestId);
    }
    if (op === "historyList") {
      const { scope, scopeId, cursor, includeArchived, ...rest } = payload;
      body = {
        ...rest, action: c.action,
        ...(workspaceId ? { school_id: workspaceId } : {}),
        filter: includeArchived ? "all" : "active",
        ...(scope === "business" && scopeId ? { businessId: scopeId } : {}),
        ...(scope === "project" && scopeId ? { projectId: scopeId } : {}),
      };
    }
    if (op === "cloudDecide") {
      // Real actions are cloud.plan.approve / cloud.plan.decline / cloud.plan.cancel.
      const decision = payload.approve === false ? "cloud.plan.decline" : "cloud.plan.approve";
      body = { ...body, action: decision };
    }
    if (op === "cloudCancel") {
      // cloud.plan.cancel { businessId, confirm: true }
      body = { action: "cloud.plan.cancel", ...(workspaceId ? { school_id: workspaceId } : {}), businessId: payload.businessId, confirm: true };
    }
    if (op === "connectorGrant") {
      // Real grants.set expects { serverId, accessLevel, expiresAt }.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        serverId: payload.id ?? payload.serverId,
        accessLevel: payload.level ?? payload.accessLevel,
        expiresAt: payload.expires ? new Date(String(payload.expires)).toISOString() : (payload.expiresAt ?? null),
      };
    }
    if (op === "connectorDisconnect") {
      body = { action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}), serverId: payload.id ?? payload.serverId };
    }
    if (op === "approvalDecide") {
      // Real approvals.resolve expects { approvalId, decision: "approve"|"deny" }.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        approvalId: payload.id ?? payload.approvalId,
        decision: payload.approve === false || payload.decision === "deny" ? "deny" : "approve",
      };
    }
    if (op === "connectorConnect") {
      // Route to the real connect action the payload supports:
      //   url            → servers.register (operator-enabled custom MCP)
      //   token+provider → servers.token_connect (pasted-token presets)
      //   provider only  → servers.public_connect (keyless presets: exa, firecrawl)
      const providerId = payload.providerId ?? payload.provider;
      const token = payload.token ?? payload.bearerToken;
      const url = payload.url ?? payload.endpoint;
      const action = url ? "servers.register"
        : token && providerId ? "servers.token_connect"
        : providerId ? "servers.public_connect"
        : c.action;
      if (!providerId && !url) throw new UnavailableError("Choose a provider or server URL to connect.");
      if (providerId && !token && !url && !["exa", "firecrawl"].includes(String(providerId))) {
        throw new UnavailableError("This provider connects through sign-in, which is not available yet. Use a token preset or an HTTPS MCP URL.");
      }
      body = {
        action, ...(workspaceId ? { school_id: workspaceId } : {}),
        providerId, bearerToken: token, endpoint: url,
        name: payload.name ?? providerId, confirm: true,
      };
    }
    if (op === "connectorTokenSetup") {
      // servers.token_setup: reports whether secure token storage is ready for a provider preset.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        providerId: payload.providerId,
      };
    }
    if (op === "connectorTokenConnect") {
      // servers.token_connect: paste a bearer token for a hosted token preset.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        providerId: payload.providerId, bearerToken: payload.token ?? payload.bearerToken, confirm: true,
      };
    }
    if (op === "connectorAgent200Connect") {
      // servers.agent200_connect: connect the managed Agent200 MCP gateway.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        confirm: true,
      };
    }
    if (op === "connectorOAuthProviders") {
      // jd-connect-oauth "providers": lists configured OAuth providers.
      body = { action: c.action };
    }
    if (op === "connectorOAuthStart") {
      // jd-connect-oauth "start": begins provider sign-in and returns an authorization_url.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        providerId: payload.providerId, sharing: payload.sharing ?? "personal", confirm: true,
      };
    }
    if (op === "taskAssignExplicit") {
      // Explicit assignment: operations.task.assign {taskId, assigneeId}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        taskId: payload.id ?? payload.taskId,
        assigneeId: payload.assigneeId ?? payload.assignee,
      };
    }
    if (op === "taskAssign") {
      // Auto-assign: operations.task.auto_assign {taskId} (empty assignee)
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        taskId: payload.id ?? payload.taskId,
      };
    }
    if (op === "taskTransition") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        taskId: payload.id ?? payload.taskId,
        status: payload.to ?? payload.status,
      };
    }
    if (op === "taskCreate") {
      // Wrap in {task:{...}, idempotencyId}; map due→dueAt
      const { autoAssign, ...rest } = payload;
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        task: {
          title: rest.title,
          description: rest.description,
          department: rest.department,
          dueAt: rest.due ?? rest.dueAt,
          priority: rest.priority,
        },
        idempotencyId: rest.idempotencyId ?? requestId,
      };
      if (rest.autoAssign) {
        // Fall through handled by UI calling taskAssign after create
      }
    }
    if (op === "workflowSave") {
      // Build a valid workflow definition from UI steps
      const { id, name, steps, ...rest } = payload;
      const nodes: any[] = [];
      const edges: any[] = [];
      let nodeId = 0, edgeId = 0;
      const addNode = (type: string, config: any) => { const n = `node_${++nodeId}`; nodes.push({ id: n, type, config }); return n; };
      const addEdge = (s: string, t: string, label?: string) => { const e = `edge_${++edgeId}`; edges.push({ id: e, source: s, target: t, ...(label ? { label } : {}) }); };
      const trig = addNode("trigger", { event: "manual" });
      let prev = trig;
      (Array.isArray(steps) ? steps : []).forEach((step: any) => {
        const act = addNode("action", { action: "create_task", task: String(step || "") });
        addEdge(prev, act);
        prev = act;
      });
      addEdge(prev, addNode("end", {}));
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        workflowId: id,
        expectedVersion: Number.isInteger(rest.expectedVersion) ? rest.expectedVersion : 0,
        definition: { name: name ?? "", description: rest.description ?? "", nodes, edges, version: rest.version },
      };
    }
    if (op === "workflowSubmit") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        workflowId: payload.id ?? payload.workflowId,
        versionId: payload.versionId,
      };
    }
    if (op === "workflowActivate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        workflowId: payload.id ?? payload.workflowId,
        ...(payload.approvalId ? { approvalId: payload.approvalId } : {}),
      };
    }
    if (op === "workflowRun") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        workflowId: payload.id ?? payload.workflowId,
      };
    }
    if (op === "scheduleSave") {
      // Real operations.schedule.create reads payload.schedule {title, frequency, localTime, timezone, weekdays, ...}.
      const assignee = typeof payload.assignee === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(payload.assignee) ? payload.assignee : null;
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        schedule: {
          title: payload.title,
          frequency: payload.frequency,
          priority: payload.priority,
          localTime: payload.time ?? payload.localTime,
          timezone: payload.timezone,
          weekdays: Array.isArray(payload.weekdays) ? payload.weekdays : [1, 2, 3, 4, 5],
          assignedTo: assignee,
          autoAssign: !assignee,
        },
      };
    }
    if (op === "scheduleToggle") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        scheduleId: payload.id ?? payload.scheduleId,
        active: payload.paused === false ? true : payload.active ?? !payload.paused,
      };
    }
    if (op === "hireControl") {
      // Route by command: pause/resume/stop/add_work → separate server actions
      const command = payload.command;
      const actionMap: Record<string, string> = {
        pause: "agent.hire.pause", resume: "agent.hire.resume", stop: "agent.hire.stop", add_work: "agent.hire.add_work",
      };
      const realAction = actionMap[command] ?? c.action;
      body = {
        action: realAction, ...(workspaceId ? { school_id: workspaceId } : {}),
        hireId: payload.id ?? payload.hireId,
        confirm: true,
        requestId: requestId,
        ...(command === "add_work" ? { work: payload.item ?? payload.work } : {}),
      };
    }
    if (op === "runReport") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        hireId: payload.id ?? payload.hireId,
      };
    }
    if (op === "hire") {
      // agent.hire.create requires confirm/requestId/specialist/brief/cadence etc.
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        confirm: true,
        requestId: requestId,
        specialist: payload.specialist ?? payload.role,
        brief: payload.brief ?? "",
        cadence: payload.cadence ?? "once",
        roundSeconds: payload.roundSeconds,
        dailyCapSeconds: payload.dailyCapSeconds,
        endsAt: payload.endsAt,
        timezone: payload.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
        rateMinorPerHour: payload.rateMinorPerHour,
        businessId: payload.businessId || undefined,
      };
    }
    if (op === "hireQuote") {
      // Map UI payload to agent.hire.quote: specialist, cadence, days, cap, brief
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        specialist: payload.specialist ?? payload.role,
        cadence: payload.cadence,
        days: payload.days,
        cap: payload.cap,
        brief: payload.brief,
        roundSeconds: payload.roundSeconds,
      };
    }
    if (op === "registryControl") {
      // Route registry actions: request_grant/approve/revoke/grant etc.
      const command = payload.command ?? payload.actionSuffix;
      const actionMap: Record<string, string> = {
        request_grant: "registry.execution.request_grant",
        approve: "registry.execution.approve",
        reject: "registry.execution.reject",
        grant: "registry.execution.grant",
        revoke: "registry.execution.revoke",
        evaluate: "registry.evaluate",
        save: "registry.save",
        request_review: "registry.request_review",
        publish: "registry.publish",
        suspend: "registry.suspend",
      };
      const realAction = actionMap[command] ?? c.action;
      body = {
        action: realAction, ...(workspaceId ? { school_id: workspaceId } : {}),
        agentId: payload.id ?? payload.agentId,
        confirm: true,
        requestId: requestId,
        expectedVersion: Number.isInteger(payload.expectedVersion) ? payload.expectedVersion : 0,
        note: payload.note ?? "",
        ...(payload.evaluationId ? { evaluationId: payload.evaluationId } : {}),
        ...(payload.approvalId ? { approvalId: payload.approvalId } : {}),
      };
    }
    if (op === "workforceBudget") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        employeeId: payload.id ?? payload.employeeId,
        expectedVersion: Number.isInteger(payload.expectedVersion) ? payload.expectedVersion : 0,
        budgetMicros: payload.budgetMicros ?? Math.round(Number(payload.budget ?? 0) * 1e6),
        rateMicrosPerHour: payload.rateMicrosPerHour ?? Math.round(Number(payload.ratePerHour ?? 0) * 1e6),
      };
    }
    if (op === "workforceControl") {
      // Route: pause/resume/retire → workforce.control; request_cancel → workforce.assignment.cancel
      const command = payload.command;
      const actionMap: Record<string, string> = {
        pause: "workforce.control", resume: "workforce.control", retire: "workforce.control",
        request_cancel: "workforce.assignment.cancel",
      };
      const realAction = actionMap[command] ?? c.action;
      if (realAction === "workforce.assignment.cancel") {
        body = {
          action: realAction, ...(workspaceId ? { school_id: workspaceId } : {}),
          assignmentId: payload.id ?? payload.assignmentId,
          requestId: requestId,
        };
      } else {
        body = {
          action: realAction, ...(workspaceId ? { school_id: workspaceId } : {}),
          requestId: requestId,
          targetId: payload.id ?? payload.targetId,
          targetKind: payload.targetKind ?? "employee",
          operation: command,
        };
      }
    }
    if (op === "workforceAssignmentCancel") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        assignmentId: payload.id ?? payload.assignmentId,
        requestId: requestId,
      };
    }
    if (op === "connectorRevoke") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        serverId: payload.id ?? payload.serverId,
      };
    }
    if (op === "platformCreate") {
      // Real jd-business-platform create: {kind, record} with per-kind fields.
      // The UI sends a complete record per module; the legacy name/detail path is kept for callers without one.
      const { module, name, detail, record, ...rest } = payload;
      const kindMap: Record<string, string> = {
        CRM: "customers", Sales: "opportunities", Expenses: "expenses", Contracts: "contracts",
        Support: "support", Documents: "documents", "Cash flow": "cashflow", Budgets: "budgets",
      };
      const kind = kindMap[module ?? ""] ?? "";
      if (!kind) throw new UnavailableError("This module is not available yet.");
      const built = record && typeof record === "object" && !Array.isArray(record)
        ? record
        : { ...(detail !== undefined ? { description: detail } : {}), ...(name !== undefined ? { name } : {}), ...rest };
      body = {
        action: "create", ...(workspaceId ? { school_id: workspaceId } : {}),
        kind, record: built,
      };
      invokeFn = "jd-business-platform";
    }
    if (op === "checkout") {
      // Route plan keys: builder plans → billing.checkout.create, work-credit packs → billing.work_credit.checkout
      const { key, planKey, packKey } = payload;
      const packKeys = ["work_10", "work_40"];
      if (packKeys.includes(key ?? planKey ?? packKey ?? "")) {
        body = {
          action: "billing.work_credit.checkout", ...(workspaceId ? { school_id: workspaceId } : {}),
          requestId: requestId,
          packKey: key ?? planKey ?? packKey,
        };
        invokeFn = "jd-billing";
      } else {
        body = {
          action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
          requestId: requestId,
          planKey: key ?? planKey,
        };
      }
    }
    if (op === "verify") {
      // billing.checkout.verify {reference}; strip non-UUID request_id
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        reference: payload.reference,
      };
    }
    if (op === "trial") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
      };
    }
    if (op === "trialCancel") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
      };
    }
    if (op === "notificationsSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        ...stripWriteMeta(payload),
      };
    }
    if (op === "settingsSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        ...stripWriteMeta(payload),
      };
    }
    if (op === "bizCreate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        name: payload.name,
        industry: payload.industry,
        description: payload.summary ?? payload.description,
      };
    }
    if (op === "bizUpdate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.id ?? payload.businessId,
        ...(payload.summary !== undefined ? { description: payload.summary } : {}),
        ...(payload.name !== undefined ? { name: payload.name } : {}),
        ...(payload.industry !== undefined ? { industry: payload.industry } : {}),
      };
    }
    if (op === "projCreate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        name: payload.name,
        businessId: payload.businessId,
        description: payload.summary ?? payload.description,
      };
    }
    if (op === "projUpdate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        projectId: payload.id ?? payload.projectId,
        patch: { ...payload.patch },
      };
      if (body.patch.name !== undefined) body.patch.name = body.patch.name;
      if (body.patch.pinned !== undefined) body.patch.pinned = body.patch.pinned;
      if (body.patch.archived !== undefined) body.patch.status = body.patch.archived ? "archived" : "active";
      if (body.patch.published !== undefined) body.patch.published = body.patch.published;
    }
    if (op === "memSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        content: payload.fact ?? payload.content,
      };
    }
    if (op === "memForget") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        memoryId: payload.id ?? payload.memoryId,
        businessId: payload.businessId,
      };
    }
    if (op === "bizSettings") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        settings: payload.settings,
      };
    }
    if (op === "cloudTableSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        tableId: payload.tableId,
        name: payload.name,
        description: payload.description,
        // The database wants { key, label, type } with types select/checkbox.
        columns: Array.isArray(payload.columns) ? payload.columns.map((c: any) => {
          const key = String(c.key ?? c.name ?? "").trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^[^a-z]+/, "").slice(0, 40) || "column";
          const type = c.type === "boolean" ? "checkbox" : c.type === "choice" ? (Array.isArray(c.options) && c.options.length ? "select" : "text") : c.type;
          return {
            key,
            label: String(c.label ?? c.name ?? key).replace(/_/g, " ").trim().slice(0, 60) || key,
            type,
            ...(type === "select" ? { options: c.options } : {}),
          };
        }) : payload.columns,
      };
    }
    if (op === "rowsSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        tableId: payload.tableId,
        rows: payload.rows,
        source: payload.source ?? "manual",
        sourceRef: payload.sourceRef,
      };
    }
    if (op === "rowsDelete") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        tableId: payload.tableId,
        ids: payload.ids,
        confirm: true,
      };
    }
    if (op === "optOut") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        addresses: Array.isArray(payload.addresses) ? payload.addresses : [payload.email],
        remove: payload.remove ?? !payload.optedOut,
        reason: payload.reason ?? (payload.optedOut ? "owner" : "unsubscribed"),
        confirm: payload.remove === true ? true : undefined,
      };
    }
    if (op === "cloudQuote") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        businessId: payload.businessId,
        plan: payload.plan,
        source: payload.source ?? "cloud",
      };
    }
    if (op === "cloudDecide") {
      // Already handled above; add confirm
      body = {
        ...body,
        confirm: true,
      };
    }
    if (op === "skillUpload") {
      // skills.import.create {confirm,requestId,filename}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        filename: payload.filename,
      };
    }
    if (op === "skillInspect") {
      // skills.import.complete {confirm,requestId,importId}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        importId: payload.importId,
      };
    }
    if (op === "skillReview") {
      // skills.decide {skillId,expectedVersion,decision,note,requestId,confirm}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        skillId: payload.id ?? payload.skillId,
        expectedVersion: Number.isInteger(payload.expectedVersion) ? payload.expectedVersion : 0,
        decision: payload.decision === "rejected" ? "reject" : "approve",
        note: payload.note ?? "Requested from Skills workspace.",
      };
    }
    if (op === "skillLifecycle") {
      // skills.publish/lifecycle {skillId,expectedVersion,note,requestId,confirm,lifecycleAction}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        skillId: payload.id ?? payload.skillId,
        expectedVersion: Number.isInteger(payload.expectedVersion) ? payload.expectedVersion : 0,
        note: payload.note ?? "Requested from Skills workspace.",
        lifecycleAction: payload.status === "deprecated" ? "deprecate" : payload.status === "revoked" ? "revoke" : "publish",
      };
    }
    if (op === "discoveryStart") {
      // discovery.start {confirm,requestId,idea} - drop role/mode/ceiling
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        idea: payload.idea ?? payload.goal,
      };
    }
    if (op === "discoveryDecide") {
      // discovery.decide {confirm,requestId,sessionId,decision,note}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        sessionId: payload.sessionId,
        decision: payload.approve === false ? "decline" : "approve",
        note: payload.note ?? "Decided from Skills workspace.",
      };
    }
    if (op === "discoveryProceed") {
      // discovery.proceed {confirm,requestId,sessionId}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        sessionId: payload.sessionId,
      };
    }
    if (op === "attachPrepare") {
      // chat.attachment.prepare {fileName,mimeType,byteSize}
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        fileName: payload.filename ?? payload.fileName,
        mimeType: payload.mime ?? payload.mimeType,
        byteSize: payload.size ?? payload.byteSize,
      };
    }
    if (op === "attachConfirm") {
      // chat.attachment.confirm {action,path} - not attachmentId
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        path: payload.path,
      };
    }
    if (op === "submit") {
      // submit remap: request_id→idempotencyKey, text→message, mode→executionMode, style→responseStyle
      const { request_id, text, mode, style, attachments, answerTo, scope, scopeId, ...rest } = payload;
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        idempotencyKey: requestId,
        message: text ?? "",
        executionMode: mode,
        responseStyle: style,
        attachmentIds: Array.isArray(attachments) ? attachments : [],
        ...(scope === "business" && scopeId ? { businessId: scopeId } : {}),
        ...(scope === "project" && scopeId ? { projectId: scopeId } : {}),
        ...rest,
      };
      // answerTo only when it's a valid UUID (not a block id)
      if (answerTo && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(answerTo))) {
        body.interaction = { messageId: answerTo };
      }
    }
    if (op === "jobCancel") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        jobId: payload.id ?? payload.jobId,
      };
    }
    if (op === "execRetry") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        jobId: payload.id ?? payload.jobId,
      };
    }
    if (op === "roleSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        ...payload,
      };
    }
    if (op === "roleDelete") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        id: payload.id,
      };
    }
    if (op === "appUpdate") {
      // Map UI status to server status via APP_STAGE
      const stageMap: Record<string, string> = { screening: "reviewing", interview: "negotiating", offer: "negotiating" };
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        id: payload.id,
        status: stageMap[payload.status] ?? payload.status,
      };
    }
    if (op === "appMessage") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        id: payload.id ?? payload.applicationId,
        text: payload.text ?? payload.body,
      };
    }
    if (op === "hireConvert") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        applicationId: payload.applicationId,
        metric: payload.metric,
        unit: payload.unit,
        target: payload.target,
        period: payload.period,
        method: payload.method,
        start: payload.start ?? null,
        end: payload.end ?? null,
      };
    }
    if (op === "quotaEntry") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        id: payload.id,
        value: payload.value,
        note: payload.note,
      };
    }
    if (op === "hireEnd") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        id: payload.id,
      };
    }
    if (op === "workspaceSwitch") {
      body = {
        action: c.action,
        requestId: requestId,
        workspaceId: payload.workspaceId ?? payload.id,
      };
    }
    if (op === "orgCreate") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        name: payload.name,
        address: payload.address,
        phone: payload.phone,
        industry: payload.industry,
      };
    }
    if (op === "accountSave") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        name: payload.name,
        phone: payload.phone,
      };
    }
    if (op === "maintenance") {
      // Only expire_approvals is supported
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        task: "expire_approvals",
      };
    }
    if (op === "permissionSet") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        role: payload.role,
        ...(payload.reset !== undefined ? { reset: payload.reset } : { key: payload.key, value: payload.value }),
      };
    }
    if (op === "inboxRead") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        ...(payload.id ? { id: payload.id } : {}),
      };
    }
    if (op === "mailDelete") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        ...(Array.isArray(payload.ids) ? { ids: payload.ids }
          : payload.olderThanDays !== undefined ? { olderThanDays: payload.olderThanDays }
          : { ids: [payload.id] }),
      };
    }
    if (op === "rowsList") {
      // Real cloud.rows.list uses limit/offset; the UI pages by fixed 25-row pages.
      const { page, limit, ...rest } = payload;
      const size = Number.isInteger(limit) ? Number(limit) : 25;
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        ...rest,
        limit: size,
        offset: Math.max(0, Number(page ?? 0)) * size,
      };
    }
    if (op === "platform") {
      // Real jd-business-platform list takes a kind, not a module label.
      const kindMap: Record<string, string> = {
        CRM: "customers", Sales: "opportunities", Expenses: "expenses", Contracts: "contracts",
        Support: "support", Documents: "documents", "Cash flow": "cashflow", Budgets: "budgets",
        Reports: "reports", "Executive report": "reports",
      };
      const kind = kindMap[payload.module ?? ""];
      if (!kind) throw new UnavailableError("This module is not available yet.");
      body = { action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}), kind };
    }
    if (op === "mailRetry") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        batch: payload.batch,
      };
    }
    if (op === "notificationsTest") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        digest: payload.digest === true,
      };
    }
    if (op === "proposalApprove") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        proposalId: payload.proposalId,
      };
    }
    if (op === "proposalDecline") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        confirm: true,
        proposalId: payload.proposalId,
      };
    }
    if (op === "convRename") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        conversationId: payload.id ?? payload.conversationId,
        title: payload.title,
      };
    }
    if (op === "convArchive") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        conversationId: payload.id ?? payload.conversationId,
        archive: true,
      };
    }
    if (op === "convDelete") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        conversationId: payload.id ?? payload.conversationId,
        delete: true,
      };
    }
    if (op === "branch") {
      body = {
        action: c.action, ...(workspaceId ? { school_id: workspaceId } : {}),
        requestId: requestId,
        conversationId: payload.id ?? payload.conversationId,
        ...(payload.messageId ? { messageId: payload.messageId } : {}),
      };
    }
    if (op === "publicApply") {
      body = {
        action: c.action,
        slug: payload.slug,
        name: payload.name,
        email: payload.email,
        phone: payload.phone,
        qualifications: payload.qualifications,
        asking_price: payload.price ?? payload.asking_price,
        price_note: payload.priceNote ?? payload.price_note,
      } as Payload;
    }
    if (op === "publicMessage") {
      body = {
        action: c.action,
        token: payload.token,
        body: payload.text ?? payload.body,
        ...(payload.senderName ? { sender_name: payload.senderName } : {}),
      };
    }
    const { data, error } = await supabase.functions.invoke(invokeFn, { body });
    if (error) {
      if (error instanceof FunctionsFetchError) {
        if (c.write) throw new UncertainError("The connection dropped before the server answered. The action may have run. Refresh and check before trying again.");
        throw new Error("Could not reach the server. Check your connection and retry.");
      }
      if (error instanceof FunctionsHttpError) {
        const body = await error.context.json().catch(() => null);
        const serverError = body && typeof body === "object"
          ? (typeof body.error === "string" ? body.error : typeof body.message === "string" ? body.message : "")
          : "";
        const code = body && typeof body === "object" && typeof body.code === "string" ? body.code : "";
        const friendly: Record<string, string> = {
          billing_checkout_pending_other: "You have another checkout still open. Finish it from the Paystack page, or wait 30 minutes for it to expire, then try again.",
          billing_checkout_in_progress: "A checkout is still starting. Wait a moment and try again.",
          billing_trial_active: "Your free trial is still active. Choose Cancel trial before you buy a plan.",
          billing_checkout_still_pending: "Paystack still shows your previous checkout as open. Finish it there, or try again in a few minutes.",
        };
        const msg = friendly[code] || serverError || `${c.fn} returned ${error.context.status}`;
        if (error.context.status === 404) throw new UnavailableError(msg);
        // A clear error answer from the server means the outcome is known. Mark it
        // uncertain only when the server failed without saying what happened.
        if (c.write && error.context.status >= 500 && !serverError) {
          throw new UncertainError("The server did not confirm whether that change was saved. Refresh and check before trying again.");
        }
        throw new Error(msg);
      }
      throw new Error(error.message);
    }
    if (data?.error) throw new Error(String(data.error));
    return normalizeLive(op, data);
  };
}

export const newRequestId = () => crypto.randomUUID();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** Resolve a stable request id from the payload, validating it as a UUID and
 *  falling back to a fresh id when missing or malformed. Retries of the same
 *  intent (via useActionWith) carry payload.request_id so the server can
 *  de-duplicate identical writes such as repeated hire approvals. */
export function requestIdFrom(payload: Payload): string {
  const raw = payload?.request_id ?? payload?.requestId;
  return typeof raw === "string" && UUID_RE.test(raw) ? raw : newRequestId();
}

/** Strip request metadata that the server must never persist. */
const stripWriteMeta = (p: Payload): Payload => {
  const { request_id, requestId, school_id, action, ...rest } = p;
  return rest;
};

/** Build a write body: inject stable requestId, school_id, action; strip meta. */
const writeBody = (_fn: string, action: string, workspaceId: string | null, payload: Payload, requestId: string): Payload => {
  const clean = stripWriteMeta(payload);
  return {
    action,
    ...(workspaceId ? { school_id: workspaceId } : {}),
    requestId,
    ...clean,
  };
};
