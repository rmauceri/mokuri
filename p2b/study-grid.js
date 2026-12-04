import { pixelReference } from './regions.js';

export function components(ids,w,visit) {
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

// Brush points live in normalized coordinates of the prepared crop.
export function guidance(hints,w,h) {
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
            const power=Math.max(0,Math.min(1,2*(1-Math.hypot(xx-cx,yy-cy)/radius)));
            if(power) { const p=yy*w+xx,sign=stroke.tool==='keep'?1:-1;
              mask[p]=sign*Math.max(power,sign*mask[p]); }
          }
      }
      last=[x,y];
    }
  }
  return mask;
}

export function studyResult(data,width,height,labels,style) {
  const used=new Uint8Array(style.palette.length),map=new Uint8Array(used.length),palette=[style.palette[0]],values=[0];
  for(const id of labels) used[id]=1;
  for(let id=1;id<used.length;id++) if(used[id]) {
    const existing=palette.indexOf(style.palette[id]);
    if(existing<0) {map[id]=palette.length;palette.push(style.palette[id]);if(style.values) values.push(style.values[id]);}
    else map[id]=existing;
  }
  if(palette.length!==style.palette.length) for(let p=0;p<labels.length;p++) labels[p]=map[labels[p]];
  if(palette.length===1) {palette.push(style.palette[1]??'#303030');values.push(style.values?.[1]??2);}
  return {width,height,labels,reference:pixelReference(data,palette,true),
    colors:palette.slice(1),paperColor:palette[0],...(style.values?{values}:{})};
}
