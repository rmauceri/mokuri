import { PAPER, rgb } from './separation.js';

const channels=[0,1,2];
const hex=c=>'#'+c.map(v=>Math.max(0,Math.min(255,Math.round(v))).toString(16).padStart(2,'0')).join('');
const tone=c=>.26*c[0]+.62*c[1]+.12*c[2];
const linear=Float64Array.from({length:256},(_,i)=>i<=10?i/3294.6:((i/255+.055)/1.055)**2.4);
// OKLab distances distinguish both hue and lightness (including neutral inks).
function lab(r,g,b) {
  r=linear[r];g=linear[g];b=linear[b];
  const l=Math.cbrt(.412221*r+.536333*g+.051446*b),m=Math.cbrt(.211903*r+.680700*g+.107397*b),
    s=Math.cbrt(.088302*r+.281719*g+.629979*b);
  return [.210454*l+.793618*m-.004072*s,1.977998*l-2.428592*m+.450594*s,.025904*l+.782772*m-.808676*s];
}
const dist=(a,b)=>1.3*(a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2;
const swatch=(color,n=0)=>({color,n,lab:lab(...color)});
function closest(point,inks) {
  let best=0,d=Infinity;
  for(let i=0;i<inks.length;i++) {
    const delta=dist(point,inks[i].lab);
    if(delta<d) { d=delta;best=i; }
  }
  return best;
}

export function makeInkNamer(names) {
  const inks=Object.entries(names).map(([hex,name])=>({name,lab:lab(...rgb(hex))}));
  return color=>inks[closest(lab(...rgb(color)),inks)].name;
}

// Seed by uncovered color mass, with paper a fixed competitor but never a paid ink.
// Choose observed swatches, not RGB averages of incompatible hues on a tight budget.
function select(swatches,paper,budget) {
  const centers=[paper],nearest=new Float64Array(swatches.length).fill(Infinity);
  for(let i=0;i<budget;i++) {
    let best=-1,score=0;
    for(let j=0;j<swatches.length;j++) {
      const s=swatches[j],d=nearest[j]=Math.min(nearest[j],dist(s.lab,centers[i].lab));
      const gain=d*Math.sqrt(s.n);
      if(d>.047**2 && gain>score) { best=j;score=gain; }
    }
    if(best<0) break;
    centers.push(swatches[best]);
  }
  return centers;
}
function representative(samples) {
  const sum=[0,0,0];let n=0,best,error=Infinity;
  for(const s of samples) {
    n+=s.n;for(const c of channels) sum[c]+=s.n*s.lab[c];
  }
  for(const c of channels) sum[c]/=n;
  for(const s of samples) {
    const d=dist(s.lab,sum)/Math.pow(s.n,.16);
    if(d<error) {error=d;best=s;}
  }
  return best;
}
function refine(samples,centers) {
  for(let pass=0;pass<5;pass++) {
    const groups=centers.map(()=>[]);
    for(const s of samples) groups[closest(s.lab,centers)].push(s);
    let changed=false;
    for(let i=1;i<centers.length;i++) if(groups[i].length) {
      const next=representative(groups[i]);
      changed ||= centers[i]!==next;centers[i]=next;
    }
    if(!changed) break;
  }
}
const bin=(r,g,b)=>((r>>3)<<10)|((g>>3)<<5)|(b>>3);
function photoSwatches(grid,broad,ids,fine,roles) {
  const fields=Array.from({length:roles?.length??1},()=>new Array(32768));
  for(let p=0;p<grid.length/4;p++) if(grid[p*4+3]) {
    const id=ids?.[p]??0;
    if(ids && !id) continue;
    const i=p*4,j=p*3,r=grid[i],g=grid[i+1],b=grid[i+2];
    // An actual source color gets a strong vote only where the broad study
    // supports it. Thus texture and mixed edge pixels don't buy their own inks.
    const field=roles?.[id]>=3?fine:broad;
    const error=(r-field[j])**2+(g-field[j+1])**2+(b-field[j+2])**2;
    const vote=1/(1+error/(3*18**2))**2;
    const bins=fields[id],k=bin(r,g,b),s=bins[k]??(bins[k]=[0,0,0,0]);
    s[0]+=vote*r;s[1]+=vote*g;s[2]+=vote*b;s[3]+=vote;
  }
  return fields.map(bins=>bins.filter(Boolean).map(s=>swatch(channels.map(c=>Math.round(s[c]/s[3])),s[3])));
}
function makeStyle(centers,value) {
  const palette=centers.map(s=>hex(s.color)),values=centers.map((s,i)=>i?value(s,i):0);
  const lighter=centers.map(s=>{
    let best=0,d=Infinity;
    for(let i=0;i<centers.length;i++) {
      const next=centers[i].lab;
      if(next[0]<s.lab[0]+.06) continue;
      const chroma=Math.hypot(s.lab[1],s.lab[2])*Math.hypot(next[1],next[2]);
      if(i && chroma>.004 && s.lab[1]*next[1]+s.lab[2]*next[2]<.45*chroma) continue;
      const delta=dist(s.lab,next);
      if(delta<d) {d=delta;best=i;}
    }
    return best;
  });
  return {palette,values,lighter};
}

function valueOf({lo,hi}) {
  return s=>{
    const t=hi-lo>40?(tone(s.color)-lo)/(hi-lo):tone(s.color)/255;
    return t>.68?0:t>.32?1:2;
  };
}
export function photoInks(grid,broad,budget,range) {
  const paper=swatch(rgb(PAPER)),[samples]=photoSwatches(grid,broad),{hi,lo}=range;
  // A single block describes the shadow mass; the paper supplies the lights.
  const cutoff=budget===1 && hi-lo>40?(lo+hi)/2:Infinity;
  const eligible=samples.filter(s=>tone(s.color)<=cutoff);
  const lookForContrast=budget===1 && cutoff===Infinity;
  const fitted=select(eligible,paper,lookForContrast?2:budget);
  refine(eligible,fitted);
  let inks=fitted.slice(1).sort((a,b)=>b.lab[0]-a.lab[0]),reveal;
  if(lookForContrast && inks.length===2) {
    // Two distinct hues can have the same value. Reserve the lighter family
    // as paper rather than flooding both masses with the single available ink.
    if(dist(inks[0].lab,inks[1].lab)>.08**2) {reveal=inks[0];inks=[inks[1]];}
    else inks=[fitted[1]];
  }
  const centers=[paper,...inks],comparison=reveal?[...centers,reveal]:centers;
  const style=makeStyle(centers,valueOf(range));
  const table=new Int16Array(32768).fill(-1);
  function role(r,g,b) {
    if(.26*r+.62*g+.12*b>cutoff) return 0;
    const key=bin(r,g,b);
    if(table[key]<0) {
      const id=closest(lab((r&248)+4,(g&248)+4,(b&248)+4),comparison);
      table[key]=id<centers.length?id:0;
    }
    return table[key];
  }
  return {style,role};
}

// Spend extra inks only on a populated role with a real internal value range.
function splitMasses(ids,light,budget) {
  const roles=[0,...[...new Set(ids)].filter(id=>id).sort((a,b)=>a-b)];
  ids=ids.map(id=>roles.indexOf(id));
  const hist=()=>new Uint32Array(256), bins=roles.map(hist);
  for(let p=0;p<ids.length;p++) bins[ids[p]][light[p]]++;
  function stats(h) {
    const n=h.reduce((sum,v)=>sum+v,0);
    function percentile(f) {
      let count=0;for(let j=0;j<256;j++) if((count+=h[j])>=n*f) return j;
    }
    const span=n?percentile(.85)-percentile(.15):0;
    return {score:span*Math.sqrt(n),span,mid:percentile(.5)};
  }
  while(roles.length<=budget) {
    let best=0,score=0,mid=0;
    for(let i=1;i<bins.length;i++) {
      const s=stats(bins[i]);
      if(s.span>=14 && s.score>score) {best=i;score=s.score;mid=s.mid;}
    }
    if(!best) break;
    const src=bins[best],extra=hist(),id=bins.length;
    // Keep both sides populated even when the median is the brightest value.
    if(!src.subarray(mid+1).some(n=>n)) mid--;
    extra.set(src.subarray(mid+1),mid+1);src.fill(0,mid+1);
    bins.push(extra);roles.push(roles[best]);
    for(let p=0;p<ids.length;p++) if(ids[p]===best && light[p]>mid) ids[p]=id;
  }
  return {ids,roles};
}

export function blossomPhotoInks(ids,light,grid,fine,broad,budget,range) {
  const split=splitMasses(ids,light,budget),bins=photoSwatches(grid,broad,split.ids,fine,split.roles);
  const paper=Object.assign(swatch(rgb(PAPER)),{id:0});
  const fields=[paper,...bins.slice(1).map((samples,i)=>Object.assign(representative(samples),
    {id:i+1,n:samples.reduce((sum,s)=>sum+s.n,0)}))];
  const chosen=select(fields.slice(1),paper,budget).sort((a,b)=>a.id-b.id);
  const map=fields.map(s=>closest(s.lab,chosen)),style=makeStyle(chosen,valueOf(range));
  style.roles=chosen.map(s=>split.roles[s.id]);
  return {ids:split.ids.map(id=>map[id]),style};
}
