import { MAX_EDGE, PAPER, rgb, separate } from './separation.js';
import { contourLabels } from './contours.js';

// Sampling pitch and contour reach in mm; minimum patch area in mm².
const DETAIL = {
  fine:     { pitch:.18, contrast:70,  area:.30, contour:.65 },
  balanced: { pitch:.32, contrast:115, area:1.2, contour:1.5 },
  bold:     { pitch:.50, contrast:170, area:3.5, contour:2.5 },
};

export function sample(data,w,h,nx,ny) {
  const grid=new Uint8ClampedArray(nx*ny*4), paper=rgb(PAPER);
  for (let y=0;y<ny;y++) for (let x=0;x<nx;x++) {
    const x0=Math.floor(x*w/nx), x1=Math.floor((x+1)*w/nx);
    const y0=Math.floor(y*h/ny), y1=Math.floor((y+1)*h/ny);
    let r=0,g=0,b=0,n=0;
    for (let sy=y0;sy<y1;sy++) for (let sx=x0;sx<x1;sx++) {
      const p=(sy*w+sx)*4, a=data[p+3]/255;
      if (!a) continue;
      r+=data[p]*a+paper[0]*(1-a); g+=data[p+1]*a+paper[1]*(1-a); b+=data[p+2]*a+paper[2]*(1-a); n++;
    }
    if (n) {
      const i=(y*nx+x)*4;
      grid[i]=r/n; grid[i+1]=g/n; grid[i+2]=b/n; grid[i+3]=255;
    }
  }
  return grid;
}

// Merge adjacent samples in order of increasing color difference. A growing
// patch accepts an edge only when both sides' internal variation justifies it.
function flatten(grid,w,h,contrast,minArea) {
  const n=w*h, parent=new Int32Array(n), size=new Uint32Array(n), limit=new Float32Array(n);
  const edgeWeights=new Uint8Array(2*n), histogram=new Uint32Array(256);
  function edge(a,b,id) {
    const i=4*a,j=4*b;
    if (!grid[i+3] || !grid[j+3]) return;
    const d=Math.round(Math.sqrt((2*(grid[i]-grid[j])**2+3*(grid[i+1]-grid[j+1])**2+(grid[i+2]-grid[j+2])**2)/6));
    histogram[d]++; edgeWeights[id]=d;
  }
  for (let p=0;p<n;p++) {
    parent[p]=p; size[p]=1; limit[p]=contrast;
    if (p%w) edge(p,p-1,p*2);
    if (p>=w) edge(p,p-w,p*2+1);
  }
  let total=0;
  for (let i=0;i<256;i++) { const count=histogram[i]; histogram[i]=total; total+=count; }
  const edges=new Uint32Array(total);
  for (let p=0;p<n;p++) if (grid[p*4+3]) {
    if (p%w && grid[(p-1)*4+3]) edges[histogram[edgeWeights[p*2]]++]=p*2;
    if (p>=w && grid[(p-w)*4+3]) edges[histogram[edgeWeights[p*2+1]]++]=p*2+1;
  }
  function root(p) {
    while (p!==parent[p]) { parent[p]=parent[parent[p]]; p=parent[p]; }
    return p;
  }
  for (let pass=0;pass<2;pass++) for (const id of edges) {
    const p=id>>1, weight=edgeWeights[id];
    let a=root(p), b=root(p-(id%2?w:1));
    if (a===b || (pass ? Math.min(size[a],size[b])>=minArea : weight>Math.min(limit[a],limit[b]))) continue;
    if (size[a]<size[b]) [a,b]=[b,a];
    parent[b]=a; size[a]+=size[b]; limit[a]=weight+contrast/size[a];
  }
  const sums=new Uint32Array(n*3);
  for (let p=0;p<n;p++) {
    parent[p]=root(p);
    const i=parent[p]*3;
    for (let c=0;c<3;c++) sums[i+c]+=grid[p*4+c];
  }
  for (let p=0;p<n;p++) {
    const a=parent[p];
    for (let c=0;c<3;c++) grid[p*4+c]=sums[a*3+c]/size[a];
  }
}

export function pixelReference(data,colors,paperFirst=false) {
  const paper=rgb(paperFirst?colors[0]:PAPER), inks=colors.map(rgb), lookup=new Uint8Array(32768), labels=new Uint8Array(data.length/4);
  for (let i=0;i<labels.length;i++) {
    const p=4*i,a=data[p+3]/255;
    if (!a) continue;
    const r=(data[p]*a+paper[0]*(1-a))>>3,g=(data[p+1]*a+paper[1]*(1-a))>>3,b=(data[p+2]*a+paper[2]*(1-a))>>3;
    const bin=(r<<10)|(g<<5)|b;
    if (!lookup[bin]) {
      let best=Infinity;
      inks.forEach((c,j)=>{
        const diff=2*(8*r+3.5-c[0])**2+3*(8*g+3.5-c[1])**2+(8*b+3.5-c[2])**2;
        if (diff<best) { best=diff; lookup[bin]=j+1; }
      });
    }
    labels[i]=lookup[bin]-Number(paperFirst);
  }
  return labels;
}

export function propose(data,w,h,budget,detail,mm,smooth=true) {
  if (detail==='pixel') return separate(data,w,h,budget,smooth);
  if (!Object.hasOwn(DETAIL,detail))
    throw new Error('Choose a carving detail in Prepare photograph.');
  if (![w,h].every(n=>Number.isInteger(n)&&n>=1&&n<=MAX_EDGE) || data?.length!==4*w*h)
    throw new Error('The prepared photo dimensions do not match its pixels. Reopen the photo and try again.');
  if (![mm?.width,mm?.height].every(n=>Number.isFinite(n)&&n>0))
    throw new Error('Shape grouping needs a positive print size. Check the paper size and margins.');
  const {pitch,contrast,area,contour}=DETAIL[detail];
  const scale=Math.min(1,1200/Math.max(w,h),mm.width/(w*pitch),mm.height/(h*pitch));
  const nx=Math.max(1,Math.round(w*scale)), ny=Math.max(1,Math.round(h*scale));
  const grid=sample(data,w,h,nx,ny);
  const minCells=Math.ceil(area*nx*ny/(mm.width*mm.height));
  flatten(grid,nx,ny,contrast,minCells);
  const coarse=separate(grid,nx,ny,budget,false);
  const reach=contour/Math.max(pitch,mm.width/nx,mm.height/ny);
  return {width:w,height:h,colors:coarse.colors,labels:contourLabels(coarse.labels,nx,ny,data,w,h,reach,minCells),
    reference:pixelReference(data,coarse.colors)};
}
