const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const full=()=>({x:0,y:0,w:1,h:1});
export function validRect(r) {
  return !!r && [r.x,r.y,r.w,r.h].every(Number.isFinite) && r.x>=0 && r.y>=0 &&
    r.w>0 && r.h>0 && r.x+r.w<=1.000001 && r.y+r.h<=1.000001;
}
function insetRatio(r,ratio,pos=.5) {
  if(!ratio) return {...r};
  const w=Math.min(r.w,r.h*ratio),h=w/ratio;
  return {x:r.x+(r.w-w)*pos,y:r.y+(r.h-h)*pos,w,h};
}
function dimensions(image,rotation) {
  return rotation%180?[image.height,image.width]:[image.width,image.height];
}
function ratioFor(crop,w,h) { return crop==='free'?0:crop==='original'?1:Number(crop)*h/w; }
export function restoreRect(image,f) {
  const [w,h]=dimensions(image,f.rotation);
  return f.rect?{...f.rect}:insetRatio(full(),ratioFor(f.crop,w,h),f.position/100);
}
// The same affine transform draws the editor, guided crop and production raster.
// Enlarge the straightened image just enough to keep the rotated corners off paper.
export function renderFrame(canvas,image,f,edge,whole=false) {
  const [w,h]=dimensions(image,f.rotation),r=whole?full():f.rect;
  const cw=w*r.w,ch=h*r.h,scale=Math.min(1,edge/Math.max(cw,ch));
  canvas.width=Math.max(1,Math.round(cw*scale));canvas.height=Math.max(1,Math.round(ch*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  const tilt=(f.straighten||0)*Math.PI/180, cover=Math.cos(tilt)+Math.max(w/h,h/w)*Math.abs(Math.sin(tilt));
  ctx.imageSmoothingQuality='high';
  ctx.scale(canvas.width/cw,canvas.height/ch);
  ctx.translate(w*(.5-r.x),h*(.5-r.y));ctx.rotate(f.rotation*Math.PI/180+tilt);ctx.scale(cover,cover);
  ctx.drawImage(image,-image.width/2,-image.height/2);
}
export function frameEditor(onChange) {
  const $=id=>document.getElementById(id),box=$('crop-box'),stage=$('frame-stage');
  let image,rotation=0,rect=full(),drag;
  const state=()=>({crop:$('crop').value,position:50,rotation,rect:{...rect},straighten:Number($('straighten').value)});
  const ratio=()=>ratioFor($('crop').value,...dimensions(image,rotation));
  function paint() {
    Object.assign(box.style,{left:`${rect.x*100}%`,top:`${rect.y*100}%`,width:`${rect.w*100}%`,height:`${rect.h*100}%`});
    $('angle').value=`${Number($('straighten').value)}°`;
  }
  function change(redraw=false) { paint();onChange(redraw); }
  function load(bitmap,f) {
    image=bitmap;rotation=f.rotation;$('crop').value=f.crop;$('straighten').value=f.straighten??0;
    rect=restoreRect(image,f);drag=null;paint();
  }
  $('crop').onchange=()=>{
    const next=insetRatio(full(),ratio());
    next.x=clamp(rect.x+rect.w/2-next.w/2,0,1-next.w);next.y=clamp(rect.y+rect.h/2-next.h/2,0,1-next.h);
    if($('crop').value!=='free') rect=next;
    change();
  };
  function rotate(by) {
    rotation=(rotation+by+360)%360;
    const r=rect;rect={x:by>0?1-r.y-r.h:r.y,y:by>0?r.x:1-r.x-r.w,w:r.h,h:r.w};
    rect=insetRatio(rect,ratio());rect.x=Math.max(0,rect.x);rect.y=Math.max(0,rect.y);
    change(true);
  }
  $('turn-left').onclick=()=>rotate(-90);$('turn-right').onclick=()=>rotate(90);
  $('straighten').oninput=()=>change(true);
  $('center-crop').onclick=()=>{rect.x=(1-rect.w)/2;rect.y=(1-rect.h)/2;change();};
  $('reset-crop').onclick=()=>{rotation=0;rect=full();$('crop').value='original';$('straighten').value=0;change(true);};
  function adjust(r,handle,dx,dy) {
    if(!handle) return {...r,x:clamp(r.x+dx,0,1-r.w),y:clamp(r.y+dy,0,1-r.h)};
    const west=handle.endsWith('w'),north=handle.startsWith('n'),ax=west?r.x+r.w:r.x,ay=north?r.y+r.h:r.y;
    const maxW=west?ax:1-ax,maxH=north?ay:1-ay,t=ratio();
    let w=clamp(r.w+(west?-dx:dx),Math.min(.025,maxW),maxW);
    let h=clamp(r.h+(north?-dy:dy),Math.min(.025,maxH),maxH);
    if(t) {
      if(Math.abs(dx)/r.w<Math.abs(dy)/r.h) w=h*t;
      w=Math.min(maxW,maxH*t,Math.max(w,Math.min(.025,.025*t)));h=w/t;
    }
    return {x:Math.max(0,west?ax-w:ax),y:Math.max(0,north?ay-h:ay),w,h};
  }
  box.onpointerdown=e=>{
    if(drag || e.button!==0) return;
    const b=stage.getBoundingClientRect();
    drag={id:e.pointerId,x:e.clientX,y:e.clientY,w:b.width,h:b.height,rect:{...rect},handle:e.target.dataset.corner};
    box.setPointerCapture(e.pointerId);e.preventDefault();
  };
  box.onpointermove=e=>{
    if(drag?.id!==e.pointerId) return;
    rect=adjust(drag.rect,drag.handle,(e.clientX-drag.x)/drag.w,(e.clientY-drag.y)/drag.h);change();
  };
  box.onlostpointercapture=()=>{drag=null;};
  box.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)) return;
    const d=e.shiftKey ? .05 : .005;
    rect=adjust(rect,e.target.dataset.corner,({ArrowLeft:-d,ArrowRight:d}[e.key]||0),({ArrowUp:-d,ArrowDown:d}[e.key]||0));
    e.preventDefault();change();
  };
  return {load,state,release(){image=null;drag=null;}};
}
