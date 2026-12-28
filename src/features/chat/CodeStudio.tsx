// Always-available website code editor shown beside chat: a small recommendation
// on the chat start screen and an entry at the bottom of the conversation list.
import { useCallback, useEffect, useState } from "react";
import { Code2 } from "lucide-react";
import { websiteDownloadName, loadLatestWebsite, saveLatestWebsite, STARTER_WEBSITE, type WebsiteDraft } from "../../utils/website-preview";
import { WebsitePreview } from "./LaunchCards";

/** The current website code: last edited draft, or the starter page. */
export function useWebsiteDraft(): [WebsiteDraft, (next: WebsiteDraft) => void] {
  const [draft, setDraft] = useState<WebsiteDraft>(() => loadLatestWebsite() ?? STARTER_WEBSITE);
  return [draft, (next) => { setDraft(next); saveLatestWebsite(next); }];
}

export type CodeStudioProps = {
  draft: WebsiteDraft;
  onDraft: (next: WebsiteDraft) => void;
  onAskJd?: (title: string, instruction: string, html: string) => void;
};

/** The split editor + live preview for the current code, with "Ask JD". */
export function CodeStudio({ draft, onDraft, onAskJd }: CodeStudioProps) {
  const onAsk = useCallback((instruction: string, html: string) => onAskJd?.(draft.title, instruction, html), [onAskJd, draft.title]);
  const onCodeChange = useCallback((title: string, html: string) => { onDraft({ title, html }); }, [onDraft]);
  return (
    <WebsitePreview
      website={draft}
      heading={`Code editor · ${draft.title}`}
      onAskJd={onAskJd ? onAsk : undefined}
      onCodeChange={onCodeChange}
    />
  );
}

/** Small recommendation shown on the chat page before a conversation starts. */
export function CodeEditorHint({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="group mx-auto mt-5 flex max-w-xl items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left transition hover:border-ink"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-sunken text-ink"><Code2 size={17} aria-hidden /></span>
      <span className="min-w-0">
        <span className="block text-sm font-medium">Code editor</span>
        <span className="block text-xs text-muted">Want to write your own page? Open the code editor, edit the code and preview it live. Ask JD to change it.</span>
      </span>
    </button>
  );
}

/** Modal panel that opens from the hint or the sidebar entry. */
export function CodeStudioPanel({ draft, onDraft, onAskJd, onClose }: CodeStudioProps & { onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/45 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Code editor" className="rise scroll-thin flex max-h-[92vh] w-full flex-col overflow-y-auto rounded-t-3xl border border-line bg-bg text-ink shadow-2xl sm:max-w-5xl sm:rounded-3xl">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-surface px-5 py-3">
          <h2 className="font-display text-2xl">Code editor</h2>
          <button type="button" onClick={onClose} className="rounded-full px-3 py-1 text-sm text-muted hover:bg-sunken hover:text-ink">Close</button>
        </header>
        <div className="p-3 sm:p-5">
          <CodeStudio draft={draft} onDraft={onDraft} onAskJd={onAskJd} />
          <p className="mt-2 text-xs text-muted">Downloads as {websiteDownloadName(draft.title)}. Scripts, forms and external loads stay blocked in the preview.</p>
        </div>
      </div>
    </div>
  );
}
