import React, { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Activity, Layers3, Menu, X, ShieldCheck, ArrowRight, Check, MessageSquare, ClipboardCheck, LockKeyhole, FileText } from "lucide-react";
import { HeritageTile, HeritageWordmark, HeritageRule } from "../components/reference-brand.jsx";
import "../styles/reference-design.css";
import "../styles/landing-growth.css";
import "../styles/landing-heritage.css";
import "../styles/liquid-glass.css";

const SPECIALIST_TEAMS = [
  {id:"connected",letter:"A",title:"Use connected tools",recommended:true,sub:"Existing agents and integrations",rate:"Choose the best available capability",items:["Claude Code, Codex or a connected coding agent","Research, browser and document tools","One scoped assignment with reviewable output"],time:"Based on the task",cost:"Shown before execution"},
  {id:"custom",letter:"B",title:"Use a JD-managed specialist",recommended:false,sub:"Tenant-approved specialist",rate:"Only when a suitable capability is unavailable",items:["A versioned specialist definition","Explicit tools, permissions and budget","Independent review and outcome evidence"],time:"Based on the task",cost:"Quoted before execution"},
];

function LandingBrand(){return <span className="landing-brand"><HeritageTile size={38}/><span><HeritageWordmark/><HeritageRule compact/></span></span>;}

function OperatingFolio(){
  const rows=[
    {icon:FileText,label:"Research entry conditions",owner:"Market Research",state:"Scope ready"},
    {icon:Layers3,label:"Sequence the launch work",owner:"Operations Lead",state:"Planned"},
    {icon:LockKeyhole,label:"Publish external campaign",owner:"Communications",state:"Approval required"},
  ];
  return <aside className="reference-folio jd-liquid-glass" data-motion="folio" aria-label="Illustrative James-Denning work plan. Sample workflow, not live workspace data.">
    <div className="reference-folio-head"><span>WORK PLAN</span><span>ILLUSTRATIVE · NOT LIVE DATA</span></div>
    <div className="reference-folio-objective"><small>EXAMPLE OBJECTIVE</small><h2>Prepare the regional launch plan.</h2><p>One brief becomes scoped work, named ownership and explicit decision points.</p></div>
    <div className="reference-folio-ledger" aria-label="Example specialist assignments">
      {rows.map(({icon:Icon,label,owner,state},index)=><div className="reference-folio-row" key={label} style={{"--motion-index":index}}>
        <span className="reference-folio-index">{String(index+1).padStart(2,"0")}</span>
        <Icon size={18} aria-hidden="true"/>
        <span className="reference-folio-work"><strong>{label}</strong><small>{owner}</small></span>
        <span className={"reference-folio-state"+(state==="Approval required"?" needs-approval":"")}>{state}</span>
      </div>)}
    </div>
    <div className="reference-folio-record"><ShieldCheck size={18} aria-hidden="true"/><p><strong>Approval before commitment.</strong><br/>Public, financial and irreversible actions stay behind a human decision.</p></div>
    <div className="reference-folio-foot"><span>Plan</span><span>Assign</span><span>Approve</span><span>Record evidence</span></div>
  </aside>;
}

export function PublicLanding({ onSignIn, onGetStarted }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scenario,setScenario] = useState(0);
  const [selectedDemoChoice, setSelectedDemoChoice] = useState(0);
  const [selectedDemoTeam, setSelectedDemoTeam] = useState("full");
  const [selectedDemoAgent, setSelectedDemoAgent] = useState("frontend");
  const scenarios = [
    {
      name:"Business owners",
      question:"What needs my attention this week?",
      answer:"Bring overdue tasks, recorded activity and decisions waiting for you into one conversation.",
      outcome:"A clearer next step, without chasing every update.",
      choices:[
        {letter:"A",label:"Cash-flow & invoice review",desc:"Inspect overdue receivables and upcoming supplier commitments",recommended:true},
        {letter:"B",label:"Pending workspace approvals",desc:"Review 3 operational requests waiting for owner sign-off"},
        {letter:"C",label:"Department progress check",desc:"Summarise completed vs blocked tasks across teams"},
      ],
    },
    {
      name:"Operations teams",
      question:"Turn our launch plan into accountable work.",
      answer:"Prepare tasks, propose responsibilities and review the approvals needed before work moves forward.",
      outcome:"Less scattered follow-up. More visible ownership.",
      choices:[
        {letter:"A",label:"Phased launch checklist",desc:"Sequenced milestones with explicit owner roles and dependencies",recommended:true},
        {letter:"B",label:"Department handoff workflow",desc:"Group work by Operations, Finance and Customer Support"},
        {letter:"C",label:"Risk & approval gates",desc:"Highlight steps that require human sign-off before execution"},
      ],
    },
    {
      name:"Founders",
      question:"Help me plan the business before we build.",
      answer:"Develop a business brief, review assumptions and shape workflows around the way your organisation works.",
      outcome:"Start with a plan you can inspect and improve.",
      choices:[
        {letter:"A",label:"Validate customer demand",desc:"Test target segment assumptions before committing build budget",recommended:true},
        {letter:"B",label:"Lean MVP specification",desc:"Define core user journey, permissions and acceptance criteria"},
        {letter:"C",label:"Unit economics & pricing brief",desc:"Model cost assumptions and margin boundaries"},
      ],
    },
    {
      name:"Specialist teams",
      question:"Build and launch our customer portal MVP.",
      answer:"Choose from connected AI tools first. JD scopes the work, grants only the required permissions, supervises the run and verifies the deliverable.",
      outcome:"Connected capabilities do the specialist work; JD owns the brief, permissions, approval gates and evidence.",
      specialistPreview:true,
    },
  ];
  const landingRef = useRef(null);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const dismiss = event => {
      if (event.key === "Escape") { setMenuOpen(false); menuRef.current?.focus(); }
    };
    document.addEventListener("keydown", dismiss);
    return () => document.removeEventListener("keydown", dismiss);
  }, [menuOpen]);
  useEffect(() => {
    const root = landingRef.current;
    const sections = [...(root?.querySelectorAll("[data-reveal]") || [])];
    if (!sections.length) return;
    // Content remains readable without JavaScript or an observer. The class only
    // starts a finite entrance when a section actually reaches the viewport.
    if (!("IntersectionObserver" in window) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      sections.forEach(section => section.classList.add("is-in-view"));
      return;
    }
    const observer = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add("is-in-view");
        observer.unobserve(entry.target);
      });
    }, {threshold:0.08,rootMargin:"0px 0px -6% 0px"});
    sections.forEach(section => observer.observe(section));
    return () => observer.disconnect();
  }, []);
  return <main ref={landingRef} className="reference-landing">
    <header className="reference-site-header">
      <a href="#top" aria-label="James-Denning home"><LandingBrand/></a>
      <div className="reference-header-actions">
        <button className="landing-signin" aria-label="Sign in to your workspace" onClick={onSignIn}>Sign in</button>
        <button className="reference-primary" onClick={onGetStarted}>Create your workspace <ArrowUpRight aria-hidden="true" /></button>
        <button ref={menuRef} className="reference-menu-button" type="button" aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen} aria-controls="jd-primary-navigation" onClick={() => setMenuOpen(value => !value)}>{menuOpen ? <X/> : <Menu/>}</button>
      </div>
      {menuOpen && <nav id="jd-primary-navigation" className="reference-site-menu" aria-label="Primary navigation">
        <a href="#product" onClick={() => setMenuOpen(false)}>The operating record</a>
        <a href="#how-it-works" onClick={() => setMenuOpen(false)}>How work moves</a>
        <a href="#specialists" onClick={() => setMenuOpen(false)}>Specialist capacity</a>
        <a href="#questions" onClick={() => setMenuOpen(false)}>Questions, answered</a>
        <button onClick={() => { setMenuOpen(false); onSignIn?.(); }}>Sign in</button>
        <button onClick={() => { setMenuOpen(false); onGetStarted?.(); }}>Create your workspace</button>
      </nav>}
    </header>
    <div className="reference-landing-body">
      <section className="reference-hero" id="top">
        <div className="reference-hero-copy" data-motion="hero-copy">
          <p className="landing-eyebrow">AI WORKFORCE OPERATIONS</p>
          <h1>Give every objective a plan, an owner, and <em className="jd-swash">proof.</em></h1>
          <HeritageRule/>
          <p className="reference-lead">James-Denning turns business questions into approved, trackable work. Coordinate AI specialists, keep consequential actions behind human approval, and inspect the operating record when the work is done.</p>
          <div className="reference-hero-actions">
            <button className="reference-primary" onClick={onGetStarted}>Create your workspace <ArrowUpRight aria-hidden="true" /></button>
            <a className="reference-explore" href="#how-it-works">Inspect the workflow <ArrowRight size={17} aria-hidden="true"/></a>
          </div>
          <p className="reference-proof"><ShieldCheck aria-hidden="true"/><span>Your permissions set the boundary. Your approval authorises consequential actions.</span></p>
        </div>
        <OperatingFolio/>
      </section>
      <section className="reference-features" id="product" aria-label="Explore the platform" data-reveal>
        <article><span className="reference-feature-icon"><Activity aria-hidden="true"/></span><div><h2>Coordinate the work</h2><p>Turn an objective into a brief, specialist assignments, dependencies and a reviewable plan.</p></div></article>
        <article><span className="reference-feature-icon"><ClipboardCheck aria-hidden="true"/></span><div><h2>Control the commitment</h2><p>Review cost, permissions and approval gates before authorised operations begin.</p></div></article>
      </section>
      <section className="landing-use-cases" aria-labelledby="use-cases-title" data-reveal>
        <div className="landing-section-heading"><p className="landing-eyebrow">SEE THE HANDOFF</p><h2 id="use-cases-title">Decide what happens next<br/>before work begins.</h2><p>Explore an illustrative brief. Choose a planning path or compare specialist configurations; no workspace data is read and no task is executed.</p></div>
        <div className="landing-scenario">
          <div className="landing-scenario-tabs" aria-label="Explore use cases">{scenarios.map((item,index)=><button key={item.name} type="button" aria-pressed={scenario===index} onClick={()=>{setScenario(index);setSelectedDemoChoice(0);}}>{item.name}</button>)}</div>
          <div className="landing-demo jd-liquid-glass" aria-live="polite">
            <small>ILLUSTRATIVE CONVERSATION · NOT LIVE DATA</small>
            <div className="landing-demo-sequence" key={scenarios[scenario].name}>
            <p className="landing-demo-question"><MessageSquare size={18} aria-hidden="true"/>{scenarios[scenario].question}</p>
            <div className="landing-demo-answer">
              <HeritageTile size={36}/>
              <div className="landing-demo-answer-body">
                <strong>James-Denning</strong>
                <p>{scenarios[scenario].answer}</p>
                {scenarios[scenario].specialistPreview ? (
                  <div className="landing-specialist-preview" aria-label="Interactive specialist team preview">
                    <div className="landing-preview-label">Recommended Specialist Teams</div>
                    {SPECIALIST_TEAMS.map(team=>(
                      <div key={team.id} role="option" tabIndex={0} aria-selected={selectedDemoTeam===team.id} className={"landing-preview-card"+(selectedDemoTeam===team.id?" is-selected":"")} onClick={()=>setSelectedDemoTeam(team.id)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedDemoTeam(team.id);}}}>
                        <span className="landing-preview-top">
                          <span className="landing-preview-radio"/>
                          <span className="landing-preview-badge">{team.letter}</span>
                          <span className="landing-preview-title">
                            <strong>{team.title}</strong>
                            <small>{team.sub} · <b>{team.rate}</b></small>
                          </span>
                          {team.recommended && <span className="landing-preview-rec">Suggested</span>}
                        </span>
                        <span className="landing-preview-checks">{team.items.map(it=><span key={it}><Check size={13} aria-hidden="true"/> {it}</span>)}</span>
                        <span className="landing-preview-foot"><span>Est. time: {team.time}</span><span>Est. cost: {team.cost}</span></span>
                      </div>
                    ))}
                    <div className="landing-preview-single">
                      <div role="option" tabIndex={0} aria-selected={selectedDemoTeam==="single"} className={"landing-preview-single-toggle"+(selectedDemoTeam==="single"?" is-selected":"")} onClick={()=>setSelectedDemoTeam("single")} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedDemoTeam("single");}}}>
                        <span className="landing-preview-radio"/>
                        <span>Or use one agent:</span>
                      </div>
                      <select aria-label="Sample single specialist agent" value={selectedDemoAgent} onChange={e=>{setSelectedDemoTeam("single");setSelectedDemoAgent(e.target.value);}}>
                        <option value="frontend">&lt;/&gt; Frontend Developer Agent (NGN 1,500 / active hr)</option>
                        <option value="research">Market Research Analyst (NGN 1,500 / active hr)</option>
                        <option value="designer">Product & UX Designer (NGN 1,500 / active hr)</option>
                      </select>
                    </div>
                  </div>
                ) : (
                  <div className="landing-choice-preview" role="listbox" aria-label="Sample interactive choices">
                    {scenarios[scenario].choices?.map((choice,cIndex)=>(
                      <div key={choice.letter} role="option" tabIndex={0} aria-selected={selectedDemoChoice===cIndex} className={"landing-preview-card is-compact"+(selectedDemoChoice===cIndex?" is-selected":"")} onClick={()=>setSelectedDemoChoice(cIndex)} onKeyDown={e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();setSelectedDemoChoice(cIndex);}}}>
                        <span className="landing-preview-top">
                          <span className="landing-preview-radio"/>
                          <span className="landing-preview-badge">{choice.letter}</span>
                          <span className="landing-preview-title">
                            <strong>{choice.label}</strong>
                            <small>{choice.desc}</small>
                          </span>
                          {choice.recommended && <span className="landing-preview-rec">Suggested</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <p className="landing-demo-outcome"><Check size={16} aria-hidden="true"/>{scenarios[scenario].outcome}</p>
            </div>
          </div>
        </div>
      </section>
      <section className="landing-rate-book" id="specialists" aria-labelledby="rate-book-title" data-reveal>
        <div className="landing-rate-book-intro"><p className="landing-eyebrow">SPECIALIST CAPACITY, WITH A VISIBLE ESTIMATE</p><h2 id="rate-book-title">Choose the team.<br/>Keep the final say.</h2><p>These example configurations show how scope, active-hour rates and estimates are presented. Actual availability, cost and authorisation are confirmed in your workspace before paid work starts.</p><a href="#how-it-works">Read the operating sequence <ArrowRight size={16} aria-hidden="true"/></a></div>
        <div className="landing-rate-ledger jd-liquid-glass" aria-label="Illustrative specialist team rates">
          <div className="landing-rate-ledger-head"><span>ILLUSTRATIVE SPECIALIST RATES</span><span>ACTIVE-HOUR ESTIMATES</span></div>
          {SPECIALIST_TEAMS.map(team=><article key={team.id}><div><small>{team.sub}</small><h3>{team.title}</h3><p>{team.items.join(" · ")}</p></div><dl><div><dt>Rate</dt><dd>{team.rate}</dd></div><div><dt>Example total</dt><dd>{team.cost}</dd></div></dl></article>)}
          <p className="landing-rate-note">Examples only — not a quote, a live run, or a promise of completion. Specialist usage is separate from the platform subscription.</p>
        </div>
      </section>
      <section id="how-it-works" className="landing-how" aria-labelledby="how-title" data-reveal>
        <div className="landing-section-heading"><p className="landing-eyebrow">A CONTROLLED OPERATING SEQUENCE</p><h2 id="how-title">From intent to an<br/>inspectable record.</h2><p>JD does not treat a generated checklist as completed work. Each stage distinguishes a proposal, an approval and an authorised run.</p></div>
        <div className="landing-steps">{[
          [MessageSquare,"Brief","Frame the objective","Describe the outcome, attach the records that matter and set the constraints the work must respect."],
          [ClipboardCheck,"Approve","Review scope and ownership","Inspect proposed tasks, specialists, active-hour estimates and the actions that need human sign-off."],
          [Activity,"Record","Follow the actual result","Track authorised runs and review completion, failure, cost and evidence without confusing activity with proof."],
        ].map(([Icon,label,title,copy],index)=><article key={label} style={{"--motion-index":index}}><div><span>{label}</span><Icon size={21} aria-hidden="true"/></div><h3>{title}</h3><p>{copy}</p></article>)}</div>
      </section>
      <section className="landing-faq" id="questions" aria-labelledby="faq-title" data-reveal><div className="landing-section-heading"><p className="landing-eyebrow">BEFORE YOU CREATE A WORKSPACE</p><h2 id="faq-title">Clear answers.<br/>No hidden autonomy.</h2></div><div>{[
        ["What can I use JD for?","Use JD to inspect workspace records, prepare business plans and tasks, coordinate specialist work, review proposed changes and follow authorised execution. Available actions depend on the tools, permissions and services connected to your workspace."],
        ["Will JD complete every task automatically?","No. A checklist is a set of records, not a promise of autonomous completion. JD can work through authorised jobs using available tools. Missing information, approvals and work outside those tools may require a person."],
        ["Do I need a fixed department structure?","No. Start with the way your business works. Review proposed roles and workspace changes before adopting them; you don’t need to invent departments just to use JD."],
        ["How does billing work?","The platform subscription and AI employee usage are separate. Specialist examples on this page are illustrative; review the actual scope, active-hour rate and estimate before approving paid work."],
      ].map(([question,answer])=><details key={question}><summary>{question}<span aria-hidden="true">+</span></summary><p>{answer}</p></details>)}</div></section>
      <section className="landing-final-cta" data-reveal><div><p className="landing-eyebrow">PUT THE NEXT OBJECTIVE ON THE RECORD</p><h2>Start with the work.<br/><em className="jd-swash">Keep control of the outcome.</em></h2></div><div><p>Create a workspace for your organisation, then bring JD the objective that needs a plan, an owner and a clear next step.</p><button className="reference-primary" onClick={onGetStarted}>Create your workspace <ArrowRight size={18} aria-hidden="true"/></button><button className="landing-signin" onClick={onSignIn}>Already have an account? Sign in</button></div></section>
      <footer className="landing-footer"><LandingBrand/><span>Objectives into accountable work.</span><a href="#top">Back to top ↑</a></footer>
    </div>
  </main>;
}
