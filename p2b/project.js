import { MAX_EDGE } from './separation.js';
import { layoutFor, blockOrientation } from './output.js';
import { validRect } from './framing.js';

const TYPES = ['image/jpeg','image/png','image/webp'];
const MAX_SOURCE = 40*1024*1024;
export const PLAN_VERSION = 2;
export const originalFraming = { crop:'original', position:50, rotation:0, budget:5, smooth:true, detail:'interpret',recipe:'photo' };
export const MAX_HINTS=24, MAX_HINT_POINTS=128;

export function checkPhoto(blob) {
  if (!(blob instanceof Blob) || !TYPES.includes(blob.type) || !blob.size || blob.size>MAX_SOURCE)
    throw new Error('Choose a JPEG, PNG, or WebP photo under 40 MB.');
}

export function validate(p) {
  const invalid = () => { throw new Error('This is not a supported Photo to Blocks plan.'); };
  if (!p || (p.version!==1 && p.version!==PLAN_VERSION) || typeof p.name!=='string' || p.name.length>255 ||
      (p.paperColor!==undefined && (typeof p.paperColor!=='string' || !/^#[0-9a-f]{6}$/i.test(p.paperColor))) ||
      ![p.width,p.height].every(n=>Number.isInteger(n)&&n>0&&n<=MAX_EDGE) ||
      !(p.labels instanceof Uint8Array) || p.labels.length!==p.width*p.height ||
      !Array.isArray(p.inks) || !p.inks.length || p.inks.length>8 ||
      p.inks.some(i=>!i || typeof i.color!=='string' || !/^#[0-9a-f]{6}$/i.test(i.color) || typeof i.paper!=='boolean') ||
      !Array.isArray(p.groups) || !p.groups.length || p.groups.length>p.inks.length ||
      p.groups.some(g=>!g || typeof g.included!=='boolean' ||
        (g.paperIncluded!==undefined && typeof g.paperIncluded!=='boolean') || !Array.isArray(g.ids) || !g.ids.length ||
        g.ids.some(id=>!Number.isInteger(id)||id<1||id>p.inks.length) ||
        (g.ids.length>1 && g.ids.some(id=>p.inks[id-1].paper)))) invalid();
  const ids = p.groups.flatMap(g=>g.ids);
  if (ids.length!==p.inks.length || new Set(ids).size!==ids.length || p.labels.some(x=>x>p.inks.length)) invalid();
  if (p.reference!==undefined && (!(p.reference instanceof Uint8Array) || p.reference.length!==p.labels.length ||
      p.reference.some(x=>x>p.inks.length))) invalid();
  const s = p.settings, f = p.framing;
  if (!s || !['8x10','5x7','4x6','6x6','8x8','custom'].includes(s.paperPreset) ||
      !['auto','portrait','landscape'].includes(s.orientation) || !['hanshita','carbon'].includes(s.method) ||
      !['none','narrow','standard','wide'].includes(s.marginPreset) || !['letter','a4'].includes(s.sheet) ||
      (s.includeGuide!==undefined && typeof s.includeGuide!=='boolean') ||
      (s.master!==undefined && !['keep','away'].includes(s.master)) ||
      (s.carveWidth!==undefined && ![.3,.6,1,1.5].includes(s.carveWidth)) ||
      (s.carveArea!==undefined && ![.25,1,2,4].includes(s.carveArea)) ||
      ![s.customPaper?.widthIn,s.customPaper?.heightIn].every(n=>Number.isFinite(n)&&n>=2&&n<=12) ||
      !f || !['original','free','1','1.5','0.666667','1.777778'].includes(f.crop) ||
      (f.rect!==undefined && !validRect(f.rect)) ||
      (f.straighten!==undefined && (!Number.isFinite(f.straighten) || Math.abs(f.straighten)>15)) ||
      ![0,90,180,270].includes(f.rotation) || !Number.isFinite(f.position) || f.position<0 || f.position>100 ||
      !Number.isInteger(f.budget) || f.budget<1 || f.budget>8 || typeof f.smooth!=='boolean' ||
      (f.detail!==undefined && !['pixel','fine','balanced','bold','interpret','directional'].includes(f.detail)) ||
      (['interpret','directional'].includes(f.detail) && p.inks.length>f.budget) ||
      (f.detail==='interpret' && !['photo','auto','blossom','woodland','tonal'].includes(f.recipe)) ||
      (f.hints!==undefined && (!Array.isArray(f.hints) || f.hints.length>MAX_HINTS || f.hints.some(s=>
        !s || !['keep','quiet'].includes(s.tool) || !Array.isArray(s.points) || !s.points.length || s.points.length>MAX_HINT_POINTS ||
        s.points.some(pt=>!Array.isArray(pt) || pt.length!==2 || pt.some(v=>!Number.isFinite(v)||v<0||v>1)))))) invalid();
  checkPhoto(p.source);
  if (p.version===1) {
    // The old engine rotated custom paper to match the block. Preserve what it printed.
    let settings=s;
    if (s.paperPreset==='custom') {
      const {widthIn,heightIn}=s.customPaper;
      if ((blockOrientation(p)==='landscape') !== (widthIn>=heightIn))
        settings={...s,customPaper:{widthIn:heightIn,heightIn:widthIn}};
    }
    p={...p,version:PLAN_VERSION,settings};
  }
  layoutFor(p);
  return p;
}

function dataUrl(blob) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result); reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
export async function pack(p) {
  const [source,labels]=await Promise.all([dataUrl(p.source),dataUrl(new Blob([p.labels],{type:'application/octet-stream'}))]);
  const reference=p.reference && await dataUrl(new Blob([p.reference],{type:'application/octet-stream'}));
  return new Blob([JSON.stringify({...p,source,labels,reference})],{type:'application/json'});
}
function decode(value,mime) {
  if (typeof value!=='string' || !value.startsWith(`data:${mime};base64,`)) throw new Error('Invalid embedded project data.');
  return Uint8Array.from(atob(value.slice(value.indexOf(',')+1)),c=>c.charCodeAt(0));
}
export async function unpack(file) {
  if (file.size>80*1024*1024) throw new Error('Plan file exceeds the 80 MB limit.');
  const p=JSON.parse(await file.text());
  const mime=TYPES.find(type=>typeof p?.source==='string' && p.source.startsWith(`data:${type};base64,`));
  if (!mime) throw new Error('Plan is missing a supported source photograph.');
  return validate({...p,source:new Blob([decode(p.source,mime)],{type:mime}),labels:decode(p.labels,'application/octet-stream'),
    reference:p.reference===undefined?undefined:decode(p.reference,'application/octet-stream')});
}

let database;
function open() {
  if (!database) database=new Promise((resolve,reject)=>{
    const req=indexedDB.open('p2b-studio',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('workbench');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return database;
}
export async function restore() {
  const db=await open();
  const record=await new Promise((resolve,reject)=>{
    const r=db.transaction('workbench').objectStore('workbench').get('current');
    r.onsuccess=()=>resolve(r.result); r.onerror=()=>reject(r.error);
  });
  return record ? validate(record) : null;
}
export async function save(p) {
  const db=await open();
  await new Promise((resolve,reject)=>{
    const tx=db.transaction('workbench','readwrite');
    tx.oncomplete=resolve; tx.onabort=()=>reject(tx.error || new Error('Save canceled.'));
    tx.objectStore('workbench').put(p,'current');
  });
}
