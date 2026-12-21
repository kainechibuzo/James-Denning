/** Ivory workspace palette with white surfaces and restrained navy accents.
 * Legacy semantic names remain API-compatible; labels/icons, not hue, convey status.
 */
const statusLight={green:"#424852",greenPale:"#f4f0e7",greenLight:"#e7e0d3",red:"#8d2f26",redPale:"#f6e7e3",redLight:"#e3c9c4",amber:"#6e5a35",amberPale:"#f4f0e7",purple:"#424852",purplePale:"#f4f0e7",teal:"#424852",tealPale:"#f4f0e7"};
export const LIGHT={
 // Ivory canvas, white working surfaces and navy reserved for key actions.
 orange:"#1e2a42",orangeDark:"#1e2a42",orangePale:"#f4f0e7",orangeLight:"#e7e0d3",
 blue:"#1e2a42",bluePale:"#f4f0e7",blueDark:"#1e2a42",blueLight:"#e7e0d3",
 white:"#fffefb",offWhite:"#f8f4ec",card:"#fffefb",filter:"#f1ece3",
 border:"rgba(30,42,66,.15)",borderLight:"rgba(30,42,66,.08)",text:"#1e2733",textSoft:"#474e57",muted:"#666862",light:"#939088",
 ...statusLight,shadow:"0 2px 4px rgba(0,0,0,.035)",shadowMd:"0 5px 18px rgba(0,0,0,.055)",shadowLg:"0 14px 36px rgba(0,0,0,.08)",shadowXl:"0 24px 56px rgba(0,0,0,.12)"
};
export const DARK={
 // Night palette: navy paper with ivory type. Mirrors the --jd-night-* tokens in
 // styles/dark-theme.css (exact sRGB values) for components that use inline styles.
 orange:"#f2eee6",orangeDark:"#fbf8f2",orangePale:"#222b3c",orangeLight:"#c1bdb5",
 blue:"#f2eee6",bluePale:"#222b3c",blueDark:"#fbf8f2",blueLight:"#c1bdb5",
 white:"#131c2b",offWhite:"#131c2b",card:"#1a2333",filter:"#222b3c",
 border:"rgba(242,238,230,.14)",borderLight:"rgba(242,238,230,.08)",text:"#f2eee6",textSoft:"#d4d1c8",muted:"#c1bdb5",light:"#a29e96",
 green:"#d4d1c8",greenPale:"#222b3c",greenLight:"#2b3446",red:"#d4d1c8",redPale:"#222b3c",redLight:"#2b3446",
 amber:"#d4d1c8",amberPale:"#222b3c",purple:"#d4d1c8",purplePale:"#222b3c",teal:"#d4d1c8",tealPale:"#222b3c",
 shadow:"0 2px 4px rgba(0,0,0,.3)",shadowMd:"0 8px 24px rgba(0,0,0,.34)",shadowLg:"0 20px 45px rgba(0,0,0,.4)",shadowXl:"0 32px 64px rgba(0,0,0,.46)"
};
// Liquid-glass system: frosted surfaces, specular hairlines, ambient elevation.
// Applied per-surface so callers opt in; base palettes above stay untouched.
export const GLASS={
 light:{
  surface:"rgba(255,254,251,.72)",surfaceStrong:"rgba(255,254,251,.88)",surfaceDock:"rgba(248,244,236,.78)",
  blur:"blur(20px) saturate(180%)",blurSoft:"blur(14px) saturate(150%)",
  specular:"inset 0 1px 0 rgba(255,255,255,.65)",specularSoft:"inset 0 1px 0 rgba(255,255,255,.4)",
  shadowRest:"0 2px 8px rgba(30,42,66,.05),0 12px 32px rgba(30,42,66,.06)",
  shadowHover:"0 4px 14px rgba(30,42,66,.07),0 18px 44px rgba(30,42,66,.09)",
  overlay:"rgba(30,42,66,.32)",scrim:"rgba(248,244,236,.55)"
 },
 dark:{
  surface:"rgba(26,35,51,.72)",surfaceStrong:"rgba(26,35,51,.88)",surfaceDock:"rgba(19,28,43,.78)",
  blur:"blur(20px) saturate(160%)",blurSoft:"blur(14px) saturate(140%)",
  specular:"inset 0 1px 0 rgba(242,238,230,.12)",specularSoft:"inset 0 1px 0 rgba(242,238,230,.07)",
  shadowRest:"0 2px 8px rgba(0,0,0,.28),0 12px 32px rgba(0,0,0,.3)",
  shadowHover:"0 4px 14px rgba(0,0,0,.32),0 18px 44px rgba(0,0,0,.38)",
  overlay:"rgba(0,0,0,.52)",scrim:"rgba(19,28,43,.55)"
 }
};
// Spring vocabulary: transform/opacity only, so every animation stays GPU-composited.
export const MOTION={
 press:"scale(0.985)",lift:"translateY(-1px)",
 easeOut:"cubic-bezier(.22,.61,.36,1)",easeSpring:"cubic-bezier(.34,1.3,.5,1)",easeEmphasis:"cubic-bezier(.32,.72,0,1)",
 fast:"140ms",base:"220ms",slow:"320ms",
 stagger:40
};
export const RADIUS={outer:20,card:18,inner:12,pill:999};
export let C=LIGHT;
export const setTheme=dark=>{C=dark?DARK:LIGHT};
export const glass=()=>"undefined"!==typeof document&&document.documentElement.classList.contains("jd-dark")?GLASS.dark:GLASS.light;
export const PLAN_COLORS={free:{bg:"#f1f2f5",color:"#60616b"},starter:{bg:"#ececf0",color:"#34353b"},pro:{bg:"#dddfe5",color:"#17191c"},enterprise:{bg:"#17191c",color:"#ffffff"}};
