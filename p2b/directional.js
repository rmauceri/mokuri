import { MAX_EDGE, PAPER, rgb } from './separation.js';
import { sample } from './regions.js';
import { components, guidance, studyResult } from './study-grid.js';

const STUDY_EDGE=850, MIN_PATCH_MM2=1.45;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const hex=c=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join('');
const tone=(r,g,b)=>.26*r+.62*g+.12*b;
const dist=(a,b)=>2*(a[0]-b[0])**2+3*(a[1]-b[1])**2+(a[2]-b[2])**2;

// Edge-extended sliding sums keep physical-size filters linear in study pixels.
function box(src,w,h,ch,radius) {
  const r=Math.min(Math.max(w,h),Math.round(radius));
  if(radius<.55) return src;
  for(const vertical of [false,true]) {
    const dst=new Float32Array(src.length),len=vertical?h:w,lines=vertical?w:h,step=vertical?w*ch:ch;
    for(let line=0;line<lines;line++) for(let c=0;c<ch;c++) {
      const start=(vertical?line:line*w)*ch+c;
      let sum=(r+1)*src[start];
      for(let j=1;j<=r;j++) sum+=src[start+Math.min(j,len-1)*step];
      for(let j=0;j<len;j++) {
        dst[start+j*step]=sum/(2*r+1);
        sum+=src[start+Math.min(len-1,j+r+1)*step]-src[start+Math.max(0,j-r)*step];
      }
    }
    src=dst;
  }
  return src;
}
const blur=(a,w,h,ch,r)=>box(box(a,w,h,ch,.74*r),w,h,ch,.95*r);

function broadField(src,w,h,px) {
  const r=Math.max(1,Math.round(px*.67)),mean=box(src,w,h,3,r);
  const squares=new Float32Array(w*h);
  for(let p=0,i=0;p<squares.length;p++,i+=3) squares[p]=(src[i]**2+src[i+1]**2+src[i+2]**2)/3;
  const variance=box(squares,w,h,1,r);
  for(let p=0,i=0;p<variance.length;p++,i+=3)
    variance[p]=Math.max(0,variance[p]-(mean[i]**2+mean[i+1]**2+mean[i+2]**2)/3);
  const out=new Float32Array(src.length);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
    const i=3*(y*w+x);let sr=0,sg=0,sb=0,total=0;
    for(let dy=-r;dy<=r;dy+=r) for(let dx=-r;dx<=r;dx+=r) {
      const q=clamp(y+dy,0,h-1)*w+clamp(x+dx,0,w-1),k=3*q;
      const delta=(src[i]-mean[k])**2+(src[i+1]-mean[k+1])**2+(src[i+2]-mean[k+2])**2;
      const weight=(1+variance[q]/150+delta/2040)**-2;
      sr+=weight*mean[k];sg+=weight*mean[k+1];sb+=weight*mean[k+2];total+=weight;
    }
    out[i]=sr/total;out[i+1]=sg/total;out[i+2]=sb/total;
  }
  return out;
}

function fields(src) {
  const f=new Float32Array(src.length);
  for(let i=0;i<f.length;i+=3) {
    const r=src[i],g=src[i+1],b=src[i+2];
    f[i]=tone(r,g,b);f[i+1]=r-g;f[i+2]=(r+g)/2-b;
  }
  return f;
}
function percentile(hist,q) {
  const target=Math.max(1,Math.ceil(q*hist.reduce((n,k)=>n+k,0)));
  let sum=0;for(let i=0;i<hist.length;i++) if((sum+=hist[i])>=target) return i;
  return 0;
}
function mergeFlecks(ids,w,minArea,pair) {
  for(let pass=0;pass<3;pass++) {
    const next=ids.slice();let changed=false;
    components(ids,w,(id,pts)=>{
      if(pts.length>=minArea || (pair && !pair.includes(id))) return;
      const votes=new Uint32Array(9);
      function vote(p) {const v=ids[p];if(v!==id && (!pair || pair.includes(v))) votes[v]++;}
      for(const p of pts) {
        if(p%w) vote(p-1);if(p%w+1<w) vote(p+1);if(p>=w) vote(p-w);if(p+w<ids.length) vote(p+w);
      }
      const max=Math.max(...votes);
      if(max) {const to=votes.indexOf(max);for(const p of pts) next[p]=to;changed=true;}
    });
    if(!changed) break;
    ids=next;
  }
  return ids;
}

// Three parent masses: middle value, distinctive chromatic accent, and shadow.
// The lightest ground is paper; pale highlights inside an accent stay available to carve.
function masses(f,grid,w,h,px) {
  const bins=new Map(),ha=new Uint32Array(511),hb=new Uint32Array(511);
  let samples=0;
  for(let p=0;p<w*h;p++) if(grid[p*4+3] && (p%w%3===0 && (p/w|0)%3===0)) {
    const i=3*p,l=f[i],a=f[i+1],b=f[i+2],key=((l/13|0)*40+Math.floor(a/14)+19)*40+Math.floor(b/14)+19;
    let bin=bins.get(key);if(!bin) {bin=[0,0,0];bins.set(key,bin);}
    bin[0]++;bin[1]+=a;bin[2]+=b;ha[Math.round(a)+255]++;hb[Math.round(b)+255]++;samples++;
  }
  const ma=percentile(ha,.5)-255,mb=percentile(hb,.5)-255;
  let best=0,ax=0,ay=0;
  for(const [n,sa,sb] of bins.values()) if(n>=Math.max(3,samples*.0008)) {
    const a=sa/n,b=sb/n;
    const score=Math.min(n/samples,.12)**.37*(.16+Math.hypot(a,b)/62)*(.17+Math.hypot(a-ma,b-mb)/55);
    if(score>best) {best=score;ax=a-ma;ay=b-mb;}
  }
  const len=Math.max(1,Math.hypot(ax,ay));ax/=len;ay/=len;
  const amp=new Float32Array(w*h),accent=new Uint8Array(w*h);
  for(let p=0;p<amp.length;p++) {
    const a=f[3*p+1]-ma,b=f[3*p+2]-mb;
    amp[p]=a*ax+b*ay-.47*Math.abs(a*ay-b*ax);
    accent[p]=Number(grid[p*4+3] && amp[p]>Math.max(16,len*.34));
  }
  const inside=blur(accent,w,h,1,px*.67),rest=new Uint32Array(256),color=new Uint32Array(256);
  for(let p=0;p<amp.length;p++) if(grid[p*4+3]) {
    accent[p]=Number((amp[p]>Math.max(12,len*.22) && inside[p]>.38) || inside[p]>.68);
    (accent[p]?color:rest)[Math.round(f[3*p])]++;
  }
  const range=rest.some(n=>n)?rest:color,lo=percentile(range,.05),span=Math.max(15,percentile(range,.94)-lo);
  const shadow=Math.min(lo+.33*span,percentile(color,.5)-Math.max(27,.32*span));
  const raw=accent.map((a,p)=>!grid[p*4+3]?0:a?(f[3*p]<shadow?3:2):f[3*p]>lo+.92*span?0:f[3*p]<lo+.41*span?3:1);
  const ids=new Uint8Array(raw.length),high=new Float32Array(raw.length).fill(-1);
  for(let id=0;id<=3;id++) {
    const votes=blur(Uint8Array.from(raw,v=>Number(v===id)),w,h,1,.47*px);
    for(let p=0;p<raw.length;p++) if(votes[p]>high[p]) {high[p]=votes[p];ids[p]=id;}
  }
  const base=mergeFlecks(ids,w,MIN_PATCH_MM2*px*px);
  for(let p=0;p<base.length;p++) if(!grid[p*4+3]) base[p]=0;
  return {base,amp};
}

// Split only inside an existing ink family. Favor one useful split per family
// before splitting a child again; a uniform family cannot buy another block.
function expand(base,f,w,h,px,budget) {
  const ids=base.slice(),depth=[0,0,0,0],blocked=new Set();
  const active=new Set(ids);active.delete(0);
  // Reuse missing parent IDs, so all study IDs stay within the eight-block limit.
  while(active.size<budget) {
    let winner,priority=-1;
    for(const id of active) {
      if(blocked.has(id)) continue;
      const hist=Array.from({length:3},()=>new Uint32Array(511));
      let n=0;
      for(let p=0;p<ids.length;p++) if(ids[p]===id) {
        for(let c=0;c<3;c++) hist[c][Math.round(f[3*p+c])+(c?255:0)]++;
        n++;
      }
      const spans=hist.map((hs,c)=>(percentile(hs,.85)-percentile(hs,.15))*(c?.52:1));
      const range=Math.max(...spans),axis=spans.indexOf(range),hs=hist[axis];
      if(range<12 || n<2*MIN_PATCH_MM2*px*px) {blocked.add(id);continue;}
      // Otsu's cut spends an ink on two populations, not on equal pixel counts.
      const sum=hs.reduce((s,k,j)=>s+k*j,0);
      let mass=0,part=0,best=0,mid=0;
      for(let j=0;j<hs.length;j++) {
        mass+=hs[j];part+=hs[j]*j;
        if(mass<n*.06 || n-mass<n*.06) continue;
        const score=(n*part-mass*sum)**2/(mass*(n-mass));
        if(score>best) {best=score;mid=j;}
      }
      const score=range*Math.sqrt(n);
      if(best && (!winner || depth[id]<depth[winner.id] || (depth[id]===depth[winner.id] && score>priority))) {
        winner={id,axis,mid:mid+.5-(axis?255:0)};priority=score;
      }
    }
    if(!winner) break;
    const {id,axis,mid}=winner;
    let to=1;while(active.has(to)) to++;
    const signed=Float32Array.from(ids,(v,p)=>v===id?f[3*p+axis]-mid:0);
    const side=blur(signed,w,h,1,.85*px);
    const proposal=ids.map((v,p)=>v===id && side[p]>0?to:v);
    const clean=mergeFlecks(proposal,w,MIN_PATCH_MM2*px*px,[id,to]);
    if(!clean.includes(to) || !clean.includes(id)) {blocked.add(id);continue;}
    ids.set(clean);active.add(to);depth[to]=++depth[id];
  }
  return ids;
}

function swatches(ids,base,amp,observed) {
  const palette=[PAPER],active=new Set(ids);active.delete(0);
  for(const id of active) {
    const lum=new Uint32Array(256),strengths=new Uint32Array(511);
    const parent=base[ids.indexOf(id)],accent=parent===2;
    if(accent) for(let p=0;p<ids.length;p++) if(ids[p]===id) strengths[clamp(Math.round(amp[p])+255,0,510)]++;
    const threshold=accent?percentile(strengths,.56)-255:-Infinity;
    const accepts=p=>ids[p]===id && Math.round(amp[p])>=threshold;
    const light=i=>Math.round(tone(observed[i],observed[i+1],observed[i+2]));
    for(let p=0;p<ids.length;p++) if(accepts(p)) lum[light(3*p)]++;
    const factor=accent?.52:parent===3?.45:.54;
    const lo=percentile(lum,factor-.12),hi=percentile(lum,factor+.12);
    const hist=Array.from({length:3},()=>new Uint32Array(256));
    for(let p=0;p<ids.length;p++) if(accepts(p)) {
      const i=3*p,v=light(i);if(v>=lo && v<=hi) for(let c=0;c<3;c++) hist[c][observed[i+c]]++;
    }
    const target=hist.map(hs=>percentile(hs,.5));
    let best=Infinity,index=0;
    for(let p=0;p<ids.length;p++) if(accepts(p)) {
      const i=3*p,v=light(i);if(v<lo || v>hi) continue;
      const error=(observed[i]-target[0])**2+(observed[i+1]-target[1])**2+(observed[i+2]-target[2])**2;
      if(error<best) {best=error;index=i;}
    }
    palette[id]=hex(Array.from(observed.subarray(index,index+3)));
  }
  return palette;
}

function reduceInks(labels,palette,families,budget) {
  const inks=[...families],colors=palette.map(rgb),counts=new Uint32Array(4);
  for(const id of labels) counts[id]++;
  let choices,map;
  if(budget===1) {
    const darkest=inks.reduce((a,b)=>tone(...colors[a])<=tone(...colors[b])?a:b);
    choices=[0,darkest];
    // Let the middle value become paper, while keeping a readable accent in silhouette.
    const cutoff=(tone(...colors[darkest])+tone(...colors[0]))/2;
    map=palette.map((_,id)=>Number(id===darkest || (id===2 && tone(...colors[id])<=cutoff)));
  } else {
    let best=Infinity;
    for(const omit of inks) {
      const keep=[0,...inks.filter(id=>id!==omit)];
      const to=keep.reduce((a,b)=>dist(colors[omit],colors[a])<=dist(colors[omit],colors[b])?a:b);
      const cost=Math.sqrt(counts[omit])*dist(colors[omit],colors[to]);
      if(cost<best) {best=cost;choices=keep;map=palette.map((_,id)=>keep.indexOf(id===omit?to:id));}
    }
  }
  for(let p=0;p<labels.length;p++) labels[p]=map[labels[p]];
  return choices.map(id=>palette[id]);
}

function orientation(src,w,h,px) {
  const f=fields(blur(src,w,h,3,.24*px)),tensor=new Float32Array(f.length);
  const lum=new Float32Array(w*h);
  for(let y=0,p=0;y<h;y++) for(let x=0;x<w;x++,p++) {
    const l=3*(x?p-1:p),r=3*(x+1<w?p+1:p),t=3*(y?p-w:p),b=3*(y+1<h?p+w:p);
    lum[p]=f[3*p];
    for(let c=0;c<3;c++) {
      const scale=c===0?.5:c===1?.245:.25,gx=scale*(f[r+c]-f[l+c]),gy=scale*(f[b+c]-f[t+c]);
      tensor[3*p]+=gx*gx-gy*gy;tensor[3*p+1]+=2*gx*gy;tensor[3*p+2]+=gx*gx+gy*gy;
    }
  }
  const near=blur(tensor,w,h,3,.73*px),far=blur(tensor,w,h,3,1.38*px),back=blur(lum,w,h,1,1.27*px);
  const tx=new Float32Array(w*h),ty=new Float32Array(w*h),ridge=new Float32Array(w*h),quality=new Float32Array(w*h);
  for(let y=0,p=0;y<h;y++) for(let x=0;x<w;x++,p++) {
    const i=3*p,a=near[i],b=near[i+1],d=Math.hypot(a,b),e=near[i+2],large=Math.hypot(far[i],far[i+1]);
    const angle=Math.atan2(b,a)*.5+Math.PI/2;tx[p]=Math.cos(angle);ty[p]=Math.sin(angle);
    const agree=clamp(.5+.5*(a*far[i]+b*far[i+1])/(d*large+1e-8),0,1);
    quality[p]=(d/(e+1e-5))**1.25*(.28+.72*large/(far[i+2]+1e-5))*agree*clamp((Math.sqrt(Math.max(0,e))*px-4)/13,0,2.4);
    let relief=0;
    for(const radius of [.56,1.05]) {
      const dx=Math.round(-ty[p]*px*radius),dy=Math.round(tx[p]*px*radius);
      const plus=lum[clamp(y+dy,0,h-1)*w+clamp(x+dx,0,w-1)],minus=lum[clamp(y-dy,0,h-1)*w+clamp(x-dx,0,w-1)];
      relief=Math.max(relief,lum[p]-Math.max(plus,minus));
    }
    ridge[p]=Math.min(lum[p]-back[p],.95*relief);
  }
  return {tx,ty,ridge,quality};
}

function cutPaths(src,base,w,h,px,guide) {
  const rim=Math.max(1,Math.ceil(px*1.35)),margin=rim+1;
  if(2*margin>=Math.min(w,h)) return [];
  const {tx,ty,ridge,quality}=orientation(src,w,h,px);
  const interior=new Uint8Array(w*h),score=new Float32Array(w*h);
  for(let id=1;id<=3;id++) {
    const coverage=box(Uint8Array.from(base,v=>Number(v===id)),w,h,1,rim);
    for(let y=margin;y<h-margin;y++) for(let x=margin;x<w-margin;x++) {
      const p=y*w+x;
      if(coverage[p]<1 || guide?.[p]<-.1) continue;
      interior[p]=id;
      if(guide?.[p]>0) quality[p]*=1+guide[p];
      score[p]=quality[p]*clamp((ridge[p]-1.6)/12,0,2.2)*(id===2?1.35:1);
    }
  }
  const tile=Math.max(2,Math.round(.82*px)),seeds=[];
  for(let y=0;y<h;y+=tile) for(let x=0;x<w;x+=tile) {
    let best=y*w+x;
    for(let j=y;j<Math.min(h,y+tile);j++) for(let i=x;i<Math.min(w,x+tile);i++) if(score[j*w+i]>score[best]) best=j*w+i;
    if(score[best]>.28) seeds.push(best);
  }
  seeds.sort((a,b)=>score[b]-score[a]);
  const busy=new Uint8Array(w*h),paths=[];let allowance=w*h/(px*px)*.045;
  for(const p of seeds) {
    if(busy[p]) continue;
    const x=p%w,y=p/w|0,id=interior[p];
    function follow(sign) {
      let X=x,Y=y,dx=tx[p]*sign,dy=ty[p]*sign;const trail=[];
      for(let step=0;step<22;step++) {
        const k=Math.round(Y)*w+Math.round(X),dot=tx[k]*dx+ty[k]*dy;
        if(Math.abs(dot)<.74) break;
        dx=.51*dx+.49*tx[k]*Math.sign(dot);dy=.51*dy+.49*ty[k]*Math.sign(dot);
        const mag=Math.hypot(dx,dy);dx/=mag;dy/=mag;
        let best=-Infinity,bx,by;
        for(const offset of [0,-.16,.16,-.32,.32]) {
          const xx=X+px*(dx*.39-offset*dy),yy=Y+px*(dy*.39+offset*dx),i=Math.round(xx),j=Math.round(yy),q=j*w+i;
          if(i<margin || j<margin || i>=w-margin || j>=h-margin || interior[q]!==id || busy[q] || quality[q]<.16 || ridge[q]<.4) continue;
          const merit=Math.min(30,ridge[q])-Math.abs(offset)*9+2*quality[q];
          if(merit>best) {best=merit;bx=xx;by=yy;}
        }
        if(best===-Infinity) break;
        X=bx;Y=by;trail.push([X,Y]);
      }
      return trail;
    }
    const raw=follow(-1).reverse().concat([[x,y]],follow(1));
    if(raw.length<6) continue;
    const pts=raw.map((v,i)=>!i || i===raw.length-1?v:v.map((n,c)=>.23*raw[i-1][c]+.54*n+.23*raw[i+1][c]));
    let peak=0,sum=0,len=0;
    for(let k=0;k<pts.length;k++) {
      const [i,j]=pts[k],q=Math.round(j)*w+Math.round(i),s=quality[q]*clamp((ridge[q]-1.6)/12,0,2.2);
      peak=Math.max(peak,s);sum+=s;
      if(k) len+=Math.hypot(i-pts[k-1][0],j-pts[k-1][1])/px;
    }
    if(len<2.15 || Math.hypot(pts[0][0]-pts.at(-1)[0],pts[0][1]-pts.at(-1)[1])<.66*len*px || peak<1.55 || sum<.82*pts.length) continue;
    const width=Math.min(1.28,.72+.18*Math.log1p(score[p])+.017*len);
    paths.push({pts,width,len});
    const r=Math.ceil(px*(1.45+.5*width));
    for(const [i,j] of pts) for(let yy=Math.max(0,Math.ceil(j-r));yy<=Math.min(h-1,j+r);yy++) {
      const reach=Math.sqrt(Math.max(0,r*r-(yy-j)**2));
      busy.fill(1,yy*w+Math.max(0,Math.ceil(i-reach)),yy*w+Math.min(w,Math.floor(i+reach)+1));
    }
    allowance-=len*width;if(allowance<0) break;
  }
  return paths;
}

function engrave(labels,w,h,paths,sx,sy,px) {
  for(const {pts,width,len} of paths) {
    let travelled=0;
    for(let k=1;k<pts.length;k++) {
      const x=pts[k-1][0]+.5,y=pts[k-1][1]+.5,dx=pts[k][0]+.5-x,dy=pts[k][1]+.5-y,squared=dx*dx+dy*dy;
      if(!squared) continue;
      const length=Math.sqrt(squared)/px,r=width*px/2;
      const radius=d=>(.64+(width-.64)*Math.max(0,Math.sin(Math.PI*Math.min(1,d/len)))**.8)*px/2;
      const r0=radius(travelled),r1=radius(travelled+length);
      for(let j=Math.max(0,Math.floor((Math.min(y,y+dy)-r)*sy));j<Math.min(h,(Math.max(y,y+dy)+r)*sy);j++)
        for(let i=Math.max(0,Math.floor((Math.min(x,x+dx)-r)*sx));i<Math.min(w,(Math.max(x,x+dx)+r)*sx);i++) {
          const ax=(i+.5)/sx-x,ay=(j+.5)/sy-y,t=clamp((ax*dx+ay*dy)/squared,0,1);
          if((ax-t*dx)**2+(ay-t*dy)**2<=(r0+t*(r1-r0))**2) labels[j*w+i]=0;
        }
      travelled+=length;
    }
  }
}

// Interpolate membership, not label numbers. Decide the parent before the
// child so extra inks cannot move the outside silhouette or fill a paper cut.
function project(data,w,h,base,ids,nx,ny) {
  const out=new Uint8Array(w*h),corners=new Int32Array(4),weights=new Float64Array(4),votes=new Float64Array(9);
  function winner(grid,parent) {
    votes.fill(0);let best=0;
    for(let k=0;k<4;k++) if(parent===undefined || base[corners[k]]===parent) {
      const id=grid[corners[k]];votes[id]+=weights[k];
      if(votes[id]>votes[best] || (votes[id]===votes[best] && id<best)) best=id;
    }
    return best;
  }
  for(let y=0;y<h;y++) {
    const yy=clamp((y+.5)*ny/h-.5,0,ny-1),j=Math.floor(yy),fy=yy-j,next=j+1<ny?nx:0;
    for(let x=0,p=y*w;x<w;x++,p++) if(data[4*p+3]) {
      const xx=clamp((x+.5)*nx/w-.5,0,nx-1),i=Math.floor(xx),q=j*nx+i,fx=xx-i,right=i+1<nx?1:0;
      corners[0]=q;corners[1]=q+right;corners[2]=q+next;corners[3]=q+next+right;
      if(ids[q]===ids[q+right] && ids[q]===ids[q+next] && ids[q]===ids[q+next+right]) {out[p]=ids[q];continue;}
      weights[0]=(1-fx)*(1-fy);weights[1]=fx*(1-fy);weights[2]=(1-fx)*fy;weights[3]=fx*fy;
      const family=winner(base);
      out[p]=family && (ids===base?family:winner(ids,family));
    }
  }
  return out;
}

export function directionalCut(data,w,h,mm,hints=[],budget=3) {
  if(!Number.isInteger(budget) || budget<1 || budget>8) throw new Error('Choose an ink budget from 1 to 8.');
  if(![w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=MAX_EDGE) || data?.length!==4*w*h ||
      ![mm?.width,mm?.height].every(n=>Number.isFinite(n)&&n>0)) throw new Error('Invalid photograph or print size for Directional Cut.');
  const scale=Math.min(1,STUDY_EDGE/Math.max(w,h)),nx=Math.max(1,Math.round(w*scale)),ny=Math.max(1,Math.round(h*scale));
  const grid=sample(data,w,h,nx,ny),n=nx*ny,px=Math.sqrt(n/(mm.width*mm.height));
  const src=new Float32Array(3*n),observed=new Uint8Array(3*n),paper=rgb(PAPER);
  let first=-1,solid=true;
  for(let p=0;p<n;p++) {
    const i=p*4,x=p%nx,y=p/nx|0,j=4*(Math.floor((y+.5)*h/ny)*w+Math.floor((x+.5)*w/nx));
    for(let c=0;c<3;c++) {
      src[3*p+c]=grid[i+3]?grid[i+c]:paper[c];
      observed[3*p+c]=data[j+3]===255?data[j+c]:src[3*p+c];
      if(grid[i+3] && first>=0 && grid[i+c]!==grid[first+c]) solid=false;
    }
    if(grid[i+3] && first<0) first=i;
  }
  if(first<0) throw new Error('This image is fully transparent.');
  if(solid) {
    const color=Array.from(grid.subarray(first,first+3)),id=dist(color,paper)<15**2*6?0:1;
    return studyResult(data,w,h,Uint8Array.from({length:w*h},(_,p)=>data[4*p+3]?id:0),{palette:[PAPER,hex(color)]});
  }
  const fine=broadField(blur(src,nx,ny,3,.16*px),nx,ny,.65*px),broad=broadField(fine,nx,ny,1.95*px);
  for(let i=0;i<broad.length;i++) broad[i]=.55*fine[i]+.45*broad[i];
  const f=fields(broad),{base,amp}=masses(f,grid,nx,ny,px);
  const guide=hints.length?guidance(hints,nx,ny):null,paths=cutPaths(src,base,nx,ny,px,guide);
  const families=new Set(base);families.delete(0);
  const ids=budget>families.size?expand(base,f,nx,ny,px,budget):base;
  let palette=swatches(ids,base,amp,observed);
  const labels=project(data,w,h,base,ids,nx,ny);
  if(budget<families.size) palette=reduceInks(labels,palette,families,budget);
  if(!families.size) palette.push(hex(Array.from(grid.subarray(first,first+3))));
  engrave(labels,w,h,paths,w/nx,h/ny,px);
  return studyResult(data,w,h,labels,{palette});
}
