import { MAX_EDGE } from './separation.js';
import { sample, pixelReference } from './regions.js';
import { photoInks, blossomPhotoInks } from './study-inks.js';

// The study is composed on a common long edge, independent of camera resolution.
// Index zero is always bare paper, outside the ink budget.
const EDGE=740;
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const luma=(a,p)=>.26*a[3*p]+.62*a[3*p+1]+.12*a[3*p+2];

function blur(input,w,h,channels,sigma) {
  const r=Math.max(1,Math.ceil(3*sigma)), kernel=Float32Array.from({length:2*r+1},(_,i)=>Math.exp(-.5*((i-r)/sigma)**2));
  const sum=kernel.reduce((a,b)=>a+b,0);
  for(let i=0;i<kernel.length;i++) kernel[i]/=sum;
  let src=input,dst=new Float32Array(input.length);
  for(const vertical of [false,true]) {
    const stride=vertical?w*channels:channels, extent=vertical?h:w;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      const i=(y*w+x)*channels, pos=vertical?y:x;
      for(let j=-r;j<=r;j++) {
        const k=i+(clamp(pos+j,0,extent-1)-pos)*stride, weight=kernel[j+r];
        for(let c=0;c<channels;c++) dst[i+c]+=src[k+c]*weight;
      }
    }
    src=dst;
    if(!vertical) dst=new Float32Array(input.length);
  }
  return src;
}

// The minor eigenvector of the color structure tensor follows a blade, petal or limb.
function flow(rgb,w,h,scale) {
  const smooth=blur(rgb,w,h,3,Math.max(1,scale*.35)),tensor=new Float32Array(rgb.length);
  for(let p=0;p<w*h;p++) {
    const x=p%w,y=p/w|0, l=3*(x?p-1:p),r=3*(x+1<w?p+1:p),t=3*(y?p-w:p),b=3*(y+1<h?p+w:p);
    for(let c=0;c<3;c++) {
      const gx=(smooth[r+c]-smooth[l+c])*.5,gy=(smooth[b+c]-smooth[t+c])*.5;
      tensor[3*p]+=gx*gx/3; tensor[3*p+1]+=gy*gy/3; tensor[3*p+2]+=gx*gy/3;
    }
  }
  const f=blur(tensor,w,h,3,scale);
  for(let i=0;i<f.length;i+=3) {
    const a=f[i],b=f[i+1],xy=2*f[i+2],angle=.5*Math.atan2(xy,a-b)+Math.PI/2;
    f[i]=Math.cos(angle); f[i+1]=Math.sin(angle); f[i+2]=Math.hypot(a-b,xy)/(a+b+.02);
  }
  return f;
}

// Overlapping, oriented Kuwahara sectors: low-variance samples carry the color,
// so a long sweep along a limb doesn't average in the sky across its edge.
function abstract(src,w,h,radius) {
  const f=flow(src,w,h,radius*.55),out=new Float32Array(src.length);
  const sectors=Array.from({length:8},(_,j)=>[-.55,0,.55].flatMap(t=>[.47,.92].map(k=>{
    const angle=(j+t)*Math.PI/4; return [radius*k*Math.cos(angle),radius*k*Math.sin(angle)];
  })));
  for(let p=0;p<w*h;p++) {
    const x=p%w,y=p/w|0,i=p*3, tx=f[i],ty=f[i+1],stretch=1+1.15*f[i+2];
    let weights=0;
    for(const points of sectors) {
      let r=src[i],g=src[i+1],b=src[i+2],squares=r*r+g*g+b*b;
      for(const [u,v] of points) {
        const xx=clamp(x+tx*u*stretch-ty*v/stretch,0,w-1), yy=clamp(y+ty*u*stretch+tx*v/stretch,0,h-1);
        const ix=Math.floor(xx),iy=Math.floor(yy),fx=xx-ix,fy=yy-iy,j=(iy*w+ix)*3;
        const jx=ix+1<w?3:0,jy=iy+1<h?3*w:0;
        for(let c=0;c<3;c++) {
          const k=j+c,top=src[k]+fx*(src[k+jx]-src[k]),bot=src[k+jy]+fx*(src[k+jy+jx]-src[k+jy]);
          const z=top+fy*(bot-top); squares+=z*z;
          if(!c) r+=z; else if(c===1) g+=z; else b+=z;
        }
      }
      r/=7; g/=7; b/=7;
      const variance=Math.max(0,(squares/7-r*r-g*g-b*b)/3), weight=1/(1+variance/48)**4;
      out[i]+=weight*r; out[i+1]+=weight*g; out[i+2]+=weight*b; weights+=weight;
    }
    for(let c=0;c<3;c++) out[i+c]/=weights;
  }
  return out;
}

function components(ids,w,visit) {
  const seen=new Uint8Array(ids.length),q=new Int32Array(ids.length);
  for(let start=0;start<ids.length;start++) {
    if(seen[start]) continue;
    const id=ids[start]; let n=1,x0=w,x1=0,y0=Infinity,y1=0;
    q[0]=start; seen[start]=1;
    function add(i) { if(!seen[i] && ids[i]===id) { seen[i]=1; q[n++]=i; } }
    for(let k=0;k<n;k++) {
      const p=q[k],x=p%w,y=p/w|0;
      x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
      if(x) add(p-1);if(x+1<w) add(p+1);if(p>=w) add(p-w);if(p+w<ids.length) add(p+w);
    }
    visit(id,q.subarray(0,n),Math.max(x1-x0+1,y1-y0+1));
  }
}
function quantile(hist,n,f) {
  let count=0;for(let i=0;i<hist.length;i++) { count+=hist[i]; if(count>=(n-1)*f+1) return i; }
  return hist.length-1;
}
function treatment(broad,opaque) {
  let total=0,backdrop=0,foliage=0,petals=0,other=0;
  const hist=new Uint32Array(256);
  for(let p=0;p<opaque.length;p++) if(opaque[p]) {
    const i=p*3,r=broad[i],g=broad[i+1],b=broad[i+2];
    const v=luma(broad,p);
    hist[Math.round(v)]++; total++;
    const chroma=Math.max(r,g,b)-Math.min(r,g,b);
    if(chroma<26 && v>120) backdrop++;
    if(g-(r+b)/2>8 && g-b>7) foliage++;
    else if(b-g>20 && b-r>6 && r>=g-9) petals++;
    else if(chroma>32) other++;
  }
  if(!total) throw new Error('This image is fully transparent.');
  // Only borrow the floral composition when its three masses actually occur
  // together. A gray subject, blue sky or general multicolor scene is not a wall.
  const floral=backdrop/total>.12 && foliage/total>.08 &&
    petals/total>.009 && other<.28*(foliage+petals);
  return {floral,lo:quantile(hist,total,.03),hi:quantile(hist,total,.97)};
}
function blossomRoles(fine,broad,opaque,w,h) {
  const ids=new Uint8Array(w*h);
  const bloom=new Uint8Array(w*h),vivid=opaque.map((a,p)=>Number(a && broad[p*3+2]-broad[p*3+1]>25));
  for(let p=0;p<ids.length;p++) if(opaque[p]) {
    const i=3*p,r=broad[i],g=broad[i+1],b=broad[i+2],v=luma(broad,p);
    ids[p]=g-(r+b)/2>8 || v<95 ? (v<87?2:1) : 0;
    if(fine[i+2]-fine[i+1]<=19 || fine[i+2]-fine[i]<=12) continue;
    const x=p%w,y=p/w|0;
    for(let row=Math.max(0,y-4);!bloom[p] && row<=Math.min(h-1,y+4);row++) {
      for(let col=Math.max(0,x-4);col<=Math.min(w-1,x+4);col++) if(vivid[row*w+col]) { bloom[p]=1;break; }
    }
  }
  components(bloom,w,(id,points)=>{
    if(!id) return;
    const values=Float32Array.from(points,p=>luma(fine,p)).sort();
    const percentile=f=>{
      const t=f*(values.length-1),i=Math.floor(t);
      return values[i]+(t-i)*(values[Math.ceil(t)]-values[i]);
    };
    const lo=percentile(.33),hi=percentile(.67);
    for(const p of points) { const v=luma(fine,p); ids[p]=v<lo?5:v>hi?3:4; }
  });
  return ids;
}

// Brush points live in normalized coordinates of the prepared crop.
function guidance(hints,w,h) {
  const mask=new Float32Array(w*h), radius=Math.max(2,Math.max(w,h)*.026);
  for(const stroke of hints) {
    let last;
    for(const point of stroke.points) {
      const x=point[0]*(w-1),y=point[1]*(h-1), [ax,ay]=last??[x,y],vx=x-ax,vy=y-ay;
      const n=Math.max(1,Math.ceil(Math.hypot(vx,vy)/(radius*.45)));
      for(let j=1;j<=n;j++) {
        const cx=ax+vx*j/n,cy=ay+vy*j/n;
        for(let yy=Math.max(0,Math.floor(cy-radius));yy<=Math.min(h-1,Math.ceil(cy+radius));yy++)
          for(let xx=Math.max(0,Math.floor(cx-radius));xx<=Math.min(w-1,Math.ceil(cx+radius));xx++) {
            const power=clamp(2*(1-Math.hypot(xx-cx,yy-cy)/radius),0,1);
            if(power) { const p=yy*w+xx,sign=stroke.tool==='keep'?1:-1;
              mask[p]=sign*Math.max(power,sign*mask[p]); }
          }
      }
      last=[x,y];
    }
  }
  return mask;
}
function scores(ids,w,h,style,final,scale) {
  return style.palette.map((_,id)=>{
    const bloom=style.roles?.[id]>=3;
    return blur(Float32Array.from(ids,v=>Number(v===id)),w,h,1,scale*(final?(bloom?.95:1.35):(bloom?.85:1.85)));
  });
}
function clean(ids,w,h,style,keep,scale) {
  const layers=scores(ids,w,h,style,false,scale);
  const flat=ids.map((v,p)=>{
    if(keep && keep[p]>.5) return v;
    let best=0;for(let j=1;j<layers.length;j++) if(layers[j][p]>layers[best][p]) best=j;
    return best;
  });
  const next=flat.slice();
  components(flat,w,(id,points,span)=>{
    const bloom=style.roles?.[id]>=3;
    if(span>23*scale || points.length>=(bloom?12:48)*scale**2) return;
    const border=new Uint32Array(layers.length);
    for(const p of points) {
      if(keep && keep[p]>.5) return;
      if(p%w) border[flat[p-1]]++; if(p%w+1<w) border[flat[p+1]]++;
      if(p>=w) border[flat[p-w]]++; if(p+w<flat.length) border[flat[p+w]]++;
    }
    border[id]=0;
    const max=Math.max(...border);if(max) for(const p of points) next[p]=border.indexOf(max);
  });
  return next;
}

function accents(src,ids,w,h,style,mask,scale) {
  const lum=Float32Array.from(ids,(_,p)=>luma(src,p)),ridge=blur(lum,w,h,1,1.2),base=blur(lum,w,h,1,6),f=flow(src,w,h,3.3);
  const score=new Float32Array(ids.length),used=new Uint8Array(ids.length);
  for(let p=0;p<ids.length;p++) {
    ridge[p]-=base[p]; const id=ids[p],x=p%w;
    if(!id || style.lighter[id]===id ||
        mask?.[p]<-.1 || x<2 || x>=w-2 || p<2*w || p>=(h-2)*w) continue;
    if([1,-1,w,-w].every(k=>ids[p+k]===id && ids[p+2*k]===id))
      score[p]=Math.max(0,ridge[p])*f[3*p+2];
  }
  const seeds=[];
  for(let p=0;p<score.length;p++) if(score[p]>5) {
    let peak=true;const x=p%w,y=p/w|0;
    for(let yy=Math.max(0,y-3);peak && yy<=Math.min(h-1,y+3);yy++)
      for(let xx=Math.max(0,x-3);xx<=Math.min(w-1,x+3);xx++) if(score[yy*w+xx]>score[p]) { peak=false;break; }
    if(peak) seeds.push(p);
  }
  const strokes=[];
  for(const p of seeds.sort((a,b)=>score[b]-score[a] || a-b)) {
    if(used[p]) continue;
    const id=ids[p],x=p%w,y=p/w|0;
    const sides=[-1,1].map(sign=>{
      let xx=x,yy=y,vx=f[3*p]*sign,vy=f[3*p+1]*sign; const side=[];
      for(let step=0;step<24;step++) {
        let q=Math.round(yy)*w+Math.round(xx),dx=f[3*q],dy=f[3*q+1];
        if(dx*vx+dy*vy<0) { dx=-dx;dy=-dy; }
        vx=.72*vx+.28*dx;vy=.72*vy+.28*dy;
        const mag=Math.hypot(vx,vy);vx/=mag;vy/=mag;xx+=vx*1.25;yy+=vy*1.25;
        const col=Math.round(xx),row=Math.round(yy);q=row*w+col;
        if(col<1 || row<1 || col>=w-1 || row>=h-1 || ids[q]!==id ||
            used[q] || mask?.[q]<-.1 || ridge[q]<1.5 || [1,-1,w,-w].some(k=>ids[q+k]!==id)) break;
        side.push([xx+.5,yy+.5]);
      }
      return side;
    });
    const pts=sides[0].reverse().concat([[x+.5,y+.5]],sides[1]);
    if(pts.length<(style.roles?.[id]>=4?10:15)) continue;
    for(const [xx,yy] of pts) {
      const col=Math.floor(xx),row=Math.floor(yy);
      for(let j=Math.max(0,row-10);j<=Math.min(h-1,row+10);j++) used.fill(1,j*w+Math.max(0,col-10),j*w+Math.min(w,col+11));
    }
    strokes.push({id,to:style.lighter[id],pts,scale});
    if(strokes.length>=24) break;
  }
  return strokes;
}
function paintMarks(labels,w,h,strokes,sx,sy) {
  for(const {id,to,pts,scale} of strokes) for(let k=0;k<pts.length-1;k++) {
    const [x,y]=pts[k],[bx,by]=pts[k+1],vx=bx-x,vy=by-y,len=vx*vx+vy*vy;
    const radius=t=>scale*(.2+.8*Math.sin(Math.PI*t/(pts.length-1))**.75);
    const r=Math.max(radius(k),radius(k+1));
    for(let row=Math.max(0,Math.floor((Math.min(y,by)-r)*sy));row<Math.min(h,Math.ceil((Math.max(y,by)+r)*sy));row++)
      for(let col=Math.max(0,Math.floor((Math.min(x,bx)-r)*sx));col<Math.min(w,Math.ceil((Math.max(x,bx)+r)*sx));col++) {
        const p=row*w+col;if(labels[p]!==id) continue;
        const dx=(col+.5)/sx-x,dy=(row+.5)/sy-y,t=clamp((dx*vx+dy*vy)/len,0,1);
        if((dx-vx*t)**2+(dy-vy*t)**2<=radius(k+t)**2) labels[p]=to;
      }
  }
}

function result(data,width,height,labels,style) {
  const used=new Uint8Array(style.palette.length),map=new Uint8Array(used.length),palette=[style.palette[0]],values=[0];
  for(const id of labels) used[id]=1;
  for(let id=1;id<used.length;id++) if(used[id]) {
    const existing=palette.indexOf(style.palette[id]);
    if(existing<0) {map[id]=palette.length;palette.push(style.palette[id]);values.push(style.values[id]);}
    else map[id]=existing;
  }
  if(palette.length!==style.palette.length) for(let p=0;p<labels.length;p++) labels[p]=map[labels[p]];
  if(palette.length===1) {palette.push(style.palette[1]??'#303030');values.push(style.values[1]??2);}
  return {width,height,labels,reference:pixelReference(data,palette,true),
    colors:palette.slice(1),paperColor:palette[0],values};
}

export function interpret(data,w,h,mm,hints=[],budget=5) {
  if(!Number.isInteger(budget) || budget<1 || budget>8) throw new Error('Choose an ink budget from 1 to 8.');
  if(![w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=MAX_EDGE) || data?.length!==4*w*h ||
      ![mm?.width,mm?.height].every(n=>Number.isFinite(n)&&n>0)) throw new Error('Invalid photograph or print size for interpretation.');
  const factor=Math.min(1,EDGE/Math.max(w,h)),nx=Math.max(1,Math.round(w*factor)),ny=Math.max(1,Math.round(h*factor));
  const grid=sample(data,w,h,nx,ny),src=new Float32Array(3*nx*ny),opaque=new Uint8Array(nx*ny);
  // A flat cutout has no additional colors: do not manufacture tones by
  // filtering the silhouette against an arbitrary transparent RGB value.
  let first=-1,solid=true;
  for(let i=0;i<grid.length;i+=4) if(grid[i+3]) {
    if(first<0) first=i;
    else if(grid[first]!==grid[i] || grid[first+1]!==grid[i+1] || grid[first+2]!==grid[i+2]) {solid=false;break;}
  }
  if(first<0) throw new Error('This image is fully transparent.');
  for(let p=0;p<opaque.length;p++) {
    opaque[p]=grid[4*p+3];
    const i=opaque[p]?4*p:solid?first:-1;
    if(i<0) {src.fill(246,3*p,3*p+3);continue;}
    src[3*p]=grid[i];src[3*p+1]=grid[i+1];src[3*p+2]=grid[i+2];
  }
  const scale=clamp(Math.max(nx,ny)/180,.12,1);
  const fine=solid?src:abstract(blur(src,nx,ny,3,.65*scale),nx,ny,3.1*scale);
  const broad=solid?fine:abstract(fine,nx,ny,12*scale);
  const composition=treatment(broad,opaque);
  const inks=composition.floral?null:photoInks(grid,broad,budget,composition);
  const mask=!solid && hints.length?guidance(hints,nx,ny):null;
  if(mask) {
    const quiet=blur(broad,nx,ny,3,12);
    for(let i=0;i<broad.length;i++) {
      const v=mask[i/3|0];broad[i]+=Math.abs(v)*((v>0?fine[i]:quiet[i])-broad[i]);
      if(v<0) fine[i]+=-v*(quiet[i]-fine[i]);
    }
  }
  let style,ids;
  if(inks) {
    style=inks.style;
    ids=opaque.map((a,p)=>a?inks.role(broad[p*3],broad[p*3+1],broad[p*3+2]):0);
  } else {
    ids=blossomRoles(fine,broad,opaque,nx,ny);
    const light=ids.map((role,p)=>Math.round(luma(role>=3?fine:broad,p)));
    ({style,ids}=blossomPhotoInks(ids,light,grid,fine,broad,budget,composition));
  }
  const labels=new Uint8Array(w*h),sx=w/nx,sy=h/ny;
  if(solid) {
    const id=ids[first/4];
    if(id) for(let p=0;p<labels.length;p++) if(data[4*p+3]) labels[p]=id;
    return result(data,w,h,labels,style);
  }
  const flat=clean(ids,nx,ny,style,mask,scale),layers=scores(flat,nx,ny,style,true,scale);
  for(let y=0;y<h;y++) {
    const yy=clamp((y+.5)/sy-.5,0,ny-1),top=Math.floor(yy),fy=yy-top;
    for(let x=0,p=y*w;x<w;x++,p++) {
      if(!data[4*p+3]) continue;
      const xx=clamp((x+.5)/sx-.5,0,nx-1),left=Math.floor(xx),fx=xx-left,i=top*nx+left;
      const ix=left+1<nx?1:0,iy=top+1<ny?nx:0;
      let best=-1;
      for(let id=0;id<layers.length;id++) {
        const a=layers[id],v=(1-fy)*(a[i]+fx*(a[i+ix]-a[i]))+fy*(a[i+iy]+fx*(a[i+iy+ix]-a[i+iy]));
        if(v>best) { best=v;labels[p]=id; }
      }
    }
  }
  // Main accent widths have a physical floor; accents never cross a neighboring ink.
  const markScale=Math.max(1,.3/Math.max(mm.width/nx,mm.height/ny));
  const strokes=accents(src,flat,nx,ny,style,mask,markScale);
  paintMarks(labels,w,h,strokes,sx,sy);
  return result(data,w,h,labels,style);
}
