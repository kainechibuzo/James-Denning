import React,{useState} from "react";
import {ArrowLeft,ArrowRight,ShieldCheck,Mail,LockKeyhole,Eye,EyeOff,FileText,ClipboardCheck,Activity} from "lucide-react";
import {HeritageTile,HeritageWordmark,HeritageRule} from "../components/reference-brand.jsx";
import {supabase,db} from "../supabaseClient.js";

function Brand(){return <span className="jd-auth-brand-lockup"><HeritageTile size={38}/><span><HeritageWordmark/><HeritageRule compact/></span></span>}
function GoogleMark(){return <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path fill="#4285F4" d="M17.64 9.2c0-.64-.06-1.25-.16-1.84H9v3.48h4.84a4.14 4.14 0 0 1-1.8 2.72v2.26h2.92c1.7-1.57 2.68-3.88 2.68-6.62Z"/><path fill="#34A853" d="M9 18c2.43 0 4.47-.8 5.96-2.18l-2.92-2.26c-.8.54-1.84.86-3.04.86-2.34 0-4.32-1.58-5.03-3.7H.96v2.33A9 9 0 0 0 9 18Z"/><path fill="#FBBC05" d="M3.97 10.72A5.4 5.4 0 0 1 3.69 9c0-.6.1-1.18.28-1.72V4.95H.96A9 9 0 0 0 0 9c0 1.45.35 2.82.96 4.05l3.01-2.33Z"/><path fill="#EA4335" d="M9 3.58c1.32 0 2.5.45 3.44 1.35l2.58-2.58C13.46.9 11.42 0 9 0A9 9 0 0 0 .96 4.95l3.01 2.33C4.68 5.16 6.66 3.58 9 3.58Z"/></svg>}
export { PublicLanding } from "./public-landing.jsx";

export function EmailAuthPage({mode="signin",initialError="",onBack,onAuthenticated}){
 const [view,setView]=useState(mode),[email,setEmail]=useState(""),[password,setPassword]=useState(""),[confirmPassword,setConfirmPassword]=useState(""),[name,setName]=useState(""),[org,setOrg]=useState(""),[show,setShow]=useState(false),[busy,setBusy]=useState(false),[googleBusy,setGoogleBusy]=useState(false),[error,setError]=useState(initialError),[message,setMessage]=useState("");
 const configurationMissing=db.isConfigured===false;
 const submit=async e=>{e.preventDefault();setError("");setMessage("");if((view!=="update"&&view!=="invite-sent"&&!email.trim())){setError("Enter your email address.");return}if(!password&&view!=="reset"&&view!=="signup"&&view!=="invite-sent"){setError(view==="update"?"Create a new password to continue.":"Enter your password.");return}if(view==="signup"&&(!name.trim()||!org.trim())){setError("Add your name and organization name.");return}if(view==="update"&&password.length<10){setError("Choose a password with at least 10 characters.");return}if(view==="update"&&password!==confirmPassword){setError("Your passwords do not match.");return}setBusy(true);try{
  if(view==="reset"){const r=await supabase.auth.resetPasswordForEmail(email.trim().toLowerCase(),{redirectTo:window.location.origin});if(r.error)throw r.error;setMessage("If an account exists for that address, a password reset link is on its way.");return}
  if(view==="update"){
   const before=await supabase.auth.getSession();
   if(before.error)throw before.error;
   if(!before.data.session?.user)throw new Error("Your invitation or reset session is missing. Request a fresh link and open it in the same browser.");
   const verified=await supabase.auth.getUser();
   if(verified.error||!verified.data?.user||verified.data.user.id!==before.data.session.user.id)throw new Error("Your invitation session could not be verified. Request a fresh link.");
   const u=await supabase.auth.updateUser({password});
   if(u.error)throw u.error;
   window.history.replaceState({},document.title,window.location.pathname);
   const a=await supabase.auth.getSession();
   if(!a.data.session?.user)throw new Error("Password updated, but the session ended. Sign in again.");
   const p=await supabase.from("profiles").select("*").eq("id",a.data.session.user.id).single();
   if(p.error||!p.data?.school_id)throw new Error("Password updated, but no workspace is linked to this account. Contact your administrator.");
   const s=await db.getSchool(p.data.school_id);
   if(s.error||!s.data)throw new Error("Password updated, but your workspace could not be loaded. Contact your administrator.");
   onAuthenticated({session:a.data.session,user:a.data.session.user,profile:p.data,school:s.data});return
  }
  if(view==="signup"){const r=await db.createSchoolSignup({name:org.trim(),admin_name:name.trim(),admin_email:email.trim().toLowerCase(),redirect_to:window.location.origin});if(r.error)throw new Error(r.error.message||"Workspace creation failed.");setView("invite-sent");setMessage("Your workspace has been created. Check your inbox for an invitation link to verify your email and set your password.");return}
  const a=await supabase.auth.signInWithPassword({email:email.trim().toLowerCase(),password});if(a.error)throw a.error;
  const p=await supabase.from("profiles").select("*").eq("id",a.data.user.id).single();if(p.error||!p.data)throw new Error("Your account is not linked to an organisation workspace yet. Contact your workspace administrator.");
  if(!p.data.school_id)throw new Error("Your account is not connected to a workspace yet.");
  const s=await db.getSchool(p.data.school_id);if(s.error||!s.data)throw new Error("We couldn't load your workspace. Check your access and try again.");
  onAuthenticated({session:a.data.session,user:a.data.session.user,profile:p.data,school:s.data});
 }catch(err){setError(err?.message||"Authentication failed. Please try again.")}finally{setBusy(false)}};
 const signInWithGoogle=async()=>{setError("");setMessage("");setGoogleBusy(true);try{
  const r=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:`${window.location.origin}/?auth=google`,queryParams:{prompt:"select_account"}}});
  if(r.error)throw r.error;
 }catch(err){setError(err?.message||"Google sign-in could not be started. Please try again.");setGoogleBusy(false)}};
 const switchView=next=>{setView(next);setGoogleBusy(false);setError("");setMessage("")};
 return <main className="jd-auth-shell">
  <section className="jd-auth-story" aria-label="James-Denning workspace introduction">
   <button type="button" className="jd-auth-brand" aria-label="Back to site" onClick={onBack}><Brand/></button>
   <div className="jd-auth-story-copy">
    <p className="jd-auth-eyebrow">YOUR WORKSPACE, UNDER YOUR CONTROL</p>
    <h1>The operating record starts here.</h1>
    <p>Sign in to coordinate specialist work, review consequential actions and inspect what your workspace has completed.</p>
    <div className="jd-auth-principles">
     <div><FileText aria-hidden="true"/><span><strong>Plan with context.</strong><small>Objectives, records and constraints stay attached to the brief.</small></span></div>
     <div><ClipboardCheck aria-hidden="true"/><span><strong>Approve with boundaries.</strong><small>Consequential actions remain explicit human decisions.</small></span></div>
     <div><Activity aria-hidden="true"/><span><strong>Inspect the result.</strong><small>Follow status, cost and evidence for authorised work.</small></span></div>
    </div>
   </div>
   <small>© {new Date().getFullYear()} James-Denning</small>
  </section>
  <section className="jd-auth-panel">
   <div className="jd-auth-card">
    <div className="jd-auth-card-top"><span>ACCOUNT ACCESS</span><button type="button" onClick={onBack}><ArrowLeft size={15} aria-hidden="true"/>Back to site</button></div>
    <div className="jd-auth-heading"><p className="jd-auth-kicker"><ShieldCheck size={15} aria-hidden="true"/>Secure workspace access</p><h2>{view==="signup"?"Create your organisation workspace":view==="reset"?"Reset your password":view==="update"?"Choose a new password":view==="invite-sent"?"Check your email":"Welcome back"}</h2><p>{view==="signup"?"Set up your organisation. We’ll email you a secure invitation to verify your address and choose your password.":view==="reset"?"Enter your work email. If an account exists, we’ll send a secure password reset link.":view==="update"?"Accept your invitation by creating a password. You will enter your workspace after it is saved.":view==="invite-sent"?"Open the secure invitation sent to your email address to verify your account and choose your password.":"Enter your work email and password to continue to your operating workspace."}</p></div>
    {configurationMissing&&<div className="jd-auth-notice" role="alert">{db.configurationError}</div>}
    {error&&<div className="jd-auth-notice" role="alert">{error}</div>}{message&&<div className="jd-auth-notice" role="status">{message}</div>}
    {view==="signin"&&<><button className="jd-auth-google" type="button" onClick={signInWithGoogle} disabled={busy||googleBusy||configurationMissing}><GoogleMark/>{googleBusy?"Opening Google…":"Continue with Google"}</button><p className="jd-auth-provider-note">For Google accounts already linked to a workspace.</p><div className="jd-auth-divider"><span>or use email</span></div></>}
    {view!=="invite-sent"&&<form className="jd-auth-form" onSubmit={submit}>
     {view==="signup"&&<><label>Full name<input required autoComplete="name" value={name} onChange={e=>setName(e.target.value)} placeholder="Your full name"/></label><label>Organisation name<input required autoComplete="organization" value={org} onChange={e=>setOrg(e.target.value)} placeholder="Your organisation name"/></label></>}
     {view!=="update"&&<label>Work email<div className="jd-auth-input"><Mail size={17} aria-hidden="true"/><input type="email" required autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@company.com"/></div></label>}
     {view!=="reset"&&view!=="signup"&&<label>{view==="update"?"New password":"Password"}<div className="jd-auth-input"><LockKeyhole size={17} aria-hidden="true"/><input required minLength={view==="signin"?undefined:10} type={show?"text":"password"} autoComplete={view==="signin"?"current-password":"new-password"} value={password} onChange={e=>setPassword(e.target.value)} placeholder={view==="signin"?"Your password":"At least 10 characters"}/><button type="button" aria-label={show?"Hide password":"Show password"} onClick={()=>setShow(!show)}>{show?<EyeOff size={18}/>:<Eye size={18}/>}</button></div></label>}
     {view==="signin"&&<button className="jd-auth-forgot" type="button" onClick={()=>switchView("reset")}>Forgot password?</button>}
     {view==="update"&&<label>Confirm new password<input required minLength={10} type="password" autoComplete="new-password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} placeholder="Enter the same password again"/></label>}
     <button className="jd-auth-submit" disabled={busy||googleBusy||configurationMissing} type="submit">{busy?"Please wait…":view==="signup"?"Send verification email":view==="reset"?"Send reset link":view==="update"?"Create password & continue":"Sign in"}<ArrowRight size={17} aria-hidden="true"/></button>
    </form>}
    <div className="jd-auth-switch">{view==="update"?"Your password is stored by Supabase Auth.":view==="invite-sent"?"Already received your invitation? ":"New to James-Denning? "}{view!=="update"&&<button type="button" onClick={()=>switchView(view==="signup"||view==="invite-sent"?"signin":view==="signin"?"signup":"signin")}>{view==="invite-sent"?"Sign in":view==="signin"?"Create an account":"Sign in"}</button>}</div>
   </div>
  </section>
 </main>;
}
