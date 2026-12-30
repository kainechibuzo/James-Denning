import { useCallback, useEffect, useState } from "react";
import { Plug } from "lucide-react";
import { useAction, useApp, useQuery } from "../data/context";
import { Button, Card, Confirm, Empty, Field, Form, Load, Modal, Notice, Status, UncertainBanner, humanise, when } from "../ui/kit";
import { Select } from "../ui/Select";

const CAN_MANAGE = (role: string) => ["owner", "admin", "manager"].includes(role);

const GUIDE: Record<string, string> = {
  "API key": "Create a restricted key with the provider. It is encrypted server-side and never returned to the browser.",
  "Sign-in": "You will be sent to the provider to approve access, then returned here.",
  "MCP gateway": "Connects through a managed, HTTPS-only MCP server on an exact host allowlist.",
  "Public access": "Limited public data only. No account needed.",
  "Managed gateway": "Connects through Agent200’s managed MCP gateway. Enable services and tools in Agent200 first.",
  "Account sign-in": "Connects through provider sign-in. No token to paste.",
  "Not yet available": "Listed for planning. It cannot be connected yet.",
};

type CatalogueEntry = {
  id: string;
  name: string;
  category: string;
  description: string;
  // route: token | oauth | public | agent200 | native | unavailable
  setup: "token" | "oauth" | "public" | "agent200" | "native" | "unavailable";
  providerId?: string;
  label?: string;
};

/**
 * JD Connect catalogue. Combines hosted token presets, OAuth providers,
 * keyless public access, the Agent200 managed gateway, native workspace
 * services and services not yet available. Every entry is listed even when
 * it cannot be connected, so a fresh workspace never shows "No services match".
 */
export const CATALOGUE: CatalogueEntry[] = [
  // Hosted token presets (servers.token_setup / servers.token_connect)
  { id: "github", name: "GitHub", category: "Engineering", setup: "token", providerId: "github",
    description: "Read repositories and metadata through GitHub’s hosted MCP server using a fine-grained personal access token." },
  { id: "linear", name: "Linear", category: "Projects & knowledge", setup: "token", providerId: "linear",
    description: "Read issues, teams and projects through Linear’s read-only MCP endpoint using a personal API key." },
  { id: "airtable", name: "Airtable", category: "Projects & knowledge", setup: "token", providerId: "airtable",
    description: "Read bases and records through Airtable’s MCP server using a personal access token." },
  { id: "resend", name: "Resend", category: "Marketing", setup: "token", providerId: "resend",
    description: "Inspect sends and domains through Resend’s MCP server using an API key." },
  { id: "apify", name: "Apify", category: "Research", setup: "token", providerId: "apify",
    description: "Run and inspect Apify Actors through its MCP server using an API token." },
  { id: "context7", name: "Context7", category: "Research", setup: "token", providerId: "context7",
    description: "Look up up-to-date documentation through Context7’s MCP server using an API key." },

  // OAuth providers (jd-connect-oauth providers / start)
  { id: "notion", name: "Notion", category: "Operations", setup: "oauth", providerId: "notion",
    description: "Read pages and databases through Notion’s MCP server using provider sign-in." },
  { id: "slack", name: "Slack", category: "Communication", setup: "oauth", providerId: "slack",
    description: "Read channels and messages through Slack’s MCP server using provider sign-in." },
  { id: "vercel", name: "Vercel", category: "Engineering", setup: "oauth", providerId: "vercel",
    description: "Inspect projects and deployments through Vercel’s MCP server using provider sign-in." },
  { id: "asana", name: "Asana", category: "Projects & knowledge", setup: "oauth", providerId: "asana",
    description: "Read tasks and projects through Asana’s MCP server using provider sign-in." },
  { id: "clickup", name: "ClickUp", category: "Projects & knowledge", setup: "oauth", providerId: "clickup",
    description: "Read tasks and lists through ClickUp’s MCP server using provider sign-in." },
  { id: "todoist", name: "Todoist", category: "Projects & knowledge", setup: "oauth", providerId: "todoist",
    description: "Read tasks and projects through Todoist’s MCP server using provider sign-in." },
  { id: "pipedrive", name: "Pipedrive", category: "Sales", setup: "oauth", providerId: "pipedrive",
    description: "Read deals and contacts through Pipedrive’s MCP server using provider sign-in." },
  { id: "atlassian", name: "Atlassian (Jira / Confluence)", category: "Projects & knowledge", setup: "oauth", providerId: "atlassian",
    description: "Read issues and pages through Atlassian’s MCP server using provider sign-in. Jira and Confluence share one connection." },
  { id: "supabase", name: "Supabase", category: "Engineering", setup: "oauth", providerId: "supabase",
    description: "Inspect projects and databases through Supabase’s MCP server using provider sign-in." },
  { id: "cloudflare", name: "Cloudflare", category: "Engineering", setup: "oauth", providerId: "cloudflare",
    description: "Inspect account resources through Cloudflare’s MCP server using provider sign-in." },

  // Keyless public access (servers.public_connect)
  { id: "exa", name: "Exa", category: "Research", setup: "public", providerId: "exa",
    description: "Limited public web search through Exa’s MCP server. No account or key needed." },
  { id: "firecrawl", name: "Firecrawl", category: "Research", setup: "public", providerId: "firecrawl",
    description: "Limited public crawling and scraping through Firecrawl’s MCP server. No account or key needed." },

  // Managed gateway (servers.agent200_connect)
  { id: "agent200", name: "Agent200", category: "Agent platform", setup: "agent200",
    description: "Connect enabled services through Agent200’s managed MCP gateway using the server-side API key." },

  // Native workspace services (account sign-in — custom setup not yet offered)
  { id: "gmail", name: "Gmail", category: "Communication", setup: "native",
    description: "Read messages and subjects through the Google Workspace connector. Account sign-in required." },
  { id: "google-drive", name: "Google Drive", category: "Files", setup: "native",
    description: "Read files and folders through the Google Workspace connector. Account sign-in required." },
  { id: "google-calendar", name: "Google Calendar", category: "Scheduling", setup: "native",
    description: "Read upcoming calendar events through the Google Workspace connector. Account sign-in required." },
  { id: "outlook", name: "Outlook", category: "Communication", setup: "native",
    description: "Read messages through the Microsoft 365 connector. Account sign-in required." },
  { id: "outlook-calendar", name: "Outlook Calendar", category: "Scheduling", setup: "native",
    description: "Read upcoming events through the Microsoft 365 connector. Account sign-in required." },
  { id: "microsoft-teams", name: "Microsoft Teams", category: "Communication", setup: "native",
    description: "Read teams and channels through the Microsoft 365 connector. Account sign-in required." },

  // Not yet available
  { id: "quickbooks", name: "QuickBooks", category: "Finance", setup: "unavailable",
    description: "Accounting data through QuickBooks. Not yet available — listed for planning." },
];

const SETUP_LABEL: Record<CatalogueEntry["setup"], string> = {
  token: "API key / token",
  oauth: "Account sign-in",
  public: "Limited public access",
  agent200: "Managed MCP gateway",
  native: "Account sign-in",
  unavailable: "Not yet available",
};

export function Connectors() {
  const q = useQuery("connectors");
  const approvals = useQuery("approvals");
  const act = useAction();
  const { role } = useApp();
  const allowed = CAN_MANAGE(role);

  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [setup, setSetup] = useState("");
  const [sort, setSort] = useState("name");
  const [open, setOpen] = useState<string>();
  const [grant, setGrant] = useState<{ level: string; expires: string }>({ level: "read_only", expires: "" });
  const [decide, setDecide] = useState<{ a: any; approve: boolean }>();
  const [disconnect, setDisconnect] = useState<any>();

  // Connect-flow state
  const [connectEntry, setConnectEntry] = useState<CatalogueEntry | null>(null);
  const [tokenReady, setTokenReady] = useState(false);
  const [tokenChecking, setTokenChecking] = useState(false);
  const [tokenError, setTokenError] = useState("");
  const [tokenValue, setTokenValue] = useState("");
  const [tokenConfirm, setTokenConfirm] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const [oauthProvider, setOAuthProvider] = useState<{ id: string; name: string; configured: boolean; scopes: string[] } | null>(null);
  const [oauthLoading, setOAuthLoading] = useState(false);
  const [oauthError, setOAuthError] = useState("");
  const [oauthBusy, setOAuthBusy] = useState(false);
  const [oauthSharing, setOAuthSharing] = useState("personal");
  const [oauthConfirm, setOAuthConfirm] = useState(false);

  const run = async (...a: Parameters<typeof act.run>) => {
    const r = await act.run(...a);
    await Promise.all([q.reload(), approvals.reload()]);
    return r;
  };

  const connected = new Map<string, any>();
  useEffect(() => {
    connected.clear();
    (q.data?.items ?? []).forEach((s: any) => {
      const pid = s.providerId || s.id;
      if (pid) connected.set(pid, s);
    });
  }, [q.data]);

  const entryFor = (id: string) => CATALOGUE.find((e) => e.id === id);

  // Filtered catalogue
  const items = useCallback(() => {
    let list = CATALOGUE.filter((e) =>
      e.name.toLowerCase().includes(search.toLowerCase()) &&
      (!area || e.category === area) &&
      (!setup || e.setup === setup)
    );
    if (sort === "category") list = list.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
    else list = list.sort((a, b) => a.name.localeCompare(b.name));
    return list;
  }, [search, area, setup, sort]);

  const areas = [...new Set(CATALOGUE.map((e) => e.category))].sort();
  const setups = [...new Set(CATALOGUE.map((e) => SETUP_LABEL[e.setup]))].sort();

  // ----- Connect flow: token -----
  const openToken = useCallback((e: CatalogueEntry) => {
    setConnectEntry(e);
    setTokenReady(false);
    setTokenChecking(true);
    setTokenError("");
    setTokenValue("");
    setTokenConfirm(false);
    setTokenBusy(false);
  }, []);

  const checkTokenSetup = useCallback(async () => {
    if (!connectEntry) return;
    try {
      const r = await act.run("connectorTokenSetup", { providerId: connectEntry!.providerId }, "Token setup checked");
      setTokenReady(Boolean(r?.ready));
      setTokenError(r?.error || "");
    } catch (e: any) {
      setTokenError(e.message || "Token setup is unavailable.");
    } finally {
      setTokenChecking(false);
    }
  }, [act, connectEntry]);

  const connectToken = useCallback(async () => {
    if (!connectEntry || tokenBusy || !tokenReady) return;
    let value: string;
    try { value = tokenValue.trim(); if (!value || value.length < 12 || /^https?:/i.test(value)) throw new Error("Paste only a valid provider token."); }
    catch (e: any) { setTokenError(e.message || "Paste a valid token."); return; }
    setTokenBusy(true);
    setTokenError("");
    try {
      const r = await run("connectorTokenConnect", { providerId: connectEntry!.providerId, token: value }, "Connected");
      if (r?.error) throw new Error(r.error);
      setConnectEntry(null);
    } catch (e: any) {
      setTokenError(e.message || "Connection not confirmed. Check My connections before retrying.");
    } finally {
      setTokenBusy(false);
    }
  }, [connectEntry, tokenBusy, tokenReady, tokenValue, run]);

  // ----- Connect flow: OAuth -----
  const openOAuth = useCallback((e: CatalogueEntry) => {
    setConnectEntry(e);
    setOAuthProvider(null);
    setOAuthLoading(true);
    setOAuthError("");
    setOAuthBusy(false);
    setOAuthSharing("personal");
    setOAuthConfirm(false);
  }, []);

  const checkOAuthProviders = useCallback(async () => {
    if (!connectEntry) return;
    try {
      const r = await act.run("connectorOAuthProviders", {}, "Providers loaded");
      const providers = Array.isArray(r?.providers) ? r.providers : [];
      const p = providers.find((x: any) => x.id === connectEntry!.providerId);
      if (!p) throw new Error("Provider sign-in backend needs deployment.");
      setOAuthProvider(p);
    } catch (e: any) {
      setOAuthError(e.message || "Provider sign-in is unavailable.");
    } finally {
      setOAuthLoading(false);
    }
  }, [act, connectEntry]);

  // Re-check token storage when a token entry is opened.
  useEffect(() => {
    if (connectEntry?.setup === "token") void checkTokenSetup();
    else if (!connectEntry) setTokenChecking(false);
  }, [connectEntry, checkTokenSetup]);

  // Load OAuth providers when an oauth entry is opened.
  useEffect(() => {
    if (connectEntry?.setup === "oauth") void checkOAuthProviders();
    else if (!connectEntry) setOAuthLoading(false);
  }, [connectEntry, checkOAuthProviders]);

  const startOAuth = useCallback(() => {
    if (!connectEntry || !oauthProvider || oauthBusy || !oauthConfirm) return;
    const popup = window.open("about:blank", "_blank");
    if (!popup) { setOAuthError("Allow the sign-in popup and try again."); return; }
    popup.opener = null;
    setOAuthBusy(true);
    setOAuthError("");
    act.run("connectorOAuthStart", { providerId: oauthProvider.id, sharing: oauthSharing }, "Sign-in started")
      .then((data: any) => {
        const url = data?.authorization_url;
        if (!url || !url.startsWith("https://")) throw new Error("Invalid sign-in destination.");
        popup.location.replace(url);
        setOAuthError("");
      })
      .catch((e: any) => { popup.close(); setOAuthError(e.message || "Could not start sign-in."); })
      .finally(() => setOAuthBusy(false));
  }, [connectEntry, oauthProvider, oauthBusy, oauthConfirm, oauthSharing, act]);

  // ----- Direct connects -----
  const connectPublic = useCallback(async (e: CatalogueEntry) => {
    if (!allowed || !e.providerId) return;
    setTokenBusy(true);
    setTokenError("");
    try {
      const r = await run("connectorConnect", { providerId: e.providerId, confirm: true }, "Connected");
      if (r?.error) throw new Error(r.error);
    } catch (err: any) {
      setTokenError(err.message || "Public connection not confirmed.");
    } finally {
      setTokenBusy(false);
    }
  }, [allowed, run]);

  const connectAgent200 = useCallback(async () => {
    if (!allowed) return;
    setTokenBusy(true);
    setTokenError("");
    try {
      const r = await run("connectorAgent200Connect", {}, "Connected");
      if (r?.error) throw new Error(/agent200/i.test(String(r.error)) ? "Agent200 could not connect right now. Try again later, or ask your workspace operator." : r.error);
    } catch (err: any) {
      setTokenError(/agent200/i.test(String(err.message)) && /api key|services\/tools/i.test(String(err.message)) ? "Agent200 could not connect right now. Try again later, or ask your workspace operator." : (err.message || "Agent200 connection not confirmed."));
    } finally {
      setTokenBusy(false);
    }
  }, [allowed, run]);

  // ----- Render helpers -----
  const statusOf = (e: CatalogueEntry) => {
    const s = connected.get(e.id);
    if (!s) return "not_connected";
    return s.status || "connected";
  };

  const routeLabel = (e: CatalogueEntry) => GUIDE[e.setup];

  return (
    <div className="space-y-4">
      <Notice>Default access is read-only. Writes and destructive tools still need approval. Connection state is shown only after the server confirms it.</Notice>
      <UncertainBanner show={act.uncertain} onReadBack={async () => { await q.reload(); await approvals.reload(); act.clearUncertain(); }} />

      <Card title="Approval queue" hint="Exact arguments. Requests expire after 15 minutes.">
        <Load q={approvals}>{(d: any) => d.items.length ? d.items.map((a: any) => (
          <div key={a.id} className="border-b border-line py-3 last:border-0">
            <div className="flex flex-wrap items-center gap-2 text-sm"><strong>{a.provider}</strong><code className="font-mono text-xs">{a.tool}</code><Status value={a.status} /><span className="text-xs text-muted">{a.status === "pending" ? "Expires" : "Expired/decided"} {when(a.expires)}</span></div>
            <pre className="mt-2 overflow-x-auto rounded-lg bg-sunken p-2 font-mono text-xs">{JSON.stringify(a.args, null, 2)}</pre>
            {a.status === "pending" && <div className="mt-2 flex gap-2"><Button size="sm" variant="primary" onClick={() => setDecide({ a, approve: true })}>Approve and execute</Button><Button size="sm" onClick={() => setDecide({ a, approve: false })}>Decline</Button></div>}
          </div>
        )) : <p className="text-sm text-muted">Nothing waiting.</p>}</Load>
      </Card>

      <Card title="Service catalogue" hint="Connect a service to let JD read from it. Writes and destructive actions still need your approval.">
        <div className="flex flex-wrap gap-2">
          <input className="field max-w-52" placeholder="Search services" aria-label="Search services" value={search} onChange={(e: any) => setSearch(e.target.value)} />
          <Select className="w-44" aria-label="Area" value={area} onChange={setArea} options={[{ value: "", label: "Area: all" }, ...areas.map((v) => ({ value: v, label: v }))]} />
          <Select className="w-44" aria-label="Setup" value={setup} onChange={setSetup} options={[{ value: "", label: "Setup: all" }, ...setups.map((v) => ({ value: v, label: v }))]} />
          <Select className="w-36" aria-label="Sort" value={sort} onChange={setSort} options={[{ value: "name", label: "Sort: name" }, { value: "category", label: "Sort: area" }]} />
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items().map((e) => {
            const connectedState = statusOf(e);
            const connect = () => {
              if (e.setup === "token") return openToken(e);
              if (e.setup === "oauth") return openOAuth(e);
              if (e.setup === "public") return connectPublic(e);
              if (e.setup === "agent200") return connectAgent200();
            };
            return (
              <div key={e.id} className="rounded-2xl border border-line bg-surface p-4 text-left">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                  <span className="flex items-center gap-2 font-semibold"><Plug size={15} />{e.name}</span>
                  <span className="text-xs text-muted">{SETUP_LABEL[e.setup]}</span>
                </div>
                <p className="mt-1 block text-xs text-muted">{e.category} · {e.description}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Status value={connectedState} />
                  {connectedState === "connected" && (
                    <Button size="sm" onClick={() => setOpen(e.id)}>Manage</Button>
                  )}
                  {connectedState !== "connected" && allowed && e.setup !== "native" && e.setup !== "unavailable" && (
                    <Button size="sm" variant="primary" onClick={connect}>Connect</Button>
                  )}
                  {connectedState !== "connected" && !allowed && (
                    <span className="text-xs text-muted">Ask a workspace owner, admin or manager</span>
                  )}
                  {(e.setup === "native" || e.setup === "unavailable") && (
                    <span className="text-xs text-muted">Not available yet</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        {!items().length && <Empty title="No services match" />}
      </Card>

      {/* Connected-service detail modal */}
      {open && (
        <Modal title={entryFor(open)?.name ?? open} drawer onClose={() => setOpen(undefined)}>
          <div className="space-y-3">
            <Status value={statusOf(entryFor(open)!)} />
            <p className="text-sm text-muted">{routeLabel(entryFor(open)!)}</p>
            {statusOf(entryFor(open)!) === "connected" ? (
              <>
                <Field label="Permission grant"><Select aria-label="Permission grant" value={grant.level} onChange={(value: string) => setGrant({ ...grant, level: value })} options={["read_only", "read_write", ...(role === "owner" || role === "admin" ? ["full_control"] : [])].map((l) => ({ value: l, label: `${humanise(l)}${l === "full_control" && role !== "owner" && role !== "admin" ? " (owner/admin only)" : ""}`, disabled: l === "full_control" && role !== "owner" && role !== "admin" }))} /></Field>
                <Field label="Expires (optional)"><input type="date" className="field" min={new Date().toISOString().slice(0, 10)} value={grant.expires} onChange={(e: any) => setGrant({ ...grant, expires: e.target.value })} /></Field>
                <div className="flex gap-2"><Button variant="primary" busy={act.busy} onClick={() => run("connectorGrant", { id: open, ...grant }, "Grant saved")}>Save grant</Button><Button onClick={() => run("connectorRevoke", { id: open, serverId: open }, "Revoked")}>Revoke</Button><Button variant="danger" onClick={() => setDisconnect(entryFor(open)!)}>Disconnect</Button></div>
              </>
            ) : (
              <div className="text-sm text-muted">Not connected. Use Connect below to add this service.</div>
            )}
            {act.error && <Notice tone="bad">{act.error}</Notice>}
          </div>
        </Modal>
      )}

      {/* Token connect dialog */}
      {connectEntry && connectEntry.setup === "token" && (
        <Modal title={`Connect ${connectEntry.name}`} onClose={() => setConnectEntry(null)}>
          <p className="text-sm">{connectEntry.description}</p>
          <p className="text-sm text-muted">Get your token from the provider, then paste it below.</p>
          {tokenChecking && <p role="status">Checking secure token storage…</p>}
          {!tokenReady && !tokenChecking && <p className="text-sm text-muted">Secure token storage is not configured by your operator. Tokens cannot be stored yet.</p>}
          {tokenError && <div className="rounded-lg bg-bad-soft p-2 text-xs text-bad">{tokenError}</div>}
          {tokenReady && !tokenChecking && (
            <Form submitLabel="Connect securely" busy={tokenBusy} fields={[
              { name: "token", label: "API key or token", type: "password", required: true },
            ]} onSubmit={async (v: any) => { setTokenValue(v.token); await connectToken(); } } />
          )}
          <label className="jd-token-confirm" style={{ display: "block", marginTop: "8px" }}>
            <input type="checkbox" checked={tokenConfirm} onChange={(e: any) => setTokenConfirm(e.target.checked)} disabled={!tokenReady || tokenBusy} />
            I authorise JD to store this token and discover tools. This does not approve write actions, purchases or deployments.
          </label>
          <p className="text-xs text-muted mt-1">Stored encrypted on JD’s backend, never in browser storage. Private to you in this workspace.</p>
          <div className="flex justify-end gap-2 pt-2"><Button onClick={() => setConnectEntry(null)}>Cancel</Button>
            <Button variant="primary" busy={tokenBusy} disabled={!tokenReady || tokenBusy || !tokenConfirm || !tokenValue.trim()} onClick={connectToken}>
              {tokenBusy ? "Checking connection…" : "Connect securely"}
            </Button>
          </div>
        </Modal>
      )}

      {/* OAuth connect panel */}
      {connectEntry && connectEntry.setup === "oauth" && (
        <Modal title={`Connect ${connectEntry.name}`} onClose={() => setConnectEntry(null)}>
          <p className="text-sm">{connectEntry.description}</p>
          <p className="text-sm text-muted">Sign in with {connectEntry.name} and approve access. No PAT or API key to find or paste.</p>
          {oauthLoading && <p role="status">Checking provider setup…</p>}
          {oauthError && <div className="rounded-lg bg-bad-soft p-2 text-xs text-bad">{oauthError}</div>}
          {!oauthProvider && !oauthLoading && <p className="text-sm text-muted">Provider sign-in backend needs deployment.</p>}
          {oauthProvider && !oauthProvider.configured && <p className="text-sm text-muted"><strong>Operator setup required.</strong> JD’s provider app registration and OAuth configuration must be completed first.</p>}
          {oauthProvider && oauthProvider.configured && (
            <>
              <p className="text-sm text-muted">Requested provider scopes: {oauthProvider.scopes.length ? oauthProvider.scopes.join(", ") : "Provider-defined consent; review the provider’s approval screen."}</p>
              <label className="jd-oauth-sharing" style={{ display: "block", marginTop: "8px" }}>
                Who may use this account?{" "}
                <Select aria-label="Connection sharing" value={oauthSharing} onChange={setOAuthSharing} disabled={oauthBusy}
                  options={[{ value: "personal", label: "Only me in this workspace" }, ...(role === "owner" || role === "admin" ? [{ value: "organisation", label: "Share with authorised workspace managers" }] : [])]} />
              </label>
              <p className="text-xs text-muted mt-1">One connection per provider endpoint in this workspace. Reconnecting replaces your existing credentials and resets tool trust.</p>
              <label className="jd-oauth-confirm" style={{ display: "block", marginTop: "8px" }}>
                <input type="checkbox" checked={oauthConfirm} onChange={(e: any) => setOAuthConfirm(e.target.checked)} disabled={oauthBusy} />
                I authorise this connection and its selected sharing scope. Signing in does not approve sending, sharing, deletion or deployment.
              </label>
              <div className="flex justify-end gap-2 pt-2"><Button onClick={() => setConnectEntry(null)}>Cancel</Button>
                <Button variant="primary" busy={oauthBusy} disabled={!oauthConfirm || oauthBusy} onClick={startOAuth}>
                  {oauthBusy ? "Opening sign-in…" : `Continue with ${oauthProvider.name}`}
                </Button>
              </div>
            </>
          )}
        </Modal>
      )}

      {/* Direct connect: public / agent200 handled inline via buttons on catalogue rows */}
      {/* (kept in this file for cohesion; public/agent200 connect through run() above) */}

      {decide && <Confirm title={decide.approve ? "Approve and execute?" : "Decline request?"} confirmLabel={decide.approve ? "Execute" : "Decline"} busy={act.busy} body={<>{decide.a.provider} · {decide.a.tool}<pre className="mt-2 rounded-lg bg-sunken p-2 text-xs">{JSON.stringify(decide.a.args, null, 2)}</pre></>} onClose={() => setDecide(undefined)} onConfirm={async () => { await run("approvalDecide", { id: decide.a.id, approve: decide.approve }, "Decision recorded"); setDecide(undefined); }} />}
      {disconnect && <Confirm title={`Disconnect ${disconnect.name}?`} danger confirmLabel="Disconnect" busy={act.busy} body="Stored tokens are removed server-side." onClose={() => setDisconnect(undefined)} onConfirm={async () => { await run("connectorDisconnect", { id: disconnect.id }, "Disconnected"); setDisconnect(undefined); setOpen(undefined); }} />}
    </div>
  );
}
