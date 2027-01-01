import React, { useEffect, useRef } from "react";
import { Code2, Check, MessageSquare, Layers3, X } from "lucide-react";
import { EXECUTION_MODES } from "./shell-state.mjs";

const MODE_ICONS = { ask: MessageSquare, plan: Layers3, execute: Code2 };

// Lovable-style native bottom sheet for the JD execution modes.
// The sheet is presentation only: it changes which authorised mode accompanies
// the next prompt, never the permissions or execution semantics of a mode.
export function ModeSheet({ open, value, onSelect, onClose }) {
  const sheetRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey);
    const requestFrame = typeof window.requestAnimationFrame === "function"
      ? window.requestAnimationFrame.bind(window)
      : (cb) => setTimeout(cb, 0);
    const cancelFrame = typeof window.cancelAnimationFrame === "function"
      ? window.cancelAnimationFrame.bind(window)
      : clearTimeout;
    const frame = requestFrame(() => {
      sheetRef.current?.querySelector(".jd-mode-option[aria-pressed='true']")?.focus();
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      cancelFrame(frame);
    };
  }, [open, onClose]);

  if (!open) return null;

  const descriptions = {
    ask: "Ask questions, explore ideas and discuss possibilities — nothing runs and nothing changes.",
    plan: "Create detailed specifications and structured implementation plans for review. No execution.",
    execute: "Make changes directly through the authorised execution workflow, with approvals as they apply.",
  };
  const labels = { ask: "Ask", plan: "Plan", execute: "Build" };

  return (
    <div className="jd-mode-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <section className="jd-mode-sheet" role="dialog" aria-modal="true" aria-labelledby="jd-mode-sheet-title" ref={sheetRef}>
        <div className="jd-mode-grab" aria-hidden="true" />
        <div className="jd-mode-sheet-head">
          <h2 className="jd-mode-sheet-title" id="jd-mode-sheet-title">Mode</h2>
          <button type="button" className="jd-icon-circle" aria-label="Close mode selector" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
        <div className="jd-mode-options" role="listbox" aria-label="Execution mode">
          {["execute", "ask", "plan"].map((id) => EXECUTION_MODES.find((mode) => mode.id === id)).filter(Boolean).map((mode) => {
            const Icon = MODE_ICONS[mode.id] || MessageSquare;
            const selected = value === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="option"
                aria-selected={selected}
                aria-pressed={selected}
                className={`jd-mode-option${selected ? " is-selected" : ""}`}
                onClick={() => {
                  onSelect?.(mode.id);
                  onClose?.();
                }}
              >
                <span className="jd-mode-option-icon" aria-hidden="true"><Icon size={19} /></span>
                <span className="jd-mode-option-copy">
                  <strong>{labels[mode.id] || mode.label}</strong>
                  <small>{descriptions[mode.id] || mode.hint}</small>
                </span>
                {selected ? (
                  <span className="jd-mode-option-check" aria-hidden="true"><Check size={16} strokeWidth={3} /></span>
                ) : (
                  <span className="jd-mode-option-radio" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
        <p className="jd-mode-sheet-note">
          The selected mode travels with your next prompt only. Approvals and execution safeguards are unchanged.
        </p>
      </section>
    </div>
  );
}
