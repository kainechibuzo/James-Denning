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
export let C=LIGHT;
export const setTheme=dark=>{C=dark?DARK:LIGHT};
export const PLAN_COLORS={free:{bg:"#f1f2f5",color:"#60616b"},starter:{bg:"#ececf0",color:"#34353b"},pro:{bg:"#dddfe5",color:"#17191c"},enterprise:{bg:"#17191c",color:"#ffffff"}};
