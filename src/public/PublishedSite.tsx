// Public page for a published JD website or app: james-denning.com.ng/sites/<slug>.
// Multi-page projects navigate inside this page through ?page=... or the page postMessage.
// The host also keeps the app's login session in its own localStorage and hands it
// to the sandboxed app frame, because an opaque-origin frame has no storage of its own.
import { useEffect, useRef, useState } from "react";
import type { Invoke } from "../data/client";

const pageFromUrl = () => {
  try { return new URLSearchParams(window.location.search).get("page") || "index.html"; } catch { return "index.html"; }
};

export function PublishedSite({ slug, invoke }: { slug: string; invoke: Invoke }) {
  const [page, setPage] = useState(pageFromUrl);
  const [state, setState] = useState<{ status: "loading" | "ready" | "missing"; title?: string; html?: string; key?: string }>({ status: "loading" });
  const frameRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const storageKey = (key: string) => `jd-app:${slug}:${key}`;
    const onMessage = (event: MessageEvent) => {
      const source = event.source as Window | null;
      if (!source || source !== frameRef.current?.contentWindow) return;
      const data = event.data as { type?: string; page?: string; id?: number | string; op?: string; key?: string; value?: unknown } | null;
      if (!data || typeof data.type !== "string") return;
      if (data.type === "jd-site-page") {
        if (typeof data.page !== "string") return;
        const next = data.page.replace(/^\.?\//, "").slice(0, 90);
        if (!/^[A-Za-z0-9._/-]+\.html?$/i.test(next)) return;
        setPage(next);
        try {
          const u = new URL(window.location.href);
          if (next.toLowerCase() === "index.html" || next.toLowerCase() === "index.htm") u.searchParams.delete("page");
          else u.searchParams.set("page", next);
          window.history.replaceState(null, "", u.toString());
        } catch { /* url update is optional */ }
        return;
      }
      if (data.type === "jd-app-storage") {
        const key = typeof data.key === "string" && /^[a-z0-9:_-]{1,40}$/.test(data.key) ? data.key : "";
        const id = typeof data.id === "number" || typeof data.id === "string" ? data.id : null;
        if (!key || id === null) return;
        let value: string | null = null;
        try {
          if (data.op === "get") value = localStorage.getItem(storageKey(key));
          else if (data.op === "set" && typeof data.value === "string" && data.value.length <= 4096) localStorage.setItem(storageKey(key), data.value);
          else if (data.op === "remove") localStorage.removeItem(storageKey(key));
        } catch { /* storage blocked */ }
        if (data.op === "get") {
          try { source.postMessage({ type: "jd-app-storage-result", id, value }, "*"); } catch { /* frame gone */ }
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [slug]);

  useEffect(() => {
    let stopped = false;
    setState((s) => (s.status === "ready" ? { ...s, status: "loading" } : s));
    invoke("sitePublic", { slug, page }).then((r) => {
      if (stopped) return;
      const site = r?.site;
      if (site && typeof site.html === "string" && site.html) {
        setState({ status: "ready", title: String(site.title || "Website"), html: site.html, key: `${page}:${site.html.length}` });
        document.title = `${site.title || "Website"} · JAMES-DENNING`;
      } else setState({ status: "missing" });
      try { window.scrollTo(0, 0); } catch { /* ignore */ }
    }).catch(() => { if (!stopped) setState({ status: "missing" }); });
    return () => { stopped = true; };
  }, [invoke, slug, page]);

  if (state.status === "loading") {
    return <div className="grid h-screen place-items-center bg-bg text-sm text-muted">Opening the website…</div>;
  }
  if (state.status === "missing") {
    return (
      <div className="grid h-screen place-items-center bg-bg p-6 text-center text-ink">
        <div>
          <h1 className="font-display text-3xl">This page is not published</h1>
          <p className="mt-2 text-sm text-muted">Check the link, or open JAMES-DENNING to build your own.</p>
          <a className="mt-4 inline-block rounded-full bg-ink px-4 py-2 text-sm text-bg" href="/">Open JAMES-DENNING</a>
        </div>
      </div>
    );
  }
  return <iframe ref={frameRef} key={state.key} title={state.title || "Published website"} srcDoc={state.html} sandbox="allow-scripts allow-forms allow-popups" className="h-screen w-screen border-0 bg-white" />;
}
