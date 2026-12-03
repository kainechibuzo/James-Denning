import React from "react";

/** Navy, ivory and brass signature used across public and workspace surfaces. */
export function HeritageRule({ compact = false }) {
  return <span className={`jd-rule${compact ? " is-compact" : ""}`} aria-hidden="true"><i/><i/><i/></span>;
}

/** Engraved JD seal: a small product signature, never a decorative mascot. */
export function HeritageTile({ size = 46, radius = 5, label = "JD" }) {
  return <span aria-hidden="true" style={{
    width: size, height: size, borderRadius: radius, flexShrink: 0,
    background: "var(--jd-navy-deep)", color: "var(--jd-on-navy)",
    display: "grid", placeItems: "center", lineHeight: 1,
    fontFamily: "var(--jd-font-display)", fontStyle: "normal",
    fontSize: Math.round(size * 0.40), letterSpacing: ".02em",
    border: "1px solid var(--jd-hairline-strong)",
  }}>{label}</span>;
}

/** Product wordmark, set in the same display face as the operating folios. */
export function HeritageWordmark({ as: Tag = "span", rule = false, className = "", style }) {
  return <Tag className={className} style={style}>
    <span className="jd-wordmark" style={{fontSize:"inherit"}}><b>James-Denning</b></span>
    {rule && <HeritageRule/>}
  </Tag>;
}

/** Shared brand lockup: tile + wordmark. Used by public pages and the header. */
export function ReferenceBrand({ divided = false }) {
  return <span className={`reference-brand${divided ? " reference-brand-divided" : ""}`}>
    <img src="/design/jd-monogram.png" alt="" width="44" height="35"/>
    <span>James-Denning</span>
  </span>;
}
