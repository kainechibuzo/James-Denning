/**
 * Shared UI Primitives
 *
 * Exports all reusable presentational components used across the workspace:
 * ErrorBoundary, DangerBtn, Logo, Card, Btn, Badge, Inp, Sel, Modal,
 * Toast, StatCard, Th, TRow, Spinner, PDFViewer, ICON_MAP, AppIcon,
 * ActionsMenu, PageHeader, EmptyState.
 *
 * C is imported as a live ES-module binding from config/theme.js —
 * it always reflects the current palette because setTheme() is called
 * by DarkProvider on every toggle.
 */

import React, { useId, useState, useEffect, useRef, Component } from "react";
import ReactDOM from "react-dom";
import { ArrowLeft, LayoutDashboard, Users, Link2, TrendingUp, Megaphone, Mail, Inbox, History, CheckCircle2, Wallet, Settings, ReceiptText, Bell, Plus, Pencil, Trash2, Eye, EyeOff, Download, Send, Search, Filter, RefreshCw, X, Check, AlertTriangle, Info, LogOut, UserCircle, Calendar, Clock, Star, Home, Menu, Lock, Unlock, Shield, Key, Globe, Phone, Building2, Image, File, Folder, Archive, Database, Activity, PieChart, BarChart2, TrendingDown, Banknote, Calculator, BookMarked, Award, ClipboardList, UserCheck, UserX, Table, CheckCircle, Share2, Printer, Save, Copy, Target, Package, Type, MapPin as MapPinIcon } from "lucide-react";

import "../styles/premium-theme.css";

import { C, LIGHT } from "../config/theme.js";
import { useIsMobile }    from "../utils/hooks.js";
import { useOrganization } from "../contexts/organization.jsx";
import { useConfirm }     from "../contexts/confirm.jsx";
import { isNative }       from "../utils/platform.js";
import { PRODUCT }         from "../config/product.js";

// ── Error Boundary ─────────────────────────────────────────────────────────────
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { hasError:false, error:null, info:null }; }
  static getDerivedStateFromError(error) { return { hasError:true, error }; }
  componentDidCatch(error, info) { console.error("JAMES-DENNING Error:", error, info); this.setState({ info }); }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center",
          background:"var(--jd-canvas)", fontFamily:"'JD Inter',system-ui,sans-serif", padding:24 }}>
          <div style={{ background:"var(--jd-card)", borderRadius:20, padding:"38px 32px", maxWidth:500, width:"100%",
            boxShadow:"0 24px 60px rgba(0,0,0,.35)", textAlign:"center" }}>
            <div style={{ marginBottom:14 }}><Shield size={52} color={C.blue}/></div>
            <div style={{ fontSize:21, fontWeight:900, color:"var(--jd-text-soft)", marginBottom:8 }}>Something went wrong</div>
            <div style={{ fontSize:13, color:"var(--jd-muted)", lineHeight:1.7, marginBottom:6 }}>
              The workspace hit an unexpected error. Your data is safe — this is a display issue only.
            </div>
            <div style={{ fontSize:12, color:"var(--jd-muted)", lineHeight:1.6, marginBottom:20 }}>
              Click <b>Try Again</b> to dismiss, or <b>Reload</b> if the issue persists.
            </div>
            {this.state.error?.message && (
              <details style={{ textAlign:"left", marginBottom:20 }}>
                <summary style={{ cursor:"pointer", fontSize:12, color:"var(--jd-muted)", fontWeight:600, userSelect:"none" }}>
                  Technical details
                </summary>
                <pre style={{ background:"var(--jd-soft)", borderRadius:8, padding:"10px 12px", fontSize:11,
                  color:"var(--jd-text-soft)", overflow:"auto", maxHeight:120, marginTop:6, border:"1px solid var(--jd-muted)",
                  whiteSpace:"pre-wrap", wordBreak:"break-word" }}>
                  {this.state.error.message}
                </pre>
              </details>
            )}
            <div style={{ display:"flex", gap:10 }}>
              <button onClick={() => this.setState({ hasError:false, error:null, info:null })}
                style={{ flex:1, background:"var(--jd-card)", color:"var(--jd-text)", border:"1px solid var(--jd-border)",
                  padding:"12px", borderRadius:10, fontWeight:700, fontSize:13, cursor:"pointer" }}>
                <RefreshCw size={14}/> Try Again
              </button>
              <button onClick={() => window.location.reload()}
                style={{ flex:1, background:"var(--jd-text)", color:"var(--jd-card)", border:"none", padding:"12px",
                  borderRadius:10, fontWeight:800, fontSize:13, cursor:"pointer",
                  boxShadow:"0 4px 14px rgba(74,74,74,.4)" }}>
                Reload workspace
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Danger Button ──────────────────────────────────────────────────────────────
export function DangerBtn({ label, icon, typePhrase, onClick }) {
  const confirm = useConfirm();
  const handle = async () => {
    const ok = await confirm({
      title: `${label}`,
      message: "This action is IRREVERSIBLE and will permanently delete all records. Type the phrase below to confirm.",
      icon: null, confirmLabel: label, danger: true, typeToConfirm: typePhrase,
    });
    if (ok) onClick();
  };
  return (
    <button onClick={handle}
      style={{ display:"flex", alignItems:"center", gap:6, padding:"8px 14px",
        border:`1px solid ${C.red}40`, background:C.redPale,
        color:C.red, borderRadius:8, cursor:"pointer", fontSize:12, fontWeight:700 }}>
      {icon} {label}
    </button>
  );
}

// ── Logo ───────────────────────────────────────────────────────────────────────
export function Logo({ size = 44 }) {
  const ctx  = useOrganization();
  const logo = ctx?.orgLogo;
  if (logo) {
    return <img src={logo} alt="Organization logo" style={{ width:size, height:size, objectFit:"contain", borderRadius:size*0.18, background:"transparent" }}/>;
  }
  return (
    <img src="/design/jd-tile.png" width={size} height={size} alt={PRODUCT.name} style={{borderRadius:size*.26,objectFit:"contain"}}/>
  );
}

// ── Card ───────────────────────────────────────────────────────────────────────
export function Card({ children, style = {}, onClick }) {
  const [h, setH] = useState(false);
  const [p, setP] = useState(false);
  return (
    <div className="jd-ui-card" onClick={onClick}
      onMouseEnter={() => onClick && setH(true)}
      onMouseLeave={() => { setH(false); setP(false); }}
      onMouseDown={() => setP(true)}
      onMouseUp={() => setP(false)}
      style={{
        background: "var(--jd-surface)",
        border: "1px solid var(--jd-border)",
        borderRadius: "var(--jd-radius-lg)",
        padding: 22,
        boxShadow: h ? "var(--jd-shadow-md)" : "var(--jd-shadow-sm)",
        cursor: onClick ? "pointer" : "default",
        transform: p ? "scale(0.985)" : (h && onClick ? "translateY(-1px)" : "none"),
        transition: `transform var(--jd-transition-base), box-shadow var(--jd-transition-base)`, ...style }}>
      {children}
    </div>
  );
}

// ── Button ─────────────────────────────────────────────────────────────────────
export function Btn({ children, onClick, color, outline = false, sm = false, xs = false, disabled = false, style = {} }) {
  const [h, setH] = useState(false);
  const [p, setP] = useState(false);
  const base = color || "var(--jd-accent)";
  const pad = xs ? "4px 10px" : sm ? "7px 14px" : "10px 20px";
  const fs = xs ? 11 : sm ? 12 : 13;
  const rad = xs ? "var(--jd-radius-sm)" : sm ? "var(--jd-radius-md)" : "var(--jd-radius-lg)";
  return (
    <button className={`jd-ui-button${outline ? " is-outline" : ""}`} onClick={onClick} disabled={disabled}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => { setH(false); setP(false); }}
      onMouseDown={() => setP(true)}
      onMouseUp={() => setP(false)}
      style={{
        background: disabled ? "var(--jd-surface-hover)"
          : outline ? "transparent"
          : p ? (color ? base : "var(--jd-accent-pressed)")
          : h ? (color ? base : "var(--jd-accent-hover)")
          : base,
        color: disabled ? "var(--jd-text-tertiary)"
          : outline ? base : "var(--jd-card)",
        border: outline ? `1px solid ${disabled ? "var(--jd-border)" : base}` : "none",
        padding: pad, borderRadius: rad, cursor: disabled ? "not-allowed" : "pointer",
        fontSize: fs, fontWeight: 700, display: "inline-flex", alignItems: "center", gap: 5,
        whiteSpace: "nowrap", letterSpacing: ".01em",
        transition: `all var(--jd-transition-fast)`, opacity: disabled ? .55 : 1,
        boxShadow: disabled || outline ? "none"
          : h || p ? `0 0 0 3px color-mix(in srgb, ${base} 20%, transparent)` : "none",
        transform: disabled ? "none" : (p ? "scale(0.985)" : (h ? "translateY(-1px)" : "none")),
        ...style
      }}>
      {children}
    </button>
  );
}

// ── Badge ──────────────────────────────────────────────────────────────────────
export function Badge({ children, color, style = {} }) {
  return (
    <span className="jd-ui-badge" style={{
      background: "var(--jd-accent-surface)",
      border: "1px solid var(--jd-border)",
      color: color || "var(--jd-text-secondary)",
      padding: "3px 10px", borderRadius: "var(--jd-radius-pill)",
      fontSize: "var(--jd-text-xs)", fontWeight: 700, whiteSpace: "nowrap", letterSpacing: ".02em",
      ...style }}>
      {children}
    </span>
  );
}

// ── Input ──────────────────────────────────────────────────────────────────────
export function Inp({ label, value, onChange, type = "text", placeholder = "", disabled = false, required = false, style = {} }) {
  const fieldId = useId();
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: 14 }}>
      {label && (
        <label htmlFor={fieldId} style={{ display: "block", fontSize: "var(--jd-text-xs)", fontWeight: 700,
          color: focused ? "var(--jd-accent)" : "var(--jd-text-secondary)", textTransform: "uppercase",
          letterSpacing: ".05em", marginBottom: 5, transition: `color var(--jd-transition-fast)` }}>
          {label}{required && <span style={{ color: "var(--jd-destructive)" }}> *</span>}
        </label>
      )}
      <input id={fieldId} type={type} value={value ?? ""} onChange={e => onChange(e.target.value)}
        placeholder={placeholder} disabled={disabled}
        onFocus={e => setFocused(true)}
        onBlur={e => setFocused(false)}
        style={{ display: "block", width: "100%", padding: `var(--jd-space-3) var(--jd-space-4)`,
          border: `1.5px solid ${focused ? "var(--jd-border-focus)" : "var(--jd-border)"}`,
          borderRadius: "var(--jd-radius-md)", fontSize: "var(--jd-text-sm)",
          background: disabled ? "var(--jd-surface-hover)" : "var(--jd-surface)",
          color: "var(--jd-text-primary)",
          boxShadow: focused ? `0 0 0 3px color-mix(in srgb, var(--jd-border-focus) 30%, transparent)` : "none",
          outline: "none", boxSizing: "border-box",
          transition: `border-color var(--jd-transition-fast), box-shadow var(--jd-transition-fast)`, ...style }}/>
    </div>
  );
}

// ── Select ─────────────────────────────────────────────────────────────────────
export function Sel({ label, value, onChange, options = [], disabled = false }) {
  const fieldId = useId();
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginBottom: 14 }}>
      {label && (
        <label htmlFor={fieldId} style={{ display: "block", fontSize: "var(--jd-text-xs)", fontWeight: 700,
          color: focused ? "var(--jd-accent)" : "var(--jd-text-secondary)", textTransform: "uppercase",
          letterSpacing: ".05em", marginBottom: 5, transition: `color var(--jd-transition-fast)` }}>
          {label}
        </label>
      )}
      <select id={fieldId} value={value ?? ""} onChange={e => onChange(e.target.value)} disabled={disabled}
        onFocus={e => setFocused(true)}
        onBlur={e => setFocused(false)}
        style={{ display: "block", width: "100%", padding: `var(--jd-space-3) var(--jd-space-4)`,
          border: `1.5px solid ${focused ? "var(--jd-border-focus)" : "var(--jd-border)"}`,
          borderRadius: "var(--jd-radius-md)", fontSize: "var(--jd-text-sm)",
          background: disabled ? "var(--jd-surface-hover)" : "var(--jd-surface)", color: "var(--jd-text-primary)",
          cursor: disabled ? "not-allowed" : "pointer", outline: "none",
          boxShadow: focused ? `0 0 0 3px color-mix(in srgb, var(--jd-border-focus) 30%, transparent)` : "none",
          transition: `border-color var(--jd-transition-fast), box-shadow var(--jd-transition-fast)`,
          boxSizing: "border-box" }}>
        {options.map(o => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
      </select>
    </div>
  );
}

// ── Modal ──────────────────────────────────────────────────────────────────────
export function Modal({ title, children, onClose, width = 520 }) {
  const isMobile = useIsMobile();
  const ring = isMobile ? "var(--jd-radius-md) var(--jd-radius-md) 0 0" : "var(--jd-radius-lg)";
  const headRing = isMobile ? "var(--jd-radius-md) var(--jd-radius-md) 0 0" : "var(--jd-radius-lg) var(--jd-radius-lg) 0 0";
  return (
    <div style={{ position:"fixed", inset:0, background:"rgba(6,6,6,.6)", backdropFilter:"blur(6px)",
      display:"flex",
      alignItems: isMobile ? "flex-end" : "flex-start",
      justifyContent:"center",
      zIndex:800, padding:isMobile ? "0" : "28px 16px", overflowY:isMobile ? "hidden" : "auto" }}
      onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="jd-ui-modal" role="dialog" aria-modal="true" aria-label={title} style={{
        background:"var(--jd-glass-surface-strong)", backdropFilter:"var(--jd-glass-blur)", WebkitBackdropFilter:"var(--jd-glass-blur)",
        border:"1px solid var(--jd-border)",
        borderRadius: ring,
        width:"100%", maxWidth: isMobile ? "100%" : width,
        maxHeight: isMobile ? "92vh" : "none",
        display:"flex", flexDirection:"column",
        boxShadow:"var(--jd-shadow-md)",
        animation: isMobile ? "sheetUp .28s cubic-bezier(.34,1.3,.64,1)" : "modalUp .22s cubic-bezier(.34,1.56,.64,1)",
        transition:"background .2s" }}>
        <div className="jd-ui-modal-head" style={{
          background:"linear-gradient(135deg,var(--jd-accent) 0%,var(--jd-accent-hover) 100%)",
          borderRadius: headRing,
          padding:"16px 22px", flexShrink:0,
          display:"flex", justifyContent:"space-between", alignItems:"center" }}>
          {isMobile && <div style={{ width:36, height:4, borderRadius:2,
            background:"color-mix(in srgb, var(--jd-card) 30%, transparent)", margin:"0 auto 0 0", flexShrink:0 }}/>}
          <span style={{ color:"var(--jd-card)", fontWeight:800, fontSize:15, letterSpacing:".01em", flex:1,
            textAlign: isMobile ? "center" : "left" }}>{title}</span>
          <button aria-label="Close dialog" onClick={onClose}
            style={{ background:"color-mix(in srgb, var(--jd-card) 15%, transparent)", color:"color-mix(in srgb, var(--jd-card) 90%, transparent)",
              border:"1px solid color-mix(in srgb, var(--jd-card) 20%, transparent)", width:30, height:30, borderRadius:"50%",
              cursor:"pointer", fontSize:14, display:"flex", alignItems:"center",
              justifyContent:"center", transition:"background .15s", flexShrink:0 }}
            onMouseEnter={e => e.target.style.background="color-mix(in srgb, var(--jd-card) 28%, transparent)"}
            onMouseLeave={e => e.target.style.background="color-mix(in srgb, var(--jd-card) 15%, transparent)"}>
            <X size={16}/>
          </button>
        </div>
        <div style={{ padding: isMobile ? "20px 16px 32px" : 24, overflowY:"auto" }}>{children}</div>
      </div>
    </div>
  );
}

// ── Toast ──────────────────────────────────────────────────────────────────────
export function Toast({ t, rm }) {
  const msg    = t?.msg  || "";
  const type   = t?.type || "success";
  const onClose = () => rm(t?.id);
  useEffect(() => { const tid = setTimeout(onClose, 4000); return () => clearTimeout(tid); }, []);
  const configs = {
    success: { accent: "var(--jd-success)", icon: "check" },
    error:   { accent: "var(--jd-destructive)", icon: "close" },
    warn:    { accent: "var(--jd-warning)", icon: "warning" },
  };
  const cfg = configs[type] || configs.success;
  return (
    <div style={{
      background: "var(--jd-glass-surface-strong)", backdropFilter: "var(--jd-glass-blur)", WebkitBackdropFilter: "var(--jd-glass-blur)",
      border: "1px solid var(--jd-border)",
      color: "var(--jd-text-primary)", padding: "12px 16px", borderRadius: "var(--jd-radius-pill)",
      fontWeight: 600, fontSize: 13, boxShadow: "var(--jd-shadow-sm)",
      display: "flex", alignItems: "center", gap: 10, minWidth: 240, maxWidth: 360,
      animation: "slideInRight .28s cubic-bezier(.34,1.56,.64,1)" }}>
      <div style={{ width: 22, height: 22, borderRadius: "50%",
        background: `color-mix(in srgb, ${cfg.accent} 20%, transparent)`,
        display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <AppIcon name={cfg.icon} size={13} color={cfg.accent}/>
      </div>
      <span style={{ flex: 1, lineHeight: 1.4 }}>{msg}</span>
      <button onClick={onClose}
        style={{ background: "color-mix(in srgb, var(--jd-card) 15%, transparent)", border: "none", color: "var(--jd-text-secondary)",
          cursor: "pointer", width: 22, height: 22, borderRadius: "50%", fontSize: 12,
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
        <X size={14}/>
      </button>
    </div>
  );
}

// ── Stat Card ──────────────────────────────────────────────────────────────────
export function StatCard({ label, value, icon, color, sub, valueSize = 28 }) {
  const [h, setH] = useState(false);
  const [displayed, setDisplayed] = useState(0);
  const cardColor = color || "var(--jd-accent)";
  const isNum = typeof value === "number" && isFinite(value);

  useEffect(() => {
    if (!isNum) return;
    const duration = 650;
    const start = Date.now();
    const tick = setInterval(() => {
      const t = Math.min((Date.now() - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(value * eased));
      if (t >= 1) clearInterval(tick);
    }, 16);
    return () => clearInterval(tick);
  }, [value]);

  const displayValue = isNum ? displayed : value;

  return (
    <div data-jd-stat="" onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      style={{
        background: "var(--jd-surface)", borderRadius: "var(--jd-radius-lg)", padding: "18px 20px",
        boxShadow: h ? "var(--jd-shadow-md)" : "var(--jd-shadow-sm)",
        border: h ? `1px solid color-mix(in srgb, ${cardColor} 20%, transparent)` : "1px solid var(--jd-border)",
        position: "relative", overflow: "hidden", minWidth: 0, containerType: "inline-size",
        transform: h ? "translateY(-1px)" : "none", transition: `all var(--jd-transition-fast)` }}>
      <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 3,
        background: `linear-gradient(90deg,${cardColor},color-mix(in srgb, ${cardColor} 60%, transparent))` }}/>
      <div style={{ position: "absolute", bottom: -16, right: -16, width: 80, height: 80,
        borderRadius: "50%", background: `color-mix(in srgb, ${cardColor} 8%, transparent)`, transition: "transform .3s",
        transform: h ? "scale(1.2)" : "scale(1)" }}/>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, minWidth: 0 }}>
        <div style={{ minWidth: 0, overflow: "hidden" }}>
          <div style={{ fontSize: 10.5, fontWeight: 700, color: "var(--jd-text-secondary)", textTransform: "uppercase",
            letterSpacing: .9, marginBottom: 8, overflowWrap: "anywhere" }}>{label}</div>
          <div style={{ fontSize: valueSize, fontWeight: 900, color: "var(--jd-text-primary)", lineHeight: 1, marginBottom: sub ? 4 : 0,
            fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}
          >{displayValue}</div>
          {sub && <div style={{ fontSize: 11.5, color: "var(--jd-text-tertiary)", marginTop: 3 }}>{sub}</div>}
        </div>
        <div className="jd-stat-icon" style={{ width: 46, height: 46, borderRadius: 13, flexShrink: 0,
          background: `linear-gradient(135deg,color-mix(in srgb, ${cardColor} 20%, transparent),color-mix(in srgb, ${cardColor} 10%, transparent))`,
          border: `1.5px solid color-mix(in srgb, ${cardColor} 30%, transparent)`,
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20,
          boxShadow: `0 4px 12px color-mix(in srgb, ${cardColor} 25%, transparent)`, transition: "all .2s",
          transform: h ? "scale(1.08)" : "scale(1)" }}>
          {icon}
        </div>
      </div>
    </div>
  );
}

// ── Table Header ───────────────────────────────────────────────────────────────
// Pass `sticky` to keep the header pinned while a long table scrolls.
export function Th({ cols, sticky = false }) {
  const stickyStyle = sticky
    ? { position:"sticky", top:0, zIndex:2, boxShadow:`0 1px 0 ${C.border}` }
    : {};
  return (
    <thead>
      <tr style={{ background:C.offWhite, borderBottom:`1.5px solid ${C.border}` }}>
        {cols.map((c, i) => (
          <th key={i} style={{ padding:"10px 14px", color:C.muted,
            textAlign:"left", fontWeight:700, fontSize:10.5, whiteSpace:"nowrap",
            textTransform:"uppercase", letterSpacing:.8, background:C.offWhite, ...stickyStyle }}>{c}</th>
        ))}
      </tr>
    </thead>
  );
}

// ── Table Row ──────────────────────────────────────────────────────────────────
export function TRow({ cells, i, onClick }) {
  const [h, setH] = useState(false);
  return (
    <tr onMouseEnter={() => setH(true)} onMouseLeave={() => setH(false)}
      onClick={onClick}
      style={{ background:h ? C.bluePale : i%2===0 ? C.white : C.offWhite,
        borderBottom:`1px solid ${C.border}`, transition:"background .1s",
        cursor: onClick ? "pointer" : "default" }}>
      {cells.map((c, j) => <td key={j} style={{ padding:"10px 14px", verticalAlign:"middle", fontSize:13 }}>{c}</td>)}
    </tr>
  );
}


// ── Spinner ────────────────────────────────────────────────────────────────────
export function Spinner({ text = "Loading…" }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", alignItems:"center",
      justifyContent:"center", padding:"56px 24px", gap:16 }}>
      <div style={{ width:40, height:40, borderRadius:"50%",
        border:`3px solid ${C.blue}20`, borderTop:`3px solid ${C.blue}`,
        animation:"spin .7s linear infinite" }}/>
      <div style={{ fontSize:13, color:C.muted, fontWeight:500 }}>{text}</div>
    </div>
  );
}

// ── Skeleton (content-shaped loading placeholder) ──────────────────────────────
export function Skeleton({ width = "100%", height = 14, radius = 6, style = {} }) {
  return (
    <span style={{ display:"inline-block", width, height, borderRadius:radius,
      background:`linear-gradient(90deg, ${C.border}55 25%, ${C.border}aa 37%, ${C.border}55 63%)`,
      backgroundSize:"840px 100%", animation:"skeletonShimmer 1.4s ease-in-out infinite",
      ...style }}/>
  );
}

// ── Table Skeleton (rows of shimmer bars matching a real table's shape) ─────────
export function TableSkeleton({ rows = 6, cols = 5 }) {
  return (
    <tbody>
      {Array.from({ length:rows }).map((_, r) => (
        <tr key={r} style={{ borderBottom:`1px solid ${C.border}` }}>
          {Array.from({ length:cols }).map((_, c) => (
            <td key={c} style={{ padding:"12px 14px" }}>
              <Skeleton width={c === 0 ? "55%" : `${45 + ((r + c) % 4) * 12}%`} height={12}/>
            </td>
          ))}
        </tr>
      ))}
    </tbody>
  );
}

// ── Card Skeleton (stat-card / grid placeholder) ────────────────────────────────
export function CardSkeleton({ height = 90 }) {
  return (
    <div style={{ background:C.white, borderRadius:18, padding:"18px 20px",
      border:`1px solid ${C.border}`, boxShadow:C.shadow, minHeight:height,
      display:"flex", flexDirection:"column", gap:12 }}>
      <Skeleton width="45%" height={10}/>
      <Skeleton width="65%" height={24}/>
      <Skeleton width="35%" height={10}/>
    </div>
  );
}

// ── In-App PDF Viewer (mobile / Capacitor) ─────────────────────────────────────
export function PDFViewer({ html, title, onClose }) {
  const safeTop   = "env(safe-area-inset-top, 0px)";
  const iframeRef = React.useRef(null);
  const [sharing, setSharing] = React.useState(false);
  const [zoom, setZoom]       = React.useState(100);
  const [shareMsg, setShareMsg] = React.useState(null);

  const showBanner = (text, ok = true) => {
    setShareMsg({ text, ok });
    setTimeout(() => setShareMsg(null), 5000);
  };

  const handleShare = async () => {
    setSharing(true);
    try {
      const blob     = new Blob([html], { type:"text/html;charset=utf-8" });
      const safeName = title.replace(/[^a-zA-Z0-9_\-]/g, "_");
      // Use window.File to avoid Lucide File icon shadowing
      const file = new window.File([blob], `${safeName}.html`, { type:"text/html" });
      if (navigator.share && navigator.canShare?.({ files:[file] })) {
        await navigator.share({ files:[file], title, text:`${title} — JAMES-DENNING` });
        showBanner("✅ Shared! Open the file in Chrome → tap ⋮ → Print → Save as PDF", true);
      } else if (navigator.share) {
        const url = URL.createObjectURL(blob);
        await navigator.share({ url, title });
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        showBanner("✅ Link shared! Open it in Chrome → tap ⋮ → Print → Save as PDF", true);
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${safeName}.html`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        showBanner("📥 File downloaded! Open it in Chrome to print as PDF", true);
      }
    } catch (e) {
      if (e.name !== "AbortError") {
        console.warn("[PDFViewer] share error", e);
        showBanner("⚠️ Could not share — try again", false);
      }
    } finally { setSharing(false); }
  };

  const handlePrint = () => {
    const w = iframeRef.current?.contentWindow;
    if (w) { w.focus(); w.print(); }
  };

  return (
    <div style={{ position:"fixed", inset:0, zIndex:9998,
      background:C.offWhite, display:"flex", flexDirection:"column",
      fontFamily:"'JD Inter',system-ui,sans-serif" }}>
      {/* Header */}
      <div style={{ background:`linear-gradient(135deg,${LIGHT.blueDark} 0%,${LIGHT.blue} 100%)`,
        paddingTop:`calc(${safeTop} + 10px)`, paddingBottom:10,
        paddingLeft:12, paddingRight:12,
        display:"flex", alignItems:"center", gap:8, flexShrink:0,
        boxShadow:"0 3px 16px rgba(0,0,0,.3)" }}>
        <button onClick={onClose}
          style={{ color:"var(--jd-card)", background:"color-mix(in srgb, var(--jd-card) 12%, transparent)",
            border:"1px solid color-mix(in srgb, var(--jd-card) 20%, transparent)",
            borderRadius:10, padding:"9px 14px", cursor:"pointer", fontWeight:700, fontSize:13,
            display:"flex", alignItems:"center", gap:5, flexShrink:0, whiteSpace:"nowrap" }}>
          <ArrowLeft size={14}/> Back
        </button>
        <span style={{ color:"var(--jd-card)", fontWeight:700, flex:1, fontSize:13,
          overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", opacity:.9 }}>
          {title}
        </span>
        {!isNative() && (
          <div style={{ display:"flex", alignItems:"center", gap:4, flexShrink:0 }}>
            <button onClick={() => setZoom(z => Math.max(50, z-10))}
              style={{ background:"color-mix(in srgb, var(--jd-card) 12%, transparent)", border:"1px solid color-mix(in srgb, var(--jd-card) 20%, transparent)",
                color:"var(--jd-card)", borderRadius:7, width:28, height:28, cursor:"pointer", fontSize:14,
                display:"flex", alignItems:"center", justifyContent:"center" }}>−</button>
            <span style={{ color:"color-mix(in srgb, var(--jd-card) 70%, transparent)", fontSize:11, minWidth:36, textAlign:"center" }}>{zoom}%</span>
            <button onClick={() => setZoom(z => Math.min(200, z+10))}
              style={{ background:"color-mix(in srgb, var(--jd-card) 12%, transparent)", border:"1px solid color-mix(in srgb, var(--jd-card) 20%, transparent)",
                color:"var(--jd-card)", borderRadius:7, width:28, height:28, cursor:"pointer", fontSize:14,
                display:"flex", alignItems:"center", justifyContent:"center" }}>+</button>
          </div>
        )}
        {!isNative() && (
          <button onClick={handlePrint}
            style={{ color:"var(--jd-card)", background:"color-mix(in srgb, var(--jd-card) 12%, transparent)",
              border:"1px solid color-mix(in srgb, var(--jd-card) 20%, transparent)",
              borderRadius:10, padding:"9px 13px", cursor:"pointer", fontWeight:700,
              fontSize:13, display:"flex", alignItems:"center", gap:5, flexShrink:0 }}>
            Print
          </button>
        )}
        <button onClick={handleShare} disabled={sharing}
          style={{ color:"var(--jd-card)", background:sharing ? "color-mix(in srgb, var(--jd-card) 15%, transparent)" : LIGHT.orange,
            border:"none", borderRadius:10, padding:"9px 16px", cursor:sharing ? "wait" : "pointer",
            fontWeight:800, fontSize:13, display:"flex", alignItems:"center", gap:6, flexShrink:0,
            boxShadow:sharing ? "none" : `0 3px 12px ${LIGHT.orange}55`, whiteSpace:"nowrap",
            opacity:sharing ? .7 : 1 }}>
          {sharing
            ? <><div style={{ width:13, height:13, border:"2px solid color-mix(in srgb, var(--jd-card) 40%, transparent)",
                borderTop:"2px solid var(--jd-card)", borderRadius:"50%", animation:"spin .7s linear infinite" }}/> Wait…</>
            : <>{isNative() ? "Share" : "Download"}</>
          }
        </button>
      </div>
      {/* Tip bar */}
      <div style={{ background:C.amberPale, borderBottom:`1px solid ${C.amber}30`,
        padding:"8px 14px", fontSize:12, color:C.amber, display:"flex",
        alignItems:"center", gap:6, flexShrink:0, lineHeight:1.4 }}>
        {isNative()
          ? <span>Tap <b>Share</b> → open in <b>Chrome</b> → tap ⋮ → <b>Print</b> → <b>Save as PDF</b></span>
          : <span>Use <b>Print</b> to save as PDF, or <b>Download</b> to get the HTML file</span>
        }
      </div>
      {/* Share result banner */}
      {shareMsg && (
        <div style={{
          background: shareMsg.ok ? C.greenPale : C.redPale,
          borderBottom:`1px solid ${shareMsg.ok ? C.green : C.red}40`,
          padding:"9px 14px", fontSize:12,
          color: shareMsg.ok ? C.green : C.red,
          display:"flex", alignItems:"center", gap:6, flexShrink:0, lineHeight:1.5,
          animation:"fadeIn .2s ease",
        }}>
          <span style={{ flexShrink:0 }}>
            {shareMsg.ok ? <CheckCircle size={14} color={C.green}/> : <AlertTriangle size={14} color={C.red}/>}
          </span>
          <span>{shareMsg.text}</span>
          <button onClick={() => setShareMsg(null)}
            style={{ marginLeft:"auto", background:"none", border:"none", cursor:"pointer",
              fontSize:14, color:"inherit", opacity:.6, padding:"0 2px", flexShrink:0 }}><X size={14}/></button>
        </div>
      )}
      {/* Document iframe */}
      <div style={{ flex:1, overflow:"auto", padding:isNative() ? 0 : "12px 0",
        display:"flex", justifyContent:"center", background:C.offWhite }}>
        <iframe
          ref={iframeRef}
          srcDoc={html}
          style={{
            width: isNative() ? "100%" : "calc(100% - 24px)",
            maxWidth: isNative() ? "100%" : 860,
            flex: isNative() ? 1 : "none",
            height: isNative() ? "100%" : "auto",
            minHeight: isNative() ? undefined : "80vh",
            border:"none", background:"var(--jd-card)",
            borderRadius: isNative() ? 0 : 8,
            boxShadow: isNative() ? "none" : "0 4px 24px rgba(0,0,0,.12)",
            transform: isNative() ? undefined : `scale(${zoom/100})`,
            transformOrigin:"top center",
          }}
          title={title}
          sandbox="allow-same-origin allow-scripts allow-modals"/>
      </div>
    </div>
  );
}


// ── Icon Map + AppIcon ─────────────────────────────────────────────────────────
export const ICON_MAP = {
  // Navigation
  dashboard: LayoutDashboard, members: Users,
  announce: Megaphone, mail: Mail, "mail-logs": Inbox,
  "audit-log": History, approvals: CheckCircle2,
  // Actions
  add: Plus, edit: Pencil, delete: Trash2, view: Eye, hide: EyeOff,
  download: Download, send: Send, search: Search, filter: Filter,
  refresh: RefreshCw, close: X, check: Check, warning: AlertTriangle,
  info: Info, logout: LogOut, user: UserCircle, settings: Settings,
  lock: Lock, unlock: Unlock, shield: Shield, key: Key,
  calendar: Calendar, clock: Clock, star: Star, home: Home,
  menu: Menu, bell: Bell, link: Link2, copy: Copy, share: Share2,
  print: Printer, save: Save, archive: Archive, database: Database,
  activity: Activity, chart: BarChart2, "pie-chart": PieChart,
  trending: TrendingUp, "trending-down": TrendingDown,
  wallet: Wallet, banknote: Banknote, receipt: ReceiptText, calculator: Calculator,
  award: Award, bookmark: BookMarked, flag: Archive, target: Target,
  clipboard: ClipboardList, "user-check": UserCheck, "user-x": UserX,
  building: Building2, globe: Globe, phone: Phone, map: MapPinIcon,
  image: Image, file: File, folder: Folder, package: Package,
  pencil: Pencil,
};

export function AppIcon({ name, size = 16, color, style = {} }) {
  const Ic = ICON_MAP[name];
  if (!Ic) return null;
  return <Ic size={size} color={color} style={{ flexShrink:0, ...style }}/>;
}

// ── Actions (⋯) Menu ──────────────────────────────────────────────────────────
export function ActionsMenu({ items }) {
  const [open, setOpen]   = React.useState(false);
  const [pos, setPos]     = React.useState({ btnTop:0, btnRight:0 });
  const btnRef  = React.useRef(null);
  const dropRef = React.useRef(null);
  const closeRef= React.useRef(null);

  React.useEffect(() => {
    if (!open) {
      if (closeRef.current) { document.removeEventListener("mousedown", closeRef.current); closeRef.current = null; }
      return;
    }
    closeRef.current = (e) => {
      if (btnRef.current  && btnRef.current.contains(e.target))  return;
      if (dropRef.current && dropRef.current.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", closeRef.current);
    return () => {
      if (closeRef.current) { document.removeEventListener("mousedown", closeRef.current); closeRef.current = null; }
    };
  }, [open]);

  const handleToggle = (e) => {
    e.stopPropagation();
    if (btnRef.current) {
      const r = btnRef.current.getBoundingClientRect();
      setPos({ btnTop:r.top, btnRight:r.right });
    }
    setOpen(o => !o);
  };

  const dropStyle = {
    position:"fixed",
    right: Math.max(8, window.innerWidth - pos.btnRight),
    bottom: window.innerHeight - pos.btnTop + 4,
    zIndex:99999,
    background:C.white,
    border:`1px solid ${C.border}`,
    borderRadius:10,
    boxShadow:"0 -4px 28px rgba(0,0,0,.16), 0 2px 8px rgba(0,0,0,.06)",
    minWidth:196,
    overflow:"hidden",
  };

  return (
    <>
      <button ref={btnRef} onClick={handleToggle}
        style={{ background:open ? C.offWhite : C.white,
          border:`1px solid ${open ? C.blue : C.border}`,
          borderRadius:8, width:32, height:32, cursor:"pointer",
          display:"flex", alignItems:"center", justifyContent:"center",
          fontSize:18, color:open ? C.blue : C.muted,
          transition:"all .15s", flexShrink:0 }}>
        ⋯
      </button>
      {open && ReactDOM.createPortal(
        <div ref={dropRef} style={dropStyle}>
          {items.map((item, i) => (
            item === null
              ? <div key={i} style={{ height:1, background:C.border, margin:"2px 0" }}/>
              : <button key={i}
                  onClick={(e) => { e.stopPropagation(); if (!item.disabled) { item.onClick(); setOpen(false); } }}
                  disabled={!!item.disabled}
                  title={item.disabled ? "No email address on file" : undefined}
                  style={{ display:"flex", alignItems:"center", gap:10, width:"100%",
                    padding:"10px 14px", border:"none", background:"transparent",
                    cursor:item.disabled ? "not-allowed" : "pointer", fontSize:13, fontWeight:600, textAlign:"left",
                    color:item.disabled ? C.light : item.danger ? C.red : item.color || C.text,
                    opacity:item.disabled ? .5 : 1,
                    transition:"background .1s", whiteSpace:"nowrap" }}
                  onMouseEnter={e => { if (!item.disabled) e.currentTarget.style.background = item.danger ? "var(--jd-soft)" : C.offWhite; }}
                  onMouseLeave={e => e.currentTarget.style.background = "transparent"}>
                  <span style={{ width:20, display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
                    <AppIcon name={item.icon || "file"} size={15} color={item.danger ? C.red : item.color || C.muted}/>
                  </span>
                  {item.label}
                </button>
          ))}
        </div>,
        document.body
      )}
    </>
  );
}

// ── Page Header ────────────────────────────────────────────────────────────────
export function PageHeader({ icon, title, subtitle, action, gradient }) {
  const bg = gradient || `linear-gradient(135deg,${C.blue} 0%,${C.blueDark} 100%)`;
  return (
    <div className="jd-page-header" style={{ background:bg, borderRadius:16, padding:"20px 24px", marginBottom:24,
      display:"flex", alignItems:"center", justifyContent:"space-between", gap:16,
      boxShadow:`0 4px 20px ${C.blue}22` }}>
      <div style={{ display:"flex", alignItems:"center", gap:14 }}>
        {icon && (
          <div style={{ background:"color-mix(in srgb, var(--jd-card) 18%, transparent)", borderRadius:12, padding:10,
            display:"flex", alignItems:"center", justifyContent:"center", flexShrink:0 }}>
            {typeof icon === "string"
              ? <AppIcon name={icon} size={22} color="var(--jd-card)"/>
              : React.cloneElement(icon, { size:22, color:"var(--jd-card)" })}
          </div>
        )}
        <div>
          <h2 style={{ color:"var(--jd-card)", fontWeight:900, fontSize:19, margin:0, lineHeight:1.2 }}>{title}</h2>
          {subtitle && (
            <p style={{ color:"color-mix(in srgb, var(--jd-card) 72%, transparent)", fontSize:12.5, margin:"4px 0 0", lineHeight:1.4 }}>
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {action && <div style={{ flexShrink:0 }}>{action}</div>}
    </div>
  );
}

// ── Empty State ────────────────────────────────────────────────────────────────
// EmptyState is used both as a page-level block and inside a table cell that
// spans every column (colSpan). Inside a horizontally scrollable table the full
// column span can be far wider than the phone, so a centred message renders
// centred on the *scroll width* and lands off-screen. The wrapper clips to the
// visible width and centres within that.
export function EmptyState({ icon, title, message, action }) {
  return (
    <div style={{ display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center",
      padding:"48px 24px", textAlign:"center", gap:10,
      position:"relative", maxWidth:"100%", marginInline:"auto" }}>
      <div style={{ width:68, height:68, borderRadius:20, background:C.offWhite,
        border:`1.5px solid ${C.border}`,
        display:"flex", alignItems:"center", justifyContent:"center", marginBottom:4 }}>
        {icon || <Inbox size={28} color={C.muted}/>}
      </div>
      <div style={{ fontSize:15, fontWeight:700, color:C.text }}>{title || "Nothing here yet"}</div>
      {message && <div style={{ fontSize:13, color:C.muted, maxWidth:320, lineHeight:1.5 }}>{message}</div>}
      {action && <div style={{ marginTop:8 }}>{action}</div>}
    </div>
  );
}

