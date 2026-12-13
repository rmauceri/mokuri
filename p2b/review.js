import { layoutFor, groupName } from './output.js';
import { regionAt } from './separation.js';
import { limits, SMALL, THIN_INK, THIN_GAP, widenRegion } from './carving.js';

const $=id=>document.getElementById(id);
const fields=['review-area','review-width','review-restore','review-protect','review-widen','review-merge','review-reset','review-apply'];
let session;

function paint(id,labels,flags,highlight) {
  const {plan,ids}=session, canvas=$(id);
  canvas.width=plan.width; canvas.height=plan.height;
  const ctx=canvas.getContext('2d'), im=ctx.createImageData(plan.width,plan.height);
  const table=new Uint8Array(9); for (const ink of ids) table[ink]=1;
  const packed=new Uint32Array(im.data.buffer);
  const palette=[[255,255,255],[26,24,20],[202,133,0],[191,54,48],[41,116,177],[131,60,154]]
    .map(c=>new Uint32Array(Uint8Array.from([...c,255]).buffer)[0]);
  for (let i=0;i<labels.length;i++) {
    const f=flags?.[i] || 0;
    packed[i]=palette[f&SMALL?2:f&THIN_INK?3:f&THIN_GAP?4:table[labels[i]]];
  }
  if (highlight) for (const i of highlight) packed[i]=palette[5];
  ctx.putImageData(im,0,0);
}
function selection() {
  const s=session, reference=s.pickingReference, picked=reference?null:s.region;
  const canRestore=reference && s.region && s.region.some(i=>s.labels[i]!==s.reference[i]);
  $('review-restore').disabled=!canRestore;
  $('review-protect').disabled=!picked;
  $('review-widen').disabled=!picked;
  $('review-widen').textContent=`Widen shape by ${Number($('review-width').value)/2} mm per side`;
  $('review-selection').textContent=s.region
    ? `Selected ${reference?'reference':'proposed'} shape: ${(s.region.length*s.mm.width*s.mm.height/s.labels.length).toFixed(2)} mm². ${reference?(canRestore?'Restore its footprint on this block, or select another shape.':'Its full footprint is already present.'):'Widening takes area from neighboring inks or paper.'}`
    : 'Fleck merging uses the most-shared neighboring edge and skips long slender islands. Cancel leaves the block unchanged.';
  if (reference || s.hadReferenceSelection) paint('before-block',s.reference,null,reference?s.region:null);
  s.hadReferenceSelection=reference;
  paint('after-block',s.labels,$('review-overlay').checked?s.result?.flags:null,picked);
}
function displaySize() {
  for (const id of ['before-block','after-block']) {
    $(id).style.width=$('review-actual').checked?`${session.mm.width}mm`:'100%';
    $(id).style.transform=session.plan.settings.method==='carbon'?'scaleX(-1)':'';
  }
}
async function analyze() {
  const s=session;
  for (const id of fields) $(id).disabled=true;
  s.result=null; $('review-stats').textContent='Checking raised islands and carved gaps at print size…';
  try {
    const r=await s.run({kind:'review',labels:s.labels,width:s.plan.width,height:s.plan.height,ids:s.ids,mm:s.mm,
      area:Number($('review-area').value),minWidth:Number($('review-width').value),protectedPixels:s.protectedPixels});
    if (session!==s) return;
    s.result=r;
    const mm2=s.mm.width*s.mm.height/s.labels.length;
    $('review-stats').textContent=`${r.islands.toLocaleString()} raised islands · ${r.small.toLocaleString()} below minimum area · ${r.mergeable.toLocaleString()} compact flecks eligible to merge. Estimated narrow areas: ${(r.thinInk*mm2).toFixed(1)} mm² ink / ${(r.thinGap*mm2).toFixed(1)} mm² gaps.`;
    for (const id of fields) $(id).disabled=false;
    $('review-merge').disabled=!r.mergeable; selection();
  } catch (e) {
    if (session===s) $('review-stats').textContent=`Could not analyze this block: ${e.message}`;
  }
}

export function openReview(plan,group,run,apply) {
  const image=layoutFor(plan).image, mm={width:image.width*25.4,height:image.height*25.4};
  session={plan,ids:group.ids,labels:plan.labels,reference:plan.reference??plan.labels,mm,run,apply,region:null,result:null};
  $('review-area').value=String(plan.settings.carveArea??limits.area);
  $('review-width').value=String(plan.settings.carveWidth??limits.width);
  $('review-name').textContent=`Carving review · ${groupName(plan,group)}`;
  $('review-scale').textContent=`Image ${mm.width.toFixed(1)} × ${mm.height.toFixed(1)} mm · ${plan.settings.method==='carbon'?'mirrored carbon':'right-reading hanshita'}. Print-size view uses screen CSS units; verify physical size on a 100% print.`;
  $('before-caption').textContent=(plan.reference?'Pixel separation · same inks':'Before review edits')+' · click an ink shape to restore';
  $('review-actual').checked=false; $('review-overlay').checked=true;
  $('review-selection').textContent=''; displaySize();
  paint('before-block',session.reference); paint('after-block',plan.labels);
  $('carve-review').showModal(); analyze();
}
$('carve-review').onclose=()=>{ session=null; };
$('review-cancel').onclick=()=>$('carve-review').close();
$('review-area').onchange=$('review-width').onchange=analyze;
$('review-actual').onchange=displaySize;
$('review-overlay').onchange=()=>{ if (session.result) selection(); };
for (const id of ['before-block','after-block']) {
  const el=$(id).parentElement, other=$(id==='before-block'?'after-block':'before-block').parentElement;
  el.onscroll=()=>{ if(other.scrollLeft!==el.scrollLeft) other.scrollLeft=el.scrollLeft;
    if(other.scrollTop!==el.scrollTop) other.scrollTop=el.scrollTop; };
}
function pick(e) {
  const s=session; if (!s?.result) return;
  s.pickingReference=e.currentTarget.id==='before-block';
  const labels=s.pickingReference?s.reference:s.labels;
  const r=e.currentTarget.getBoundingClientRect(), w=s.plan.width, h=s.plan.height;
  let x=Math.min(w-1,Math.max(0,Math.floor((e.clientX-r.left)*w/r.width)));
  if (s.plan.settings.method==='carbon') x=w-1-x;
  const i=Math.min(h-1,Math.max(0,Math.floor((e.clientY-r.top)*h/r.height)))*w+x;
  s.region=s.ids.includes(labels[i])?regionAt(labels,w,i):null; selection();
}
$('before-block').onclick=$('after-block').onclick=pick;
$('review-restore').onclick=()=>{
  const s=session, labels=s.labels.slice();
  for (const i of s.region) labels[i]=s.reference[i];
  s.labels=labels; s.region=null; s.pickingReference=false; analyze();
};
$('review-protect').onclick=()=>{
  const s=session;
  s.protectedPixels??=new Uint8Array(s.labels.length);
  for (const i of s.region) s.protectedPixels[i]=1;
  s.region=null; analyze();
};
$('review-widen').onclick=()=>{
  const s=session;
  s.labels=widenRegion(s.labels,s.plan.width,s.plan.height,s.region,s.mm,Number($('review-width').value)/2);
  s.region=null; analyze();
};
$('review-merge').onclick=()=>{ session.labels=session.result.candidates; session.region=null; analyze(); };
$('review-reset').onclick=()=>{
  session.labels=session.plan.labels; session.region=null; session.protectedPixels=null; analyze();
};
$('review-apply').onclick=()=>{
  const s=session; $('carve-review').close();
  s.apply({labels:s.labels,settings:{...s.plan.settings,carveArea:Number($('review-area').value),carveWidth:Number($('review-width').value)}});
};
