import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase, Building2, Check, ChevronRight, Landmark, Pencil, Archive, ArchiveRestore, MoreHorizontal,
  Pin, Plus, RefreshCw, Search, Settings, SlidersHorizontal, Trash2, Wallet, X, Info,
} from "lucide-react";
import { HeritageRule } from "../components/reference-brand.jsx";
import { useConfirm } from "../contexts/confirm.jsx";
import { supabase } from "../supabaseClient.js";
import { isBackendUnavailableError } from "../chat/chat-attachments.mjs";
import { businessForBlueprint } from "./business-blueprints.mjs";

const PINS_KEY = "jd_businesses_pins_v1";
export const BUSINESSES_BACKEND_NOTE =
  "The businesses suite isn\u2019t enabled on this server yet — ask your assistant to apply the pending businesses migration, then retry.";

function loadPins() {
  try {
    const raw = JSON.parse(localStorage.getItem(PINS_KEY) || "[]");
    return new Set(Array.isArray(raw) ? raw.filter((id) => typeof id === "string") : []);
  } catch {
    return new Set();
  }
}

function savePins(set) {
  try { localStorage.setItem(PINS_KEY, JSON.stringify([...set])); } catch { /* storage unavailable */ }
}

export function businessInitials(name) {
  const words = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "JD";
  return words.slice(0, 2).map((word) => word[0] || "").join("").toUpperCase();
}

export function formatBusinessDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

export function buildBusinessRows({ organisation, blueprints, businesses, userName }) {
  const owner = String(userName || "").trim() || "Workspace";
  const rows = [];
  if (organisation?.name) {
    rows.push({
      id: "current",
      kind: "current",
      name: organisation.name,
      industry: null,
      status: "current",
      owner,
      date: organisation.created_at || organisation.createdAt || null,
    });
  }
  for (const business of Array.isArray(businesses) ? businesses : []) {
    if (!business?.id) continue;
    rows.push({
      id: `business:${business.id}`,
      kind: "business",
      name: business.name || "Untitled business",
      industry: business.industry || null,
      status: business.status || "active",
      owner: business.owner_name || owner,
      date: business.created_at || null,
      description: business.description || "",
      raw: business,
    });
  }
  for (const blueprint of Array.isArray(blueprints) ? blueprints : []) {
    if (!blueprint?.id) continue;
    // A blueprint that already has a business profile is shown once — as
    // that business — never twice.
    if (businessForBlueprint(businesses, blueprint)) continue;
    rows.push({
      id: `blueprint:${blueprint.id}`,
      kind: "blueprint",
      name: blueprint.title || "Untitled business",
      industry: blueprint.industry || null,
      status: blueprint.status || "draft",
      owner,
      date: blueprint.created_at || null,
      raw: blueprint,
    });
  }
  return rows;
}

export function BusinessFormModal({ mode = "create", initial = null, busy = false, error = "", onClose, onSubmit }) {
  const [name, setName] = useState(initial?.name || "");
  const [industry, setIndustry] = useState(initial?.industry || "");
  const [description, setDescription] = useState(initial?.description || "");

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = (e) => {
    e.preventDefault();
    if (name.trim().length < 2 || busy) return;
    onSubmit?.({ name: name.trim(), industry: industry.trim(), description: description.trim() });
  };

  return (
    <div className="jd-sheet-backdrop" role="presentation" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <form className="jd-sheet" role="dialog" aria-modal="true" aria-labelledby="jd-business-form-title" onSubmit={submit}>
        <div className="jd-sheet-head">
          <div>
            <p className="jd-hub-eyebrow" style={{ marginBottom: 2 }}>{mode === "create" ? "NEW BUSINESS" : "BUSINESS SETTINGS"}</p>
            <h2 className="jd-sheet-title" id="jd-business-form-title">{mode === "create" ? "Register a business" : "Edit business"}</h2>
          </div>
          <button type="button" className="jd-icon-circle" aria-label="Close dialog" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
          Business name
          <input required minLength={2} maxLength={140} autoFocus value={name} onChange={(e) => setName(e.target.value)}
            placeholder="e.g. James Beats Records" className="jd-sheet-field" />
        </label>
        <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
          Industry
          <input maxLength={120} value={industry} onChange={(e) => setIndustry(e.target.value)}
            placeholder="e.g. Music & entertainment" className="jd-sheet-field" />
        </label>
        <label style={{ display: "grid", gap: 6, fontSize: 12, fontWeight: 600 }}>
          One-line description
          <textarea rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)}
            placeholder="What does this business do, and for whom?" className="jd-sheet-field" style={{ resize: "vertical" }} />
        </label>

        {error && <p role="alert" style={{ fontSize: 12, color: "var(--jd-red, #c8372d)", margin: 0, lineHeight: 1.5 }}>{error}</p>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="jd-sheet-action-btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="jd-hub-primary-btn" disabled={busy || name.trim().length < 2}>
            {busy ? (mode === "create" ? "Creating…" : "Saving…") : (mode === "create" ? "Create business" : "Save changes")}
          </button>
        </div>
      </form>
    </div>
  );
}

export function BusinessMenu({ anchor = null, row, pinned, onPin, onClose, onOpen, onOpenSettings, onOpenBilling, onSwitchOrganisation, onOpenBlueprint, onEditBusiness, onToggleArchive, onDeleteBusiness, canSetUpBlueprint = false }) {
  const menuRef = useRef(null);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    const onPointer = (e) => { if (!menuRef.current?.contains(e.target)) onClose?.(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer, true);
    };
  }, [onClose]);

  const isArchived = row.status === "archived";

  return (
    <div
      className={"jd-business-menu" + (anchor ? " is-anchored" : "")}
      style={anchor ? { top: anchor.top, bottom: anchor.bottom, right: anchor.right } : undefined}
      role="menu" aria-label={`Actions for ${row.name}`} ref={menuRef}>
      {row.kind === "business" ? (
        <>
          <button type="button" role="menuitem" onClick={() => { onClose?.(); onEditBusiness?.(row); }}>
            <Pencil size={15} />
            <span>Edit business info</span>
            <ChevronRight size={14} className="jd-menu-chevron" />
          </button>
          {onToggleArchive && (
            <button type="button" role="menuitem" onClick={() => { onClose?.(); onToggleArchive(row); }}>
              {isArchived ? <ArchiveRestore size={15} /> : <Archive size={15} />}
              <span>{isArchived ? "Restore business" : "Archive business"}</span>
              <ChevronRight size={14} className="jd-menu-chevron" />
            </button>
          )}
        </>
      ) : (
        <>
          <button type="button" role="menuitem" onClick={() => { onClose?.(); onOpen?.(row); }}>
            {row.kind === "current" ? <Building2 size={15} /> : <Briefcase size={15} />}
            <span>{row.kind === "current" ? "Open workspace" : canSetUpBlueprint ? "Open business" : "View blueprint"}</span>
            <ChevronRight size={14} className="jd-menu-chevron" />
          </button>
          {row.kind === "current" && onSwitchOrganisation && (
            <button type="button" role="menuitem" onClick={() => { onClose?.(); onSwitchOrganisation(); }}>
              <Landmark size={15} />
              <span>Switch organisation</span>
              <ChevronRight size={14} className="jd-menu-chevron" />
            </button>
          )}
          {row.kind === "blueprint" && onOpenBlueprint && (
            <button type="button" role="menuitem" onClick={() => { onClose?.(); onOpenBlueprint(row); }}>
              <Building2 size={15} />
              <span>Open in Operations</span>
              <ChevronRight size={14} className="jd-menu-chevron" />
            </button>
          )}
          {row.kind === "current" && onOpenSettings && (
            <button type="button" role="menuitem" onClick={() => { onClose?.(); onOpenSettings(); }}>
              <Settings size={15} />
              <span>Business settings</span>
              <ChevronRight size={14} className="jd-menu-chevron" />
            </button>
          )}
          {row.kind === "current" && onOpenBilling && (
            <button type="button" role="menuitem" onClick={() => { onClose?.(); onOpenBilling(); }}>
              <Wallet size={15} />
              <span>Billing &amp; plan</span>
              <ChevronRight size={14} className="jd-menu-chevron" />
            </button>
          )}
        </>
      )}
      <div className="jd-business-menu-rule" role="separator" />
      <button type="button" role="menuitem" onClick={() => { onPin?.(row); onClose?.(); }}>
        <Pin size={15} />
        <span>{pinned ? "Unpin business" : "Pin business"}</span>
        {pinned && <Check size={14} className="jd-menu-chevron" aria-hidden="true" />}
      </button>
      {row.kind === "business" && onDeleteBusiness && (
        <button type="button" role="menuitem" className="is-danger" onClick={() => { onClose?.(); onDeleteBusiness(row); }}>
          <Trash2 size={15} />
          <span>Delete business…</span>
        </button>
      )}
    </div>
  );
}

export function BusinessesHub({
  user,
  organisation,
  canManageBusinesses = false,
  onOpenWorkspace,
  onOpenBusiness,
  onOpenBlueprint,
  onOpenSettings,
  onOpenBilling,
  onSwitchOrganisation,
  onAdoptBlueprint,
  onBusinessesChanged,
  notify,
}) {
  const confirmAction = useConfirm();
  const [blueprints, setBlueprints] = useState(null);
  const [blueprintsError, setBlueprintsError] = useState("");
  const [serverBusinesses, setServerBusinesses] = useState(null);
  const [backendNotice, setBackendNotice] = useState("");
  const [noticeDismissed, setNoticeDismissed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(true);
  const [menuFor, setMenuFor] = useState(null);
  const [menuAnchor, setMenuAnchor] = useState(null);
  const [pins, setPins] = useState(loadPins);
  const [formState, setFormState] = useState(null); // { mode: "create" } | { mode: "edit", row }
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [adoptingRowId, setAdoptingRowId] = useState(null);

  const loadBlueprints = useCallback(async () => {
    if (!canManageBusinesses) { setBlueprints([]); return; }
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "organisation.blueprints.list" },
      });
      if (error || data?.error || !Array.isArray(data?.blueprints)) {
        throw new Error(data?.error || "Could not load planned businesses");
      }
      setBlueprints(data.blueprints);
      setBlueprintsError("");
    } catch (err) {
      console.warn("[JD businesses]", err?.message || err);
      setBlueprintsError("Planned businesses could not be loaded. Your current organisation is shown below.");
      setBlueprints([]);
    }
  }, [canManageBusinesses]);

  const loadServerBusinesses = useCallback(async () => {
    if (!canManageBusinesses) return;
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.list" },
      });
      if (error || data?.error || !Array.isArray(data?.businesses)) {
        throw new Error(data?.error || "Businesses list unavailable");
      }
      setServerBusinesses(data.businesses);
      setBackendNotice("");
    } catch (err) {
      console.warn("[JD businesses] businesses.list unavailable:", err?.message || err);
      setServerBusinesses(null);
      setBackendNotice(BUSINESSES_BACKEND_NOTE);
    }
  }, [canManageBusinesses]);

  const refreshAll = useCallback(async () => {
    setLoading(true);
    await Promise.allSettled([loadBlueprints(), loadServerBusinesses()]);
    setLoading(false);
  }, [loadBlueprints, loadServerBusinesses]);

  useEffect(() => { void refreshAll(); }, [refreshAll]);

  const rows = useMemo(
    () => buildBusinessRows({ organisation, blueprints: blueprints || [], businesses: serverBusinesses || [], userName: user?.name }),
    [organisation, blueprints, serverBusinesses, user?.name]
  );

  const statuses = useMemo(
    () => [...new Set(rows.map((row) => row.status).filter(Boolean))],
    [rows]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const visible = rows.filter((row) => {
      if (filter === "pinned" && !pins.has(row.id)) return false;
      if (filter !== "all" && filter !== "pinned" && row.status !== filter) return false;
      if (!q) return true;
      return `${row.name} ${row.industry || ""} ${row.status}`.toLowerCase().includes(q);
    });
    return [...visible].sort((a, b) => {
      const pinDiff = Number(pins.has(b.id)) - Number(pins.has(a.id));
      if (pinDiff !== 0) return pinDiff;
      if (a.kind === "current" && b.kind !== "current") return -1;
      if (b.kind === "current" && a.kind !== "current") return 1;
      return String(b.date || "").localeCompare(String(a.date || ""));
    });
  }, [rows, query, filter, pins]);

  const togglePin = useCallback((row) => {
    setPins((current) => {
      const next = new Set(current);
      if (next.has(row.id)) next.delete(row.id); else next.add(row.id);
      savePins(next);
      return next;
    });
  }, []);

  // A planned business (blueprint) opens like any other business: its
  // business profile is set up first (one tap, no form), then opened. The
  // pin, if any, follows the row to its new business id.
  const openBlueprintAsBusiness = useCallback(async (row) => {
    if (adoptingRowId) return;
    setAdoptingRowId(row.id);
    try {
      const business = await onAdoptBlueprint(row.raw || { id: String(row.id).replace(/^blueprint:/, ""), title: row.name, industry: row.industry, status: row.status });
      if (!business?.id) return;
      setServerBusinesses((current) => [business, ...(current || []).filter((item) => item.id !== business.id)]);
      setPins((current) => {
        if (!current.has(row.id)) return current;
        const next = new Set(current);
        next.delete(row.id);
        next.add(`business:${business.id}`);
        savePins(next);
        return next;
      });
      onOpenBusiness?.(business);
    } finally {
      setAdoptingRowId(null);
    }
  }, [adoptingRowId, onAdoptBlueprint, onOpenBusiness]);

  const openRow = useCallback((row) => {
    if (row.kind === "current") onOpenWorkspace?.();
    else if (row.kind === "business") {
      if (onOpenBusiness) onOpenBusiness(row.raw || { id: String(row.id).replace(/^business:/, ""), name: row.name, industry: row.industry, status: row.status, description: row.description, settings: row.settings });
      else setFormState({ mode: "edit", row });
    } else if (onAdoptBlueprint) void openBlueprintAsBusiness(row);
    else onOpenBlueprint?.(row);
  }, [onOpenWorkspace, onOpenBusiness, onOpenBlueprint, onAdoptBlueprint, openBlueprintAsBusiness]);

  const submitBusinessForm = useCallback(async ({ name, industry, description }) => {
    setFormBusy(true);
    setFormError("");
    const isEdit = formState?.mode === "edit";
    try {
      const body = isEdit
        ? { action: "businesses.update", businessId: formState.row.raw?.id || String(formState.row.id).replace(/^business:/, ""), name, industry, description }
        : { action: "businesses.create", name, industry, description };
      const { data, error } = await supabase.functions.invoke("jd-automation", { body });
      const failed = error || data?.error || (!isEdit && !data?.business);
      if (failed) {
        const unavailable = isBackendUnavailableError(error) || isBackendUnavailableError(data?.error);
        throw new Error(unavailable ? BUSINESSES_BACKEND_NOTE : (data?.error || error?.message || "The business could not be saved."));
      }
      if (isEdit) {
        const updated = data?.business || { ...formState.row.raw, name, industry, description };
        setServerBusinesses((current) => (current || []).map((item) => (item.id === (updated.id || formState.row.raw?.id) ? { ...item, ...updated, name, industry, description } : item)));
        notify?.(`Saved "${name}"`, "success");
      } else {
        setServerBusinesses((current) => [data.business, ...(current || [])]);
        notify?.(`Created "${data.business.name}"`, "success");
      }
      onBusinessesChanged?.();
      setBackendNotice("");
      setFormState(null);
    } catch (err) {
      setFormError(err?.message || "The business could not be saved.");
    } finally {
      setFormBusy(false);
    }
  }, [formState, notify, onBusinessesChanged]);

  const toggleBusinessArchive = useCallback(async (row) => {
    if (!row?.raw?.id) return;
    const nextStatus = row.status === "archived" ? "active" : "archived";
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.update", businessId: row.raw.id, status: nextStatus },
      });
      if (error || data?.error) {
        const unavailable = isBackendUnavailableError(error) || isBackendUnavailableError(data?.error);
        throw new Error(unavailable ? BUSINESSES_BACKEND_NOTE : (data?.error || "The business status could not be changed."));
      }
      setServerBusinesses((current) => (current || []).map((item) => (item.id === row.raw.id ? { ...item, ...(data?.business || {}), status: nextStatus } : item)));
      notify?.(nextStatus === "archived" ? `Archived "${row.name}"` : `Restored "${row.name}"`, "success");
      onBusinessesChanged?.();
    } catch (err) {
      notify?.(err?.message || "The business status could not be changed.", "error");
    }
  }, [notify, onBusinessesChanged]);

  const deleteBusiness = useCallback(async (row) => {
    if (!row?.raw?.id) return;
    if (!confirmAction) { notify?.("Confirmation isn't available right now — delete was not attempted.", "error"); return; }
    const ok = await confirmAction({
      title: "Delete business",
      message: `Delete "${row.name}"? The business record is removed. Any provisioned workspace linked to it is not deleted.`,
      confirmLabel: "Delete",
      danger: true,
      typeToConfirm: row.name,
    });
    if (!ok) return;
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "businesses.delete", businessId: row.raw.id },
      });
      if (error || data?.error) {
        const unavailable = isBackendUnavailableError(error) || isBackendUnavailableError(data?.error);
        throw new Error(unavailable ? BUSINESSES_BACKEND_NOTE : (data?.error || "The business could not be deleted."));
      }
      setServerBusinesses((current) => (current || []).filter((item) => item.id !== row.raw.id));
      notify?.(`Deleted "${row.name}"`, "success");
      onBusinessesChanged?.();
    } catch (err) {
      notify?.(err?.message || "The business could not be deleted.", "error");
    }
  }, [confirmAction, notify, onBusinessesChanged]);

  const blueprintCount = rows.filter((row) => row.kind === "blueprint").length;
  const serverCount = rows.filter((row) => row.kind === "business").length;

  return (
    <section className="jd-hub jd-businesses" aria-labelledby="jd-businesses-title">
      <div className="jd-hub-inner">
        <header className="jd-businesses-header">
          <div className="jd-businesses-heading">
            <h1 className="jd-businesses-title" id="jd-businesses-title">Businesses</h1>
            <HeritageRule compact />
          </div>
          <div className="jd-businesses-actions">
            <button type="button" className="jd-round-btn" aria-label={searchOpen ? "Hide search" : "Search businesses"}
              aria-pressed={searchOpen} onClick={() => setSearchOpen((value) => !value)}>
              <Search size={18} />
            </button>
            <button type="button" className="jd-round-btn" aria-label={filterOpen ? "Hide filters" : "Show filters"}
              aria-pressed={filterOpen} onClick={() => setFilterOpen((value) => !value)}>
              <SlidersHorizontal size={18} />
            </button>
            {canManageBusinesses && (
              <button type="button" className="jd-round-btn" aria-label="Refresh businesses" onClick={refreshAll} disabled={loading}>
                <RefreshCw size={17} className={loading ? "jd-spin" : undefined} />
              </button>
            )}
          </div>
        </header>

        {searchOpen && (
          <label className="jd-hub-search jd-businesses-search">
            <Search size={16} />
            <input type="search" autoFocus aria-label="Search businesses" value={query}
              onChange={(event) => setQuery(event.target.value)} placeholder="Search businesses…" />
            {query && (
              <button type="button" className="jd-businesses-clear" aria-label="Clear search" onClick={() => setQuery("")}>
                <X size={15} />
              </button>
            )}
          </label>
        )}

        {filterOpen && (
          <div className="jd-filter-chips" role="group" aria-label="Filter businesses">
            {/* The workspace row is not a business status, so it gets no filter chip. */}
            {[{ id: "all", label: "All" }, { id: "pinned", label: "Pinned" }].concat(
              statuses.filter((status) => status !== "current").map((status) => ({ id: status, label: String(status).charAt(0).toUpperCase() + String(status).slice(1) }))
            ).map((chip) => (
              <button key={chip.id} type="button" className={`jd-chip${filter === chip.id ? " is-active" : ""}`}
                aria-pressed={filter === chip.id} onClick={() => setFilter(chip.id)}>
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {blueprintsError && <p role="alert" className="jd-businesses-error">{blueprintsError}</p>}

        {backendNotice && !noticeDismissed && (
          <div className="jd-businesses-notice" role="status">
            <Info size={15} aria-hidden="true" />
            <span>{backendNotice}</span>
            <button type="button" className="jd-businesses-notice-action" onClick={refreshAll}>Retry</button>
            <button type="button" className="jd-businesses-clear" aria-label="Dismiss notice" onClick={() => setNoticeDismissed(true)}>
              <X size={15} />
            </button>
          </div>
        )}

        {!filtered.length ? (
          <div className="jd-hub-empty">
            <Briefcase size={26} aria-hidden="true" />
            <h2>{query || filter !== "all" ? "No matching businesses" : "No businesses yet"}</h2>
            <p>
              {query || filter !== "all"
                ? "Try a different search or clear the active filters."
                : "Create your first business to give it departments, budgets, and a JD workforce."}
            </p>
            {query || filter !== "all" ? (
              <button type="button" className="jd-hub-primary-btn" onClick={() => { setQuery(""); setFilter("all"); }}>
                Clear filters
              </button>
            ) : canManageBusinesses ? (
              <button type="button" className="jd-hub-primary-btn" onClick={() => setFormState({ mode: "create" })}>
                <Plus size={15} /> New business
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="jd-business-list">
            {filtered.map((row) => {
              const pinned = pins.has(row.id);
              const date = formatBusinessDate(row.date);
              // The first row is the workspace you're signed in to, not one of
              // your businesses; it says so instead of reading as a "current" one.
              const meta = row.kind === "current"
                ? ["Your workspace", row.owner].filter(Boolean).join(" · ")
                : [row.owner, date, row.industry].filter(Boolean).join(" · ");
              const menuOpen = menuFor === row.id;
              const openLabel = row.kind === "current" || row.kind === "business" ? "Open workspace" : onAdoptBlueprint ? "Open business" : "View blueprint";
              const settingUp = adoptingRowId === row.id;
              return (
                <li key={row.id} className="jd-business-row">
                  <span className={`jd-business-tile${row.kind === "current" || pinned ? " is-navy" : ""}`} aria-hidden="true">
                    {businessInitials(row.name)}
                  </span>
                  <button type="button" className="jd-business-main" onClick={() => openRow(row)}
                    aria-label={`${openLabel}: ${row.name}`} aria-busy={settingUp || undefined} disabled={Boolean(adoptingRowId) && row.kind === "blueprint"}>
                    <span className="jd-business-name-row">
                      <span className="jd-business-name">{row.name}</span>
                      {pinned && <Pin size={12} strokeWidth={2.5} className="jd-business-pin" aria-label="Pinned" fill="currentColor" />}
                      {row.kind === "current" && <span className="jd-business-tag">Workspace</span>}
                      {row.kind === "business" && row.status === "archived" && <span className="jd-business-tag">Archived</span>}
                      {row.kind === "blueprint" && <span className="jd-business-tag">{settingUp ? "Setting up…" : row.status}</span>}
                    </span>
                    <span className="jd-business-meta">{meta}</span>
                  </button>
                  <button type="button" className="jd-icon-circle" aria-label={`More options for ${row.name}`}
                    aria-expanded={menuOpen} onClick={(e) => {
                      if (menuOpen) { setMenuFor(null); setMenuAnchor(null); return; }
                      // Anchor in viewport coordinates and flip above the trigger
                      // when the menu would overflow the bottom of the screen.
                      const rect = e.currentTarget.getBoundingClientRect();
                      const estimated = 340;
                      const openUp = rect.bottom + estimated > window.innerHeight - 8;
                      setMenuAnchor(openUp
                        ? { bottom: window.innerHeight - rect.top + 6, right: Math.max(8, window.innerWidth - rect.right) }
                        : { top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) });
                      setMenuFor(row.id);
                    }}>
                    <MoreHorizontal size={18} />
                  </button>
                  {menuOpen && (
                    <BusinessMenu
                      anchor={menuAnchor}
                      row={row}
                      pinned={pinned}
                      onPin={togglePin}
                      onClose={() => setMenuFor(null)}
                      onOpen={openRow}
                      onOpenBlueprint={onOpenBlueprint}
                      onOpenSettings={onOpenSettings}
                      onOpenBilling={onOpenBilling}
                      onSwitchOrganisation={onSwitchOrganisation}
                      onEditBusiness={(target) => setFormState({ mode: "edit", row: target })}
                      onToggleArchive={canManageBusinesses ? toggleBusinessArchive : undefined}
                      onDeleteBusiness={canManageBusinesses ? deleteBusiness : undefined}
                      canSetUpBlueprint={Boolean(onAdoptBlueprint)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canManageBusinesses && (
          <button type="button" className="jd-business-new" onClick={() => setFormState({ mode: "create" })}>
            <Plus size={18} aria-hidden="true" /> New business
          </button>
        )}

        <p className="jd-businesses-foot">
          {serverCount > 0
            ? `${serverCount} ${serverCount === 1 ? "business" : "businesses"} in this workspace${blueprintCount > 0 ? ` · ${blueprintCount} planned from Operations blueprints` : ""}.`
            : blueprintCount > 0
              ? `${blueprintCount} planned ${blueprintCount === 1 ? "business" : "businesses"} from Operations blueprints.`
              : "Businesses you register and Operations blueprints appear here."}
          {blueprintCount > 0 && onAdoptBlueprint ? " Tap a planned business to set it up for chats." : ""}
        </p>
      </div>

      {formState && (
        <BusinessFormModal
          mode={formState.mode}
          initial={formState.mode === "edit" ? formState.row : null}
          busy={formBusy}
          error={formError}
          onClose={() => { setFormState(null); setFormError(""); }}
          onSubmit={submitBusinessForm}
        />
      )}
    </section>
  );
}
