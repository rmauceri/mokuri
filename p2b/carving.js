// Warning bits are review overlays only; they never print.
export const SMALL=1, THIN_INK=2, THIN_GAP=4;
export const limits={area:1,width:.6};

// Two-pass chamfer approximation in millimeters (including diagonal runs).
function distances(field,w,h,dx,dy) {
  const diag=Math.hypot(dx,dy);
  for (let y=0;y<h;y++) for (let x=0,i=y*w;x<w;x++,i++) {
    let d=field[i];
    if (x) d=Math.min(d,field[i-1]+dx);
    if (y) {
      d=Math.min(d,field[i-w]+dy);
      if (x) d=Math.min(d,field[i-w-1]+diag);
      if (x+1<w) d=Math.min(d,field[i-w+1]+diag);
    }
    field[i]=d;
  }
  for (let y=h-1;y>=0;y--) for (let x=w-1,i=y*w+x;x>=0;x--,i--) {
    let d=field[i];
    if (x+1<w) d=Math.min(d,field[i+1]+dx);
    if (y+1<h) {
      d=Math.min(d,field[i+w]+dy);
      if (x) d=Math.min(d,field[i+w-1]+diag);
      if (x+1<w) d=Math.min(d,field[i+w+1]+diag);
    }
    field[i]=d;
  }
}

function reviewWidths(mask,w,h,dx,dy,minWidth,flags) {
  const field=new Float32Array(mask.length), radius=minWidth/2;
  const halfPixel=Math.min(dx,dy)/2;
  const coverage=[];
  for (const side of [1,0]) {
    for (let i=0;i<mask.length;i++) {
      if (mask[i]!==side) { field[i]=0; continue; }
      // Outside the image is uninked; an exterior channel continues past the frame.
      field[i]=side ? Math.min((i%w+1)*dx,(w-i%w)*dx,((i/w|0)+1)*dy,(h-(i/w|0))*dy) : Infinity;
    }
    distances(field,w,h,dx,dy);
    for (let i=0;i<field.length;i++) field[i]=mask[i]===side && field[i]+1e-6>=radius+halfPixel ? 0 : Infinity;
    distances(field,w,h,dx,dy);
    let count=0;
    for (let i=0;i<field.length;i++) if (mask[i]===side && field[i]>radius+halfPixel) {
      flags[i]|=side?THIN_INK:THIN_GAP; count++;
    }
    coverage.push(count);
  }
  return coverage;
}

export function reviewBlock(labels,w,h,ids,mm,area,minWidth,protectedPixels) {
  if (labels.length!==w*h || ![mm.width,mm.height,area,minWidth].every(n=>Number.isFinite(n)&&n>0))
    throw new Error('Invalid carving scale or tool limits.');
  const dx=mm.width/w,dy=mm.height/h, allowed=new Uint8Array(9);
  for (const id of ids) allowed[id]=1;
  const mask=Uint8Array.from(labels,id=>allowed[id]);
  const seen=new Uint8Array(mask.length), queue=new Int32Array(mask.length), flags=new Uint8Array(mask.length);
  const candidates=labels.slice(), borders=new Uint32Array(9);
  let islands=0, small=0, mergeable=0;
  for (let start=0;start<mask.length;start++) {
    if (!mask[start] || seen[start]) continue;
    let head=0,tail=1, x0=w,y0=h,x1=0,y1=0, protectedShape=false;
    seen[start]=1; queue[0]=start; borders.fill(0);
    const visit=i=>{
      if (!mask[i]) borders[labels[i]]++;
      else if (!seen[i]) { seen[i]=1; queue[tail++]=i; }
    };
    while (head<tail) {
      const i=queue[head++],x=i%w,y=i/w|0;
      if (protectedPixels?.[i]) protectedShape=true;
      x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
      if (x) visit(i-1); if (x+1<w) visit(i+1);
      if (y) visit(i-w); if (y+1<h) visit(i+w);
    }
    islands++;
    if (tail*dx*dy>=area) continue;
    small++;
    for (let i=0;i<tail;i++) flags[queue[i]]|=SMALL;
    // Area alone can misclassify a long, thin stem as a fleck.
    if (protectedShape || Math.max((x1-x0+1)*dx,(y1-y0+1)*dy)>2*Math.sqrt(area)) continue;
    let neighbor=0;
    for (let id=1;id<borders.length;id++) if (borders[id]>borders[neighbor]) neighbor=id;
    if (!borders[neighbor]) continue;
    mergeable++;
    for (let i=0;i<tail;i++) candidates[queue[i]]=neighbor;
  }
  const [thinInk,thinGap]=reviewWidths(mask,w,h,dx,dy,minWidth,flags);
  return {flags,candidates,islands,small,mergeable,thinInk,thinGap};
}

export function widenRegion(labels,w,h,region,mm,radius) {
  if (!region.length || !labels[region[0]] || !Number.isFinite(radius) || radius<=0)
    throw new Error('Select an ink shape and a positive expansion distance.');
  const dx=mm.width/w, dy=mm.height/h, id=labels[region[0]];
  let x0=w,y0=h,x1=0,y1=0;
  for (const i of region) {
    const x=i%w,y=i/w|0;
    x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y);
  }
  x0=Math.max(0,x0-Math.ceil(radius/dx)); y0=Math.max(0,y0-Math.ceil(radius/dy));
  x1=Math.min(w-1,x1+Math.ceil(radius/dx)); y1=Math.min(h-1,y1+Math.ceil(radius/dy));
  const cw=x1-x0+1,ch=y1-y0+1, field=new Float32Array(cw*ch).fill(Infinity);
  for (const i of region) field[((i/w|0)-y0)*cw+i%w-x0]=0;
  distances(field,cw,ch,dx,dy);
  const next=labels.slice();
  for (let y=0;y<ch;y++) for (let x=0;x<cw;x++) if (field[y*cw+x]<=radius+1e-6) next[(y0+y)*w+x0+x]=id;
  return next;
}
