import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Briefcase, Building2, Check, ChevronRight, Landmark, MoreHorizontal, Pin, Plus, RefreshCw,
  Search, Settings, SlidersHorizontal, Wallet, X,
} from "lucide-react";
import { HeritageRule } from "../components/reference-brand.jsx";
import { supabase } from "../supabaseClient.js";

const PINS_KEY = "jd_businesses_pins_v1";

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

export function buildBusinessRows({ organisation, blueprints, userName }) {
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
  for (const blueprint of Array.isArray(blueprints) ? blueprints : []) {
    if (!blueprint?.id) continue;
    rows.push({
      id: `blueprint:${blueprint.id}`,
      kind: "blueprint",
      name: blueprint.title || "Untitled business",
      industry: blueprint.industry || null,
      status: blueprint.status || "draft",
      owner,
      date: blueprint.created_at || null,
    });
  }
  return rows;
}

export function BusinessMenu({ row, pinned, onPin, onClose, onOpen, onOpenSettings, onOpenBilling, onSwitchOrganisation, onOpenBlueprint }) {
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

  return (
    <div className="jd-business-menu" role="menu" aria-label={`Actions for ${row.name}`} ref={menuRef}>
      <button type="button" role="menuitem" onClick={() => { onClose?.(); onOpen?.(row); }}>
        {row.kind === "current" ? <Building2 size={15} /> : <Briefcase size={15} />}
        <span>{row.kind === "current" ? "Open workspace" : "View blueprint"}</span>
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
      <div className="jd-business-menu-rule" role="separator" />
      <button type="button" role="menuitem" onClick={() => { onPin?.(row); onClose?.(); }}>
        <Pin size={15} />
        <span>{pinned ? "Unpin business" : "Pin business"}</span>
        {pinned && <Check size={14} className="jd-menu-chevron" aria-hidden="true" />}
      </button>
    </div>
  );
}

export function BusinessesHub({
  user,
  organisation,
  canManageBusinesses = false,
  onOpenWorkspace,
  onOpenBlueprint,
  onNewBusiness,
  onOpenSettings,
  onOpenBilling,
  onSwitchOrganisation,
  notify,
}) {
  const [blueprints, setBlueprints] = useState(null);
  const [blueprintsError, setBlueprintsError] = useState("");
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [searchOpen, setSearchOpen] = useState(false);
  const [filterOpen, setFilterOpen] = useState(true);
  const [menuFor, setMenuFor] = useState(null);
  const [pins, setPins] = useState(loadPins);

  const loadBlueprints = useCallback(async () => {
    if (!canManageBusinesses) { setBlueprints([]); return; }
    setLoading(true);
    setBlueprintsError("");
    try {
      const { data, error } = await supabase.functions.invoke("jd-automation", {
        body: { action: "organisation.blueprints.list" },
      });
      if (error || data?.error || !Array.isArray(data?.blueprints)) {
        throw new Error(data?.error || "Could not load planned businesses");
      }
      setBlueprints(data.blueprints);
    } catch (err) {
      console.warn("[JD businesses]", err?.message || err);
      setBlueprintsError("Planned businesses could not be loaded. Your current organisation is shown below.");
      setBlueprints([]);
    } finally {
      setLoading(false);
    }
  }, [canManageBusinesses]);

  useEffect(() => { void loadBlueprints(); }, [loadBlueprints]);

  const rows = useMemo(
    () => buildBusinessRows({ organisation, blueprints: blueprints || [], userName: user?.name }),
    [organisation, blueprints, user?.name]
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

  const openRow = useCallback((row) => {
    if (row.kind === "current") onOpenWorkspace?.();
    else onOpenBlueprint?.(row);
  }, [onOpenWorkspace, onOpenBlueprint]);

  const blueprintCount = rows.filter((row) => row.kind === "blueprint").length;

  return (
    <section className="jd-hub jd-businesses" aria-labelledby="jd-businesses-title">
      <div className="jd-businesses-clip" aria-hidden="true">
        <img className="jd-businesses-skyline" src="/design/paris-skyline.webp" alt="" />
      </div>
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
              <button type="button" className="jd-round-btn" aria-label="Refresh businesses" onClick={loadBlueprints} disabled={loading}>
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
            {[{ id: "all", label: "All" }, { id: "pinned", label: "Pinned" }].concat(
              statuses.filter((status) => status !== "current").map((status) => ({ id: status, label: String(status).charAt(0).toUpperCase() + String(status).slice(1) })),
              statuses.includes("current") ? [{ id: "current", label: "Current" }] : []
            ).map((chip) => (
              <button key={chip.id} type="button" className={`jd-chip${filter === chip.id ? " is-active" : ""}`}
                aria-pressed={filter === chip.id} onClick={() => setFilter(chip.id)}>
                {chip.label}
              </button>
            ))}
          </div>
        )}

        {blueprintsError && <p role="alert" className="jd-businesses-error">{blueprintsError}</p>}

        {!filtered.length ? (
          <div className="jd-hub-empty">
            <Briefcase size={26} aria-hidden="true" />
            <h2>{query || filter !== "all" ? "No matching businesses" : "No businesses yet"}</h2>
            <p>
              {query || filter !== "all"
                ? "Try a different search or clear the active filters."
                : "Register a business in Operations to give it departments, budgets, and a JD workforce."}
            </p>
            {query || filter !== "all" ? (
              <button type="button" className="jd-hub-primary-btn" onClick={() => { setQuery(""); setFilter("all"); }}>
                Clear filters
              </button>
            ) : null}
          </div>
        ) : (
          <ul className="jd-business-list">
            {filtered.map((row) => {
              const pinned = pins.has(row.id);
              const date = formatBusinessDate(row.date);
              const meta = [row.owner, date, row.industry].filter(Boolean).join(" · ");
              const menuOpen = menuFor === row.id;
              return (
                <li key={row.id} className="jd-business-row">
                  <span className={`jd-business-tile${row.kind === "current" || pinned ? " is-navy" : ""}`} aria-hidden="true">
                    {businessInitials(row.name)}
                  </span>
                  <button type="button" className="jd-business-main" onClick={() => openRow(row)}
                    aria-label={`${row.kind === "current" ? "Open workspace" : "View blueprint"}: ${row.name}`}>
                    <span className="jd-business-name-row">
                      <span className="jd-business-name">{row.name}</span>
                      {pinned && <Pin size={12} strokeWidth={2.5} className="jd-business-pin" aria-label="Pinned" fill="currentColor" />}
                      {row.kind === "current" && <span className="jd-business-tag">Current</span>}
                      {row.kind === "blueprint" && <span className="jd-business-tag">{row.status}</span>}
                    </span>
                    <span className="jd-business-meta">{meta}</span>
                  </button>
                  <button type="button" className="jd-icon-circle" aria-label={`More options for ${row.name}`}
                    aria-expanded={menuOpen} onClick={() => setMenuFor(menuOpen ? null : row.id)}>
                    <MoreHorizontal size={18} />
                  </button>
                  {menuOpen && (
                    <BusinessMenu
                      row={row}
                      pinned={pinned}
                      onPin={togglePin}
                      onClose={() => setMenuFor(null)}
                      onOpen={openRow}
                      onOpenBlueprint={onOpenBlueprint}
                      onOpenSettings={onOpenSettings}
                      onOpenBilling={onOpenBilling}
                      onSwitchOrganisation={onSwitchOrganisation}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {canManageBusinesses && (
          <button type="button" className="jd-business-new" onClick={onNewBusiness}>
            <Plus size={18} aria-hidden="true" /> New business
          </button>
        )}

        <p className="jd-businesses-foot">
          {blueprintCount > 0
            ? `${blueprintCount} planned ${blueprintCount === 1 ? "business" : "businesses"} from Operations blueprints plus your current workspace.`
            : "Your current workspace. Planned businesses from Operations blueprints appear here."}
        </p>
      </div>
    </section>
  );
}
