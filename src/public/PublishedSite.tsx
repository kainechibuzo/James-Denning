// Public page for a published JD website: james-denning.com.ng/sites/<slug>.
import { useEffect, useState } from "react";
import type { Invoke } from "../data/client";

export function PublishedSite({ slug, invoke }: { slug: string; invoke: Invoke }) {
  const [state, setState] = useState<{ status: "loading" | "ready" | "missing"; title?: string; html?: string }>({ status: "loading" });
  useEffect(() => {
    let stopped = false;
    invoke("sitePublic", { slug }).then((r) => {
      if (stopped) return;
      const site = r?.site;
      if (site && typeof site.html === "string" && site.html) {
        setState({ status: "ready", title: String(site.title || "Website"), html: site.html });
        document.title = `${site.title || "Website"} · JAMES-DENNING`;
      } else setState({ status: "missing" });
    }).catch(() => { if (!stopped) setState({ status: "missing" }); });
    return () => { stopped = true; };
  }, [invoke, slug]);

  if (state.status === "loading") {
    return <div className="grid h-screen place-items-center bg-bg text-sm text-muted">Opening the website…</div>;
  }
  if (state.status === "missing") {
    return (
      <div className="grid h-screen place-items-center bg-bg p-6 text-center text-ink">
        <div>
          <h1 className="font-display text-3xl">This website is not published</h1>
          <p className="mt-2 text-sm text-muted">Check the link, or open JAMES-DENNING to build your own.</p>
          <a className="mt-4 inline-block rounded-full bg-ink px-4 py-2 text-sm text-bg" href="/">Open JAMES-DENNING</a>
        </div>
      </div>
    );
  }
  return <iframe title={state.title || "Published website"} srcDoc={state.html} sandbox="allow-scripts allow-forms allow-popups" className="h-screen w-screen border-0 bg-white" />;
}
