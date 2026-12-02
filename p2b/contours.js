// Curvature smoothing shrinks small shapes. Track their areas so the final
// pass can round an island without shrinking it below the carving threshold.
function smallIslands(grid,w,limit) {
  const id=new Int32Array(grid.length),queue=new Int32Array(grid.length),cells=[],area=[0],perimeter=[0];
  for (let start=0;start<grid.length;start++) {
    if (id[start] || !grid[start]) continue;
    let head=0,tail=1,border=0;
    queue[0]=start; id[start]=-1;
    const visit=i=>{
      if (grid[i]!==grid[start]) border++;
      else if (!id[i]) { id[i]=-1; queue[tail++]=i; }
    };
    while (head<tail) {
      const i=queue[head++],x=i%w;
      if (x) visit(i-1); else border++;
      if (x+1<w) visit(i+1); else border++;
      if (i>=w) visit(i-w); else border++;
      if (i+w<grid.length) visit(i+w); else border++;
    }
    if (tail>limit) continue;
    const group=area.length;
    area.push(tail); perimeter.push(border);
    for (let k=0;k<tail;k++) { const i=queue[k]; id[i]=group; cells.push(i); }
  }
  return {id,cells,area,perimeter};
}

// Adjacent inks share the same mesh vertices, not independently fitted paths.
function fair(grid,w,h,radius,minCells) {
  const stride=w+1,n=stride*(h+1);
  let dx=new Float32Array(n),dy=new Float32Array(n);
  const kind=new Uint8Array(n),near=new Uint8Array(n).fill(255);
  const band=Math.ceil(2*radius)+1;
  const pairs=[], directions=[[1,1,0],[stride,0,1],[-1,-1,0],[-stride,0,-1]];
  for (let mask=0;mask<16;mask++) {
    const steps=directions.filter((_,j)=>mask&(1<<j));
    if (steps.length===2) pairs[mask]=[steps[0][0],steps[1][0],steps[0][1]+steps[1][1],steps[0][2]+steps[1][2]];
  }
  for (let y=1;y<h;y++) for (let x=1;x<w;x++) {
    const p=y*stride+x,i=y*w+x, a=grid[i-w-1],b=grid[i-w],c=grid[i-1],d=grid[i];
    const mask=(b!==d?1:0)|(c!==d?2:0)|(a!==c?4:0)|(a!==b?8:0);
    if (!mask) continue;
    near[p]=0;
    // Pin junctions, diagonal point contacts, and the original alpha boundary.
    kind[p]=a && b && c && d ? mask : 15;
  }
  for (let y=1;y<h;y++) for (let p=y*stride+1,end=p+w-1;p<end;p++)
    near[p]=Math.min(near[p],near[p-1]+1,near[p-stride]+1);
  const active=[];
  for (let y=h-1;y>0;y--) for (let x=w-1,p=y*stride+x;x>0;x--,p--) {
    near[p]=Math.min(near[p],near[p+1]+1,near[p+stride]+1);
    if (near[p]<=band && (!kind[p] || pairs[kind[p]])) active.push(p);
  }
  if (!active.length) return {dx,dy};
  const islands=smallIslands(grid,w,5*minCells);
  const pressure=new Float64Array(islands.area.length);
  function measure() {
    pressure.set(islands.area);
    for (const i of islands.cells) {
      const a=i+(i/w|0),b=a+1,d=a+stride,c=d+1;
      // Signed area of the deformed cell (half the cross product of its diagonals).
      pressure[islands.id[i]]-=((1+dx[c]-dx[a])*(1+dy[d]-dy[b])-(1+dy[c]-dy[a])*(-1+dx[d]-dx[b]))/2;
    }
    for (let i=1;i<pressure.length;i++) pressure[i]=Math.max(0,Math.min(.5,2*pressure[i]/islands.perimeter[i]));
  }
  let nextX=new Float32Array(n),nextY=new Float32Array(n);
  const passes=Math.ceil(2*radius*radius);
  for (let pass=0;pass<passes+(islands.cells.length?8:0);pass++) {
    const restoreArea=pass>=passes;
    if (restoreArea) measure();
    for (const p of active) {
      const e=p+1,s=p+stride,l=p-1,t=p-stride, pair=pairs[kind[p]];
      let tx,ty;
      if (pair && restoreArea) {
        const i=p-(p/stride|0), id=islands.id;
        const a=pressure[Math.max(0,id[i-w-1])], b=pressure[Math.max(0,id[i-w])],
          c=pressure[Math.max(0,id[i-1])], d=pressure[Math.max(0,id[i])];
        tx=dx[p]+(a+c-b-d)/2; ty=dy[p]+(a+b-c-d)/2;
      } else if (pair) {
        tx=(dx[p+pair[0]]+dx[p+pair[1]]+pair[2])/2;
        ty=(dy[p+pair[0]]+dy[p+pair[1]]+pair[3])/2;
      } else {
        tx=(dx[e]+dx[s]+dx[l]+dx[t])/4; ty=(dy[e]+dy[s]+dy[l]+dy[t])/4;
      }
      // Each end stays within .24 cells of the old average offset of the pair.
      // Simultaneous updates have no scan-order bias and cannot fold a cell.
      nextX[p]=Math.max(-radius,(dx[p]+Math.max(dx[e],dx[s],dx[l],dx[t]))/2-.24,
        Math.min(radius,(dx[p]+Math.min(dx[e],dx[s],dx[l],dx[t]))/2+.24,(dx[p]+tx)/2));
      nextY[p]=Math.max(-radius,(dy[p]+Math.max(dy[e],dy[s],dy[l],dy[t]))/2-.24,
        Math.min(radius,(dy[p]+Math.min(dy[e],dy[s],dy[l],dy[t]))/2+.24,(dy[p]+ty)/2));
    }
    [dx,nextX]=[nextX,dx]; [dy,nextY]=[nextY,dy];
  }
  return {dx,dy};
}

export function contourLabels(grid,nx,ny,data,w,h,radius,minCells) {
  const {dx,dy}=fair(grid,nx,ny,radius,minCells), stride=nx+1, sx=w/nx,sy=h/ny;
  const labels=new Uint8Array(w*h);
  function edge(x,y,vx,vy,change) {
    const p=y*stride+x,q=p+vx+vy*stride;
    const ax=(x+dx[p])*sx,ay=(y+dy[p])*sy,bx=(x+vx+dx[q])*sx,by=(y+vy+dy[q])*sy;
    const start=Math.ceil(Math.min(ay,by)-.5),end=Math.ceil(Math.max(ay,by)-.5);
    if (start===end) return;
    const slope=(bx-ax)/(by-ay);
    for (let row=start;row<end;row++) {
      const col=Math.ceil(ax+(row+.5-ay)*slope-.5);
      if (col<w) labels[row*w+col]^=change;
    }
  }
  for (let y=0;y<ny;y++) for (let x=0,i=y*nx;x<nx;x++,i++) {
    const ink=grid[i],left=x?grid[i-1]:0;
    if (ink!==left) edge(x,y,0,1,ink^left);
    if (y && ink!==grid[i-nx]) edge(x,y,1,0,ink^grid[i-nx]);
  }
  // Crossing a shared edge applies oldId XOR newId. A prefix XOR paints all
  // inks with the same pixel-center rule, including holes and three-way joins.
  for (let y=0;y<h;y++) {
    let ink=0;
    const cellRow=(Math.ceil((y+1)*ny/h)-1)*nx;
    for (let x=0,i=y*w;x<w;x++,i++) {
      ink^=labels[i];
      labels[i]=!data[4*i+3] ? 0 : ink || grid[cellRow+Math.ceil((x+1)*nx/w)-1];
    }
  }
  // A tapered corner can cover a pixel center diagonally but miss both
  // intervening centers. Trim only such detached tips, never a transparent edge.
  if (Math.min(sx,sy)>=2) for (let y=1;y<h-1;y++) for (let x=1,i=y*w+1;x<w-1;x++,i++) {
    const v=labels[i], l=labels[i-1],r=labels[i+1],t=labels[i-w],b=labels[i+w];
    if (!v || v===l || v===r || v===t || v===b || !l || !r || !t || !b) continue;
    if (labels[i-w-1]!==v && labels[i-w+1]!==v && labels[i+w-1]!==v && labels[i+w+1]!==v) continue;
    if (l===r || l===t || l===b) labels[i]=l;
    else if (t===r || t===b) labels[i]=t;
    else if (r===b) labels[i]=r;
  }
  return labels;
}
