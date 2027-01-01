import { useMemo, useRef } from "react";

export function CodeEditor({ value, onChange, ariaLabel }: { value: string; onChange: (value: string) => void; ariaLabel: string }) {
  const gutterRef = useRef<HTMLDivElement>(null);
  const lineCount = useMemo(() => value.split("\n").length, [value]);
  const lineNumbers = useMemo(() => Array.from({ length: lineCount }, (_, index) => index + 1).join("\n"), [lineCount]);
  return (
    <div className="relative flex min-h-[280px] flex-1 overflow-hidden bg-sunken code-editor-card">
      <div ref={gutterRef} aria-hidden className="w-11 shrink-0 select-none overflow-hidden border-r border-line bg-surface/70 px-2 py-3 text-right font-mono text-xs leading-relaxed text-muted">
        <pre className="m-0 font-mono leading-relaxed">{lineNumbers}</pre>
      </div>
      <textarea
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onScroll={(event) => { if (gutterRef.current) gutterRef.current.scrollTop = event.currentTarget.scrollTop; }}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          event.preventDefault();
          const target = event.currentTarget;
          const start = target.selectionStart;
          const end = target.selectionEnd;
          onChange(`${value.slice(0, start)}  ${value.slice(end)}`);
          requestAnimationFrame(() => { target.selectionStart = target.selectionEnd = start + 2; });
        }}
        spellCheck={false}
        wrap="off"
        className="scroll-thin h-[320px] min-w-0 flex-1 resize-none overflow-auto border-0 bg-sunken p-3 font-mono text-xs leading-relaxed text-ink outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
      />
    </div>
  );
}
