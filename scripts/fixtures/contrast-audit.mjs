// Computed text contrast against composited ancestor surfaces. This is not a
// pixel-level audit of artwork, nor a substitute for visual/assistive review.
export async function contrastAudit(page,scope='body'){
 return page.evaluate(scope=>{
  const parse=value=>{
   const input=value.trim().toLowerCase();
   if(input.startsWith('oklch(')){
    const body=input.slice(6,-1).replace(/\s*\/\s*/g,' / ');
    const [channels,alpha]=body.split('/').map(part=>part.trim());
    const values=channels.split(/\s+/);
    if(values.length<3)return[0,0,0,0];
    const number=token=>token.endsWith('%')?parseFloat(token)/100:parseFloat(token);
    const L=number(values[0]);
    const C=values[1].endsWith('%')?parseFloat(values[1])/100*.4:parseFloat(values[1]);
    const hue=values[2].endsWith('turn')?parseFloat(values[2])*360:values[2].endsWith('rad')?parseFloat(values[2])*180/Math.PI:parseFloat(values[2]);
    const a=C*Math.cos(hue*Math.PI/180),b=C*Math.sin(hue*Math.PI/180);
    const l=(L+.3963377774*a+.2158037573*b)**3;
    const m=(L-.1055613458*a-.0638541728*b)**3;
    const s=(L-.0894841775*a-1.291485548*b)**3;
    const linear=[4.0767416621*l-3.3077115913*m+.2309699292*s,-1.2684380046*l+2.6097574011*m-.3413193965*s,-.0041960863*l-.7034186147*m+1.707614701*s];
    const gamma=v=>{v=Math.max(0,Math.min(1,v));return(v<=.0031308?12.92*v:1.055*v**(1/2.4)-.055)*255;};
    const opacity=alpha?(alpha.endsWith('%')?parseFloat(alpha)/100:parseFloat(alpha)):1;
    return[...linear.map(gamma),Number.isFinite(opacity)?opacity:1];
   }
   if(input.startsWith('color(srgb')){
    const n=input.match(/-?[\d.]+/g)?.map(Number);if(!n||n.length<3)return[0,0,0,0];
    return[...n.slice(0,3).map(v=>v*255),n[3]??1];
   }
   const n=input.match(/-?[\d.]+/g)?.map(Number);if(!n||n.length<3)return[0,0,0,0];
   const channels=n.slice(0,3).map((v,i)=>input.slice(input.indexOf('(')+1).split(/[\s,\/]+/)[i]?.endsWith('%')?v*2.55:v);
   return[...channels,n[3]??1];
  };
  const over=(fg,bg)=>fg.slice(0,3).map((v,i)=>v*fg[3]+bg[i]*(1-fg[3]));
  const lum=c=>c.map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  const background=el=>{const chain=[];for(let p=el;p;p=p.parentElement)chain.unshift(p);let bg=[255,255,255];for(const p of chain)bg=over(parse(getComputedStyle(p).backgroundColor),bg);return bg;};
  const visible=el=>{if(!el.getClientRects().length||el.closest('[disabled],[aria-disabled="true"],[inert]'))return false;for(let p=el;p;p=p.parentElement){const s=getComputedStyle(p);if(s.display==='none'||s.visibility==='hidden'||Number(s.opacity)<.99)return false;if(p.tagName==='DETAILS'&&!p.open&&!p.querySelector('summary')?.contains(el))return false;}return true;};
  const findings=[],seen=new Set();let checked=0;
  const check=(el,text,pseudo)=>{
   if(!visible(el))return;const s=getComputedStyle(el,pseudo);let bg=background(el);const color=parse(s.color);const min=(parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.66&&Number(s.fontWeight)>=700))?3:4.5;
   let actual=ratio(over(color,bg),bg);
   // Include gradient stops where controls use a gradient rather than a flat fill.
   if(s.backgroundImage.includes('gradient')){actual=Infinity;for(const c of s.backgroundImage.match(/(?:rgba?|oklch|color)\([^)]*\)/g)||[]){const stop=over(parse(c),bg);actual=Math.min(actual,ratio(over(color,stop),stop));}}
   checked++;if(actual+.01<min){const key=[el.tagName,el.className,s.color,s.backgroundColor,pseudo].join('|');if(seen.has(key))return;seen.add(key);findings.push({tag:el.tagName,class:String(el.className),text:text.slice(0,90),color:s.color,background:bg.map(Math.round),ratio:Number(actual.toFixed(2)),required:min,pseudo});}
  };
  const root=document.querySelector(scope);if(!root)return{checked:0,findings:[]};
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;
  while(node=walker.nextNode()){const text=node.textContent.trim(),el=node.parentElement;if(text&&el&&!el.closest('style,script,svg,option'))check(el,text,null);}
  for(const el of root.querySelectorAll('input,textarea,select')){if(['checkbox','radio','hidden'].includes(el.type))continue;check(el,el.value||el.getAttribute('aria-label')||'input',null);if(el.placeholder)check(el,el.placeholder,'::placeholder');}
  return{checked,findings};
 },scope);
}
