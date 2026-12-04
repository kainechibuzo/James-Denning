/** Ivory workspace palette with white surfaces and restrained navy accents.
 * Legacy semantic names remain API-compatible; labels/icons, not hue, convey status.
 */
const statusLight={green:"#424852",greenPale:"#f4f0e7",greenLight:"#e7e0d3",red:"#8d2f26",redPale:"#f6e7e3",redLight:"#e3c9c4",amber:"#6e5a35",amberPale:"#f4f0e7",purple:"#424852",purplePale:"#f4f0e7",teal:"#424852",tealPale:"#f4f0e7"};
export const LIGHT={
 // Ivory canvas, white working surfaces and navy reserved for key actions.
 orange:"#1e2a42",orangeDark:"#1e2a42",orangePale:"#f4f0e7",orangeLight:"#e7e0d3",
 blue:"#1e2a42",bluePale:"#f4f0e7",blueDark:"#1e2a42",blueLight:"#e7e0d3",
 white:"#fffefb",offWhite:"#f8f4ec",card:"#fffefb",filter:"#f1ece3",
 border:"rgba(30,42,66,.15)",borderLight:"rgba(30,42,66,.08)",text:"#202631",textSoft:"#424852",muted:"#666862",light:"#939088",
 ...statusLight,shadow:"0 2px 4px rgba(0,0,0,.035)",shadowMd:"0 5px 18px rgba(0,0,0,.055)",shadowLg:"0 14px 36px rgba(0,0,0,.08)",shadowXl:"0 24px 56px rgba(0,0,0,.12)"
};
export const DARK={
 // True-black canvas with restrained near-black layers for readable depth.
 orange:"#f5f5f5",orangeDark:"#ffffff",orangePale:"#111111",orangeLight:"#a3a3a3",
 blue:"#f5f5f5",bluePale:"#111111",blueDark:"#ffffff",blueLight:"#a3a3a3",
 white:"#000000",offWhite:"#000000",card:"#090909",filter:"#111111",
 border:"#262626",borderLight:"#1b1b1b",text:"#f5f5f5",textSoft:"#d4d4d4",muted:"#a3a3a3",light:"#858585",
 green:"#d4d4d4",greenPale:"#111111",greenLight:"#262626",red:"#d4d4d4",redPale:"#111111",redLight:"#262626",
 amber:"#d4d4d4",amberPale:"#111111",purple:"#d4d4d4",purplePale:"#111111",teal:"#d4d4d4",tealPale:"#111111",
 shadow:"0 2px 4px rgba(0,0,0,.45)",shadowMd:"0 8px 24px rgba(0,0,0,.5)",shadowLg:"0 20px 45px rgba(0,0,0,.58)",shadowXl:"0 32px 64px rgba(0,0,0,.65)"
};
export let C=LIGHT;
export const setTheme=dark=>{C=dark?DARK:LIGHT};
export const PLAN_COLORS={free:{bg:"#f1f2f5",color:"#60616b"},starter:{bg:"#ececf0",color:"#34353b"},pro:{bg:"#dddfe5",color:"#17191c"},enterprise:{bg:"#17191c",color:"#ffffff"}};
