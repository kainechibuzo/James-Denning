import { useEffect, useState } from "react";
import { Send } from "lucide-react";
import { useActionWith, useLoad } from "../data/context";
import type { Invoke } from "../data/client";
import { Button, Card, Form, Load, Notice, Status, UncertainBanner, when } from "../ui/kit";
import { Mark } from "./Entry";

function setSeoMeta({ title, description, canonical, ogType = "website" }: { title: string; description: string; canonical?: string; ogType?: string }) {
  document.title = title;
  const setMeta = (name: string, content: string) => {
    let el = document.querySelector(`meta[name="${name}"]`);
    if (!el) { el = document.createElement("meta"); el.setAttribute("name", name); document.head.appendChild(el); }
    el.setAttribute("content", content);
  };
  const setOg = (property: string, content: string) => {
    let el = document.querySelector(`meta[property="${property}"]`);
    if (!el) { el = document.createElement("meta"); el.setAttribute("property", property); document.head.appendChild(el); }
    el.setAttribute("content", content);
  };
  setMeta("description", description);
  setOg("og:title", title);
  setOg("og:description", description);
  setOg("og:type", ogType);
  setOg("og:url", canonical || window.location.href);
  setOg("og:site_name", "JAMES-DENNING");
  setOg("og:image", "https://james-denning.com.ng/icon-512.png");
  const twCard = document.querySelector('meta[name="twitter:card"]') || (() => { const el = document.createElement("meta"); el.setAttribute("name", "twitter:card"); document.head.appendChild(el); return el; })();
  twCard.setAttribute("content", "summary_large_image");
  const twTitle = document.querySelector('meta[name="twitter:title"]') || (() => { const el = document.createElement("meta"); el.setAttribute("name", "twitter:title"); document.head.appendChild(el); return el; })();
  twTitle.setAttribute("content", title);
  const twDesc = document.querySelector('meta[name="twitter:description"]') || (() => { const el = document.createElement("meta"); el.setAttribute("name", "twitter:description"); document.head.appendChild(el); return el; })();
  twDesc.setAttribute("content", description);
  if (canonical) {
    let link = document.querySelector('link[rel="canonical"]');
    if (!link) { link = document.createElement("link"); link.setAttribute("rel", "canonical"); document.head.appendChild(link); }
    link.setAttribute("href", canonical);
  }
}

export function ApplyPage({ slug, invoke, preview, onHome }: { slug: string; invoke: Invoke; preview: boolean; onHome: () => void }) {
  const q = useLoad(invoke, "publicRole", { slug });
  const act = useActionWith(invoke);
  const [token, setToken] = useState(() => new URLSearchParams(location.search).get("token") ?? "");
  const [emailLink, setEmailLink] = useState<string>();

  useEffect(() => {
    const canonical = `https://james-denning.com.ng/apply/${slug}`;
    setSeoMeta({
      title: `Job Application · ${slug} · JAMES-DENNING`,
      description: `Apply for a role at ${slug} on JAMES-DENNING. Submit your application and track its progress.`,
      canonical,
    });
  }, [slug]);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-2xl space-y-4 px-5 py-8">
        <header className="flex justify-between"><button onClick={onHome} aria-label="JAMES-DENNING home"><Mark /></button></header>
        {preview && <Notice tone="warn">Design preview: this is a sample vacancy and applications are not sent anywhere.</Notice>}
        <Load q={q}>{({ role, organisation }: any) => (
          <>
            <div className="py-4">
              <p className="font-mono text-xs uppercase tracking-widest text-muted">{organisation} is hiring</p>
              <h1 className="font-display text-6xl leading-none">{role.title}</h1>
              <p className="mt-3 text-lg text-muted">{role.summary}</p>
              <p className="mt-2 font-mono text-sm">{role.priceRange} {role.priceNote && `· ${role.priceNote}`}</p>
            </div>
            <Card title="About the role"><p className="whitespace-pre-wrap text-sm">{role.description}</p></Card>
            {role.expectations && <Card title="What we expect"><p className="whitespace-pre-wrap text-sm">{role.expectations}</p></Card>}
            <UncertainBanner show={act.uncertain} onReadBack={act.clearUncertain} />
            {token ? <Thread token={token} invoke={invoke} /> : (
              <Card title="Apply" hint="You will receive a private link to follow your application.">
                {act.error && <Notice tone="bad">{act.error}</Notice>}
                <Form busy={act.busy} disabled={act.uncertain} submitLabel="Send application"
                  fields={[{ name: "name", label: "Full name", required: true }, { name: "email", label: "Email", type: "email", required: true }, { name: "phone", label: "Phone", required: true },
                    { name: "qualifications", label: "Qualifications and experience", type: "textarea", required: true }, { name: "price", label: "Asking price" }, { name: "priceNote", label: "Price note" },
                    { name: "emailMe", label: "Email me this link", type: "checkbox" }]}
                  onSubmit={async (v) => {
                    const r = await act.run("publicApply", { slug, ...v });
                    if (r?.token) {
                      const link = `${location.origin}${location.pathname}?token=${encodeURIComponent(r.token)}`;
                      history.replaceState({}, "", `${location.pathname}?token=${encodeURIComponent(r.token)}`);
                      setToken(r.token);
                      if (v.emailMe) setEmailLink(link);
                    }
                  }} />
                {emailLink && (
                  <Notice tone="info">
                    Email delivery isn't configured for this vacancy yet. Copy and save your application link:
                    <a href={emailLink} target="_blank" rel="noopener noreferrer" className="font-mono text-sm underline">{emailLink}</a>
                  </Notice>
                )}
              </Card>
            )}
          </>
        )}</Load>
      </div>
    </div>
  );
}

function Thread({ token, invoke }: { token: string; invoke: Invoke }) {
  const q = useLoad(invoke, "publicThread", { token });
  const act = useActionWith(invoke);
  const [text, setText] = useState("");
  const reload = q.reload;
  useEffect(() => { const t = setInterval(() => void reload(), 30000); return () => clearInterval(t); }, [reload]);
  return (
    <Card title="Your application" hint="Keep this page's link private. It is your way back.">
      <Load q={q}>{(t: any) => (
        <div className="space-y-3">
          <Status value={t.status} />
          {t.messages.map((m: any, i: number) => (
            <div key={i} className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm ${m.from === "candidate" ? "ml-auto bg-ink text-bg" : "bg-sunken"}`}>{m.text}<span className="block text-[10px] opacity-60">{when(m.at)}</span></div>
          ))}
          <form className="flex gap-2" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && (await act.run("publicMessage", { token, text }))) { setText(""); void reload(); } }}>
            <input className="field" aria-label="Message" placeholder="Write a message" value={text} onChange={(e) => setText(e.target.value)} />
            <Button type="submit" variant="primary" icon={Send} busy={act.busy} disabled={act.uncertain}>Send</Button>
          </form>
          {act.error && <Notice tone="bad">{act.error}</Notice>}
          <UncertainBanner show={act.uncertain} onReadBack={async () => { await reload(); act.clearUncertain(); }} />
        </div>
      )}</Load>
    </Card>
  );
}
