import { useState } from "react";
import { Plus } from "lucide-react";
import { useQuery } from "../../data/context";
import { Button } from "../../ui/kit";
import { Select } from "../../ui/Select";
import { ChatPanel } from "./ChatPanel";

/** Chat limited to one project or business, with its own conversation picker. */
export function ScopedChat({ scope, scopeId, suggestions }: { scope: "project" | "business"; scopeId: string; suggestions: string[] }) {
  const list = useQuery("historyList", { scope, scopeId });
  const [picked, setPicked] = useState<string | null>(); // undefined = latest, null = new
  const [panel, setPanel] = useState(0);
  const items: any[] = list.data?.items ?? [];
  const current = picked === null ? undefined : picked ?? items[0]?.id;
  const open = (id: string | null) => { setPicked(id); setPanel((p) => p + 1); };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-3 pt-2">
        <Select className="w-full max-w-xs min-w-0" aria-label="Conversation" value={current ?? ""} onChange={(value) => open(value || null)} options={[{ value: "", label: "New conversation" }, ...items.map((c) => ({ value: c.id, label: c.title }))]} />
        <Button size="sm" icon={Plus} onClick={() => open(null)}>New</Button>
        {list.error && <span className="text-xs text-bad">{list.error.message}</span>}
      </div>
      <div className="min-h-0 flex-1">
        {(list.data || list.error) && <ChatPanel key={panel} conversationId={current} onConversation={(id) => { setPicked(id); void list.reload(); }} onMissingConversation={() => open(null)} scope={scope} scopeId={scopeId} suggestions={suggestions} conversations={items} currentConversationId={current} onSwitchConversation={(id) => open(id)} onNewConversation={() => open(null)} />}
      </div>
    </div>
  );
}
