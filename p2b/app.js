import { MAX_EDGE, regionAt } from './separation.js';
import { defaults, layoutFor, pagination, raster, previewSvg, inkColorName, groupName, preparePrint, transferSheets, guideSheet, sheetSvg } from './output.js';
import { checkPhoto, originalFraming, pack, unpack, restore, save, PLAN_VERSION, MAX_HINTS, MAX_HINT_POINTS } from './project.js';
import { openReview } from './review.js';
import { frameEditor, renderFrame } from './framing.js';

const $ = id => document.getElementById(id);
const engine = globalThis.MokuriBlockPlan, controls = globalThis.MokuriBlockControls;
let plan, selected=0, view='proof', guides=true, region=null, busy=false, serial=0;
let guideSelected=false, printJob=null;
let source=null, bitmap=null, sourceName='', custom=false, picking=false, combining=false;
let prepared=null, hints=[], drawing=null, explicitBudget=false;
const framedPreview=document.createElement('canvas');
let countsFor, counts, cached, past=[], future=[];
const viewport=controls.preview($('stage'),$('master'),sizePreview,{enabled:()=>!!plan,onTap:pickShape});
new ResizeObserver(()=>sizePreview(viewport.zoom)).observe($('stage'));
const frame=frameEditor(redraw=>{
  const cleared=hints.length>0;
  hints=[];drawing=null;invalidateStudy();if(redraw) drawSource(true);
  if(cleared) $('prepare-note').textContent='Reframing cleared the photo guides. Preview again to see the new crop.';
});

function status(message,error=false) {
  const el=$('status'); el.textContent=message; el.dataset.error=String(error);
}
function errorMessage(error) { return error instanceof Error ? error.message : String(error); }
function updatePrepActions() {
  for(const el of $('prepare').querySelectorAll('fieldset,#frame-stage')) el.inert=busy;
  $('generate').disabled=busy || !!prepared;
  $('use-plan').disabled=busy || !prepared;
  $('cancel-prep').disabled=busy;
}
async function task(job,activity) {
  if (busy) return;
  const previewFocused=$('prepare').open && document.activeElement===$('generate');
  busy=true;
  document.querySelector('main').inert=true;
  document.querySelector('header').inert=true;
  updatePrepActions();
  const notice=$('prepare').open?$('preview-activity'):$('open-activity');
  try {
    if(activity) {
      notice.textContent=activity;
      // Paint the status before synchronous canvas rendering or pixel readback.
      if(!document.hidden) await new Promise(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));
    }
    await job();
  }
  catch (e) {
    status(errorMessage(e),true);
    if ($('prepare').open) $('prepare-note').textContent=errorMessage(e);
  } finally {
    if(activity) notice.textContent='';
    busy=false; document.querySelector('main').inert=false; document.querySelector('header').inert=false;
    updatePrepActions();
    if(previewFocused && $('prepare').open) $(prepared?'use-plan':'generate').focus({preventScroll:true});
  }
}
function element(tag,cls,text) {
  const el=document.createElement(tag);
  if (cls) el.className=cls;
  if (text!==undefined) el.textContent=text;
  return el;
}
function button(parent,label,action,disabled=false,cls='') {
  const el=element('button',cls,label); el.type='button'; el.disabled=disabled;
  el.onclick=action; parent.append(el); return el;
}
function option(select,value,title) { select.add(new Option(title,String(value))); }
function download(blob,name) {
  if (!blob) throw new Error('Could not encode file.');
  const a=element('a'); a.href=URL.createObjectURL(blob); a.download=name;
  a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}
function stem() { return plan.name.replace(/\.[^.]+$/,'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'-') || 'block-plan'; }
function saveCurrent() {
  const version=++serial;
  $('save-state').textContent='Saving…';
  save(plan).then(()=>{
    if (version===serial) $('save-state').textContent='Saved on this device';
  }).catch(e=>{
    if (version===serial) {
      $('save-state').textContent='Not saved on this device';
      status(`Autosave failed: ${errorMessage(e)} Use Save plan file to keep your work.`,true);
    }
  });
}
function setPlan(p,newProject=false) {
  combining=picking=false;
  if (newProject) { past=[]; future=[]; selected=0; guideSelected=false; view='proof'; custom=false; viewport.fit(); }
  plan=p; region=null; selected=Math.min(selected,p.groups.length-1);
  if(view!=='proof' && !isPaper(selectedGroup())) view=p.settings.master??'keep';
  render(); saveCurrent();
}
function edit(changes) {
  past.push(plan); if (past.length>8) past.shift(); future=[];
  setPlan({...plan,...changes});
}
function undo(redo=false) {
  const from=redo?future:past, to=redo?past:future;
  if (!from.length) return;
  to.push(plan); setPlan(from.pop()); status(redo?'Change restored.':'Change undone.');
}
function numbers() {
  if (countsFor!==plan.labels) {
    counts=new Uint32Array(plan.inks.length+1);
    for (const id of plan.labels) counts[id]++;
    countsFor=plan.labels;
  }
  return counts;
}
const sizeOf = g=>g.ids.reduce((n,id)=>n+numbers()[id],0);
const isPaper = g=>g.ids.every(id=>plan.inks[id-1].paper);
function blocks() {
  return plan.groups.filter(g=>sizeOf(g)>0 && !isPaper(g)).map((g,i)=>({g,order:i+1}));
}
function selectedGroup() { return plan.groups[selected]; }
function outputEntries() {
  const inks=blocks().filter(({g})=>g.included);
  const paper=plan.groups.filter(g=>isPaper(g)&&g.paperIncluded&&sizeOf(g)).map(g=>({g,paper:true}));
  return [...inks,...paper];
}
function setView(next) {
  view=next; region=null; picking=false;
  if (next!=='proof' && !isPaper(selectedGroup()) && next!==(plan.settings.master??'keep')) {
    plan={...plan,settings:{...plan.settings,master:next}};saveCurrent();
  }
}
function facts(parent,entries) {
  const dl=element('dl','bp-facts');
  for (const [label,value] of entries) dl.append(element('dt','',label),element('dd','',value));
  parent.append(dl);
}
function inkName(id) { return id ? `${inkColorName(plan.inks[id-1].color)} · ${plan.inks[id-1].color}` : 'Unprinted paper'; }
function updateGroups(transform) { edit({groups:transform([...plan.groups])}); }

function drawBlocks() {
  const list=$('blocks'), details=$('detail'), physical=blocks();
  list.replaceChildren(); details.replaceChildren();
  const paperCount=outputEntries().filter(e=>e.paper).length;
  $('summary').textContent=combining?`Choose an ink block to combine with ${groupName(plan,selectedGroup())}`:
    `${physical.filter(i=>i.g.included).length} of ${physical.length} ink blocks included`+
    (paperCount?` · ${paperCount} paper guide${paperCount===1?'':'s'}`:'')+(plan.settings.includeGuide!==false?' · guide included':'');
  const key=g=>g.ids.join('-');
  const ordered=[...plan.groups].sort((a,b)=>Number(isPaper(a))-Number(isPaper(b)));
  ordered.forEach(g=>{
    const i=plan.groups.indexOf(g),paper=isPaper(g);
    const order=physical.find(x=>x.g===g)?.order;
    const active=!guideSelected && selected===i;
    const name=groupName(plan,g), card=element('div','bp-block-card'+(active?' active':'')+(combining&&order&&selected!==i?' merge-target':''));
    card.dataset.blockKey=key(g);card.tabIndex=0;card.setAttribute('role','button');card.setAttribute('aria-pressed',String(active));
    function activate() {
      if(combining && selected!==i) {
        if(!order) return;
        const current=selectedGroup(),groups=plan.groups.filter(item=>item!==g);
        selected=groups.indexOf(current);groups[selected]={ids:[...current.ids,...g.ids],included:current.included||g.included};edit({groups});
      } else { selected=i;guideSelected=combining=false;setView(view==='proof'||paper?'keep':view);render();
        list.querySelector(`[data-block-key="${key(g)}"]`).focus({preventScroll:true}); }
    }
    card.onclick=activate;card.onkeydown=e=>{if(e.target===card && ['Enter',' '].includes(e.key)){e.preventDefault();activate();}};
    const include=element('input');include.type='checkbox';include.checked=!!sizeOf(g)&&(paper?!!g.paperIncluded:g.included);include.disabled=!sizeOf(g);
    include.setAttribute('aria-label',`Include ${name}${paper?' paper guide':''}`);include.onclick=e=>e.stopPropagation();
    include.onchange=()=>{updateGroups(groups=>groups.map(item=>item===g?{...g,[paper?'paperIncluded':'included']:include.checked}:item));
      list.querySelector(`[data-block-key="${key(g)}"] input`).focus({preventScroll:true});};
    const swatch=element('span','bp-block-swatch'),colors=g.ids.map(id=>plan.inks[id-1].color);
    swatch.style.background=colors.length===1?colors[0]:`linear-gradient(90deg,${colors.join(',')})`;
    const copy=element('span','bp-block-copy');
    copy.append(element('span','bp-block-name',`${order?order+'. ':''}${name}`),
      element('small','bp-block-meta',!sizeOf(g)?'No assigned pixels':`${colors.join(' / ')} · ${g.ids.length>1?g.ids.length+' blocks combined':(100*sizeOf(g)/plan.labels.length).toFixed(1)+'% of image'}`));
    const role=element('button','bp-block-role'+(paper?' paper':''),paper?'Paper':g.ids.length>1?'Combined':'Ink');
    role.type='button';role.disabled=g.ids.length>1;role.title=paper?'Use this color as printing ink':'Use this color as paper reveal';
    role.onclick=e=>{e.stopPropagation();selected=i;guideSelected=false;edit({inks:plan.inks.map((v,n)=>n+1===g.ids[0]?{...v,paper:!paper}:v)});};
    const handle=element('span','bp-block-order'+(order?' draggable':''),order?'':'—');
    if(order) {
      handle.title='Drag to change print order, or use the up and down arrow keys';
      controls.reorderHandle(list,handle,{key:key(g),name},()=>physical.map(({g})=>({key:key(g)})),(from,to,after)=>{
        const groups=plan.groups.filter(item=>key(item)!==from);
        selected=groups.findIndex(item=>key(item)===to)+Number(after);groups.splice(selected,0,g);guideSelected=false;edit({groups});
        list.querySelector(`[data-block-key="${from}"] .draggable`).focus({preventScroll:true});
      });
    }
    const side=element('span','bp-block-side');side.append(handle);
    card.append(include,swatch,copy,role,side);list.append(card);
  });
  const guide=element('div','bp-block-card guide'+(guideSelected?' active':''));
  guide.tabIndex=0;guide.setAttribute('role','button');guide.setAttribute('aria-pressed',String(guideSelected));
  const check=element('input');check.type='checkbox';check.checked=plan.settings.includeGuide!==false;
  check.setAttribute('aria-label','Include Carve and Inking Guide');check.onclick=e=>e.stopPropagation();
  check.onchange=()=>{setting('includeGuide',check.checked);list.querySelector('.guide input').focus({preventScroll:true});};
  const copy=element('span','bp-block-copy');copy.append(element('span','bp-block-name','Carve & Inking Guide'),element('span','bp-block-meta','Workshop reference · prints last'));
  guide.append(check,element('span','bp-block-swatch guide','文'),copy,element('span','bp-block-order','Guide'));
  guide.onclick=()=>{guideSelected=true;combining=picking=false;region=null;render();list.querySelector('.bp-block-card.guide').focus({preventScroll:true});};
  guide.onkeydown=e=>{if(e.target===guide && ['Enter',' '].includes(e.key)){e.preventDefault();guide.click();}};
  list.append(guide);
  if(guideSelected) {
    const {page}=pagination(layoutFor(plan),plan.settings);
    details.append(element('div','bp-inspector-name','Carve & Inking Guide'),element('p','bp-empty-note','Normal-reading proof of included inks, transfer setup, print order, and a 1-inch calibration mark.'));
    facts(details,[['Output',page.name],['Orientation',page.orientation],['Masters listed',outputEntries().length],['Print position','Last page']]);
    return;
  }
  const g=selectedGroup();
  details.append(element('div','bp-inspector-name',groupName(plan,g)));
  for (const id of g.ids) {
    const row=element('div','bp-inspector-color'), label=element('label','',`Ink ${id} `), color=element('input');
    color.type='color'; color.value=plan.inks[id-1].color;
    color.onchange=()=>edit({inks:plan.inks.map((ink,i)=>i===id-1?{...ink,color:color.value}:ink)});
    label.append(color); row.append(label,element('small','',g.ids.length>1?inkName(id):color.value)); details.append(row);
  }
  facts(details,[['Role',isPaper(g)?'Paper reveal':g.ids.length>1?'Combined ink block':'Ink block'],
    ['Print order',physical.find(e=>e.g===g)?.order??(isPaper(g)?'After ink blocks':'—')],['Image coverage',`${(100*sizeOf(g)/plan.labels.length).toFixed(1)}%`],['Source',plan.name]]);
  if (isPaper(g)) { details.append(element('p','bp-empty-note','These shapes stay unprinted. Include the optional paper mask to print a reference sheet.')); return; }
  button(details,'Review carving detail…',()=>openReview(plan,g,runWorker,changes=>{
    edit(changes); status('Carving review applied. Use Undo to restore the previous block plan.');
  }),!sizeOf(g) && !plan.reference);
  const combine=element('div','bp-block-arrange-actions');
  if(combining) combine.append(element('div','bp-block-arrange-note','Choose another ink block above to combine the two carving surfaces.'));
  if(sizeOf(g) && physical.length>1) button(combine,combining?'Cancel':'Combine…',()=>{combining=!combining;drawBlocks();});
  if (g.ids.length>1) button(combine,'Separate block',()=>updateGroups(groups=>{
    groups.splice(selected,1,...g.ids.map(id=>({ids:[id],included:g.included}))); return groups;
  }));
  details.append(combine);
}

function setting(key,value) {
  const settings={...plan.settings,[key]:value};
  try { layoutFor({...plan,settings}); edit({settings}); status('Physical layout updated.'); }
  catch(e) { status(errorMessage(e),true); }
}
function drawSettings() {
  const panel=$('layout'), out=$('output'); panel.replaceChildren(); out.replaceChildren();
  const s=plan.settings;
  panel.append(element('div','bp-inspector-section-title','Layout'));
  out.append(element('div','bp-inspector-section-title','Block Preparation'));
  const choices=(parent,label,arr,key)=>controls.choices(parent,label,arr,s[key],v=>setting(key,v));
  choices(panel,'Block Orientation',controls.orientations,'orientation');
  controls.choices(panel,'Print Size',controls.paperSizes(engine),custom?'custom':s.paperPreset,k=>{
    custom=k==='custom';
    if (!custom) setting('paperPreset',k); else drawSettings();
  },'bp-print-size-options');
  if (custom || s.paperPreset==='custom') {
    controls.customPaper(panel,s.customPaper,customPaper=>{
      if (!Object.values(customPaper).every(v=>Number.isFinite(v)&&v>=2&&v<=12)) throw new Error('Enter paper dimensions between 2 and 12 inches (50.8–304.8 mm).');
      const settings={...s,paperPreset:'custom',customPaper};
      layoutFor({...plan,settings}); custom=false; edit({settings});
    });
  }
  choices(panel,'Margins',Object.entries(engine.MARGIN_PRESETS).map(([id,m])=>[id,m.name]),'marginPreset');
  choices(out,'Transfer',controls.transfers,'method');
  choices(out,'Output sheet',controls.sheets,'sheet');
  const layout=layoutFor(plan), pg=pagination(layout,s);
  const included=outputEntries(), withGuide=s.includeGuide!==false, count=pg.count*included.length+Number(withGuide);
  const dims=r=>`${+r.width.toFixed(2)} × ${+r.height.toFixed(2)} in`;
  const summary=element('div','bp-output-plan');
  summary.append(element('strong','',`Block ${dims(layout.block)} · Paper ${dims(layout.paper)} · Image ${dims(layout.image)}`),
    element('p','',count?`Printer sheets: ${count} ${pg.page.name} ${pg.page.orientation} page${count===1?'':'s'}${withGuide?' · guide prints last':''}. Actual Size / 100%.`:'No sheets included. Select at least one item in the block list.'));
  if(included.length) summary.append(element('p','',pg.count>1?`Each master spans ${pg.count} sheets with ½-inch overlap; it is never reduced.`:'Each master fits on one printer sheet without scaling.'),
    element('p','',`${s.method==='carbon'?'Carbon: transfer the mirrored sheet directly.':'Hanshita: paste the right-reading sheet face down.'} Black on ink sheets: ${s.master==='away'?'carve away':'keep raised'}.`));
  out.append(summary);
  const density=Math.round(Math.min(plan.width/layout.image.width,plan.height/layout.image.height));
  if (density<200) out.append(element('p','hint',`Source detail: ${density} pixels per inch at this size. A smaller print will give cleaner edges.`));
  $('print-plan').disabled=!count;
}

const PAGE_GAP=.18;
function sizePreview(zoom) {
  if(!plan) return;
  const stage=$('stage'),style=getComputedStyle(stage),layout=layoutFor(plan);
  let {width,height}=layout.block;
  if(guideSelected||view!=='proof') {
    const pg=pagination(layout,plan.settings), pages=guideSelected?1:pg.count;
    width=pg.page.width;height=pg.page.height*pages+(pages-1)*PAGE_GAP;
    $('master').style.gap=`${100*PAGE_GAP/height}%`;
  } else $('master').style.gap='';
  const fit=Math.max(80,Math.min(stage.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight),
    (stage.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom))*width/height));
  for(const el of [$('master'),$('preview-content')]) {
    el.style.width=`${fit*zoom}px`;el.style.height=`${fit*zoom*height/width}px`;
  }
  $('zoom-value').textContent=`${Math.round(zoom*100)}%`;
  $('zoom-out').disabled=zoom<=.2;$('zoom-in').disabled=zoom>=5;
}
function pickShape(clientX,clientY) {
  if(!picking || guideSelected || view!=='proof') return;
  const art=$('art'), point=new DOMPoint(clientX,clientY).matrixTransform(art.getScreenCTM().inverse());
  const x=Math.floor((point.x-art.x.baseVal.value)*plan.width/art.width.baseVal.value);
  const y=Math.floor((point.y-art.y.baseVal.value)*plan.height/art.height.baseVal.value);
  if(x<0 || x>=plan.width || y<0 || y>=plan.height) return;
  region=regionAt(plan.labels,plan.width,y*plan.width+x);drawPreview();
}
function drawPreview() {
  const g=selectedGroup(), master=$('master');
  const layout=layoutFor(plan),pg=pagination(layout,plan.settings),included=outputEntries();
  const proof=guideSelected||view==='proof';
  const surface=isPaper(g)?'keep':view;
  const mode=proof?(picking?'proof':'guide-proof'):surface;
  const ids=proof?included.filter(e=>!e.paper).flatMap(e=>e.g.ids):g.ids;
  const key=`${mode}:${ids.join(',')}`;
  if (!cached || cached.labels!==plan.labels || cached.inks!==plan.inks || cached.key!==key || cached.region!==region) {
    const canvas=raster(plan,ids,mode);
    if (region && view==='proof') {
      const ctx=canvas.getContext('2d'), im=ctx.getImageData(0,0,canvas.width,canvas.height);
      for (const i of region) {
        const j=i*4;
        for (let k=0;k<3;k++) im.data[j+k]=(im.data[j+k]+(k===0?255:95))/2;
      }
      ctx.putImageData(im,0,0);
    }
    cached={labels:plan.labels,inks:plan.inks,key,region,url:canvas.toDataURL()};
  }
  if(guideSelected) master.innerHTML=sheetSvg(guideSheet(plan,included,layout,pg),cached.url);
  else if(view==='proof') master.innerHTML=previewSvg(layout,plan.settings.method,view,cached.url,guides,undefined,plan.paperColor);
  else {
    const entry={g,order:blocks().find(e=>e.g===g)?.order??'—',paper:isPaper(g)};
    const svg=previewSvg(layout,plan.settings.method,surface,cached.url,guides,pg.bounds);
    const src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    master.innerHTML=transferSheets(plan,entry,pg).map(sheet=>sheetSvg(sheet,src)).join('');
  }
  sizePreview(viewport.zoom);
  master.classList.toggle('editable',picking);
  if(!guideSelected && view==='proof') master.querySelector('svg').setAttribute('aria-label',picking?'Full design for reassignment':'Physical proof of included inks');
  $('reassign').hidden=guideSelected||view!=='proof';$('reassign').setAttribute('aria-pressed',String(picking));
  $('reassign').textContent=picking?'Cancel reassignment':'Reassign shape…';
  $('target-label').hidden=$('move').hidden=!region;
  if (region) {
    const id=plan.labels[region[0]];
    $('region-info').textContent=`${inkName(id)} · ${region.length.toLocaleString()} connected pixels`;
    $('target').replaceChildren();
    for (let i=0;i<=plan.inks.length;i++) if (i!==id) option($('target'),i,inkName(i));
  } else $('region-info').textContent=guideSelected?'Workshop reference · prints last.':view==='proof'?(picking?'Full design · tap a shape to reassign it.':'Included inks · drag to pan, scroll or pinch to zoom.'):
    isPaper(g)?'Black shows the unprinted paper mask.':view==='away'?'Black shows what to carve away.':'Black artwork stays raised. Kento lines are registration guides.';
  document.querySelectorAll('[data-view]').forEach(b=>{const active=!guideSelected && b.dataset.view===(proof?'proof':surface);
    b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));b.disabled=guideSelected||(isPaper(g)&&b.dataset.view==='away');});
  $('guides').disabled=guideSelected;
  $('guides').classList.toggle('active',guides);
  $('guides').setAttribute('aria-pressed',String(guides));
}
function render() {
  $('empty').hidden=true; $('preview-content').hidden=$('edit-bar').hidden=false; $('project-save').disabled=false;
  $('prepare-again').hidden=false;$('plan-name').textContent=plan.name;
  drawBlocks(); drawSettings(); drawPreview();
  $('undo').disabled=!past.length; $('redo').disabled=!future.length;
}

const supportsGuides=detail=>detail==='interpret' || detail==='directional';
function framing() {
  const detail=$('carving-detail').value;
  return {...frame.state(),budget:Number($('budget').value),smooth:$('smooth').checked,detail,
    ...(detail==='interpret'?{recipe:'photo'}:{}),...(supportsGuides(detail)?{hints:[...hints]}:{})};
}
function prepControls() {
  const detail=$('carving-detail').value, guided=supportsGuides(detail);
  $('brush-tools').hidden=!guided;
  $('guide-hint').textContent=detail==='directional'?
    'Keep favors cuts along nearby highlights. Quiet leaves the brushed area uncut.':'Brush the cropped photo to keep or quiet detail. Turn the brush off to frame the photo again.';
  $('approach-hint').textContent=detail==='directional'?
    'Broad ink shapes with paper cuts that follow highlights. More inks divide the shapes without adding more cuts.':
    'Inks are sampled from the cropped photo. Unprinted paper does not need a block.';
  $('smooth-label').hidden=$('carving-detail').value!=='pixel';
  $('ink-proof').hidden=$('study-description').hidden=$('study-swatches').hidden=!prepared;
  $('generate').hidden=!!prepared;
  const brush=guided && $('guide-tool').value!=='none';
  $('source-preview').classList.toggle('brush',brush);
  $('crop-box').hidden=$('frame-tools').hidden=brush;
  $('undo-guide').disabled=!hints.length;
  updatePrepActions();
}
function invalidateStudy() {
  if(prepared) {
    $('prepare-note').textContent='Settings changed. Preview again to see the new ink shapes.';
  }
  prepared=null; prepControls();
}
function drawSource(reframe=false) {
  const canvas=$('source-preview');
  if(!$('crop-box').hidden) {
    if(reframe) renderFrame(canvas,bitmap,frame.state(),740,true);
    return;
  }
  if(reframe) {
    renderFrame(framedPreview,bitmap,frame.state(),740);
    canvas.width=framedPreview.width;canvas.height=framedPreview.height;
  }
  const ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(framedPreview,0,0);
  const theme=getComputedStyle(document.body);
  ctx.lineCap=ctx.lineJoin='round';ctx.lineWidth=brushDiameter(canvas.width,canvas.height);
  ctx.globalAlpha=.54;
  for(const s of drawing?[...hints,drawing]:hints) {
    ctx.strokeStyle=theme.getPropertyValue(s.tool==='keep'?'--accent':'--cp-link').trim();
    ctx.beginPath(); const [x,y]=s.points[0];ctx.moveTo(x*canvas.width,y*canvas.height);
    for(const [px,py] of s.points) ctx.lineTo(px*canvas.width,py*canvas.height);
    if(s.points.length===1) ctx.lineTo(x*canvas.width+.01,y*canvas.height);
    ctx.stroke();
  }
  ctx.globalAlpha=1;
}
function guidePoint(event) {
  const r=$('source-preview').getBoundingClientRect();
  return [Math.max(0,Math.min(1,(event.clientX-r.left)/r.width)),Math.max(0,Math.min(1,(event.clientY-r.top)/r.height))];
}
const guideCanvas=$('source-preview');
const brushDiameter=(w,h)=>.052*Math.max(w,h);
new ResizeObserver(([{contentRect:{width,height}}])=>{
  if(!width || !height) return;
  const radius=Math.max(1,brushDiameter(width,height)/2),center=Math.ceil(radius)+2;
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${2*center}" height="${2*center}"><g fill="none" transform="translate(${center} ${center})"><circle r="${radius}" stroke="black" stroke-width="3"/><circle r="${radius}" stroke="white"/></g></svg>`;
  guideCanvas.style.setProperty('--guide-cursor',`url("data:image/svg+xml,${encodeURIComponent(svg)}") ${center} ${center}, pointer`);
}).observe(guideCanvas);
guideCanvas.onpointerdown=e=>{
  const tool=$('guide-tool').value;
  if(busy || drawing || e.button!==0 || !e.isPrimary || !supportsGuides($('carving-detail').value) || tool==='none') return;
  if(hints.length>=MAX_HINTS) { $('prepare-note').textContent=`Use Undo last guide before adding more than ${MAX_HINTS} guides.`; return; }
  guideCanvas.setPointerCapture(e.pointerId);drawing={tool,points:[guidePoint(e)]};drawSource();
};
guideCanvas.onpointermove=e=>{
  if(!drawing || !guideCanvas.hasPointerCapture(e.pointerId)) return;
  const pt=guidePoint(e),last=drawing.points.at(-1);
  if(Math.hypot(pt[0]-last[0],pt[1]-last[1])<.004) return;
  if(drawing.points.length>=MAX_HINT_POINTS) drawing.points=drawing.points.filter((_,i)=>i%2===0);
  drawing.points.push(pt);drawSource();
};
guideCanvas.onpointerup=e=>{
  if(!drawing || !guideCanvas.hasPointerCapture(e.pointerId)) return;
  hints.push(drawing);drawing=null;guideCanvas.releasePointerCapture(e.pointerId);invalidateStudy();drawSource();
};
guideCanvas.onlostpointercapture=()=>{ if(drawing) { drawing=null;drawSource(); } };
$('undo-guide').onclick=()=>{ hints.pop();invalidateStudy();drawSource(); };
function changePrepView(invalidate) {
  const cropped=$('crop-box').hidden;
  if(invalidate) invalidateStudy(); else prepControls();
  if(cropped!==$('crop-box').hidden) drawSource(true);
}
$('guide-tool').onchange=()=>changePrepView(false);
$('budget').onchange=()=>{ explicitBudget=true;invalidateStudy(); };
$('smooth').onchange=invalidateStudy;

function drawStudy(canvas,model) {
  const original=raster(model,[],'proof'),scale=Math.min(1,640/Math.max(model.width,model.height));
  canvas.width=Math.max(1,Math.round(model.width*scale));canvas.height=Math.max(1,Math.round(model.height*scale));
  const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';
  ctx.drawImage(original,0,0,canvas.width,canvas.height);
  original.width=original.height=0;
}
function showStudy(next) {
  drawStudy($('ink-study'),next);
  const used=new Uint8Array(next.inks.length+1);for(const label of next.labels) used[label]=1;
  const count=used.subarray(1).reduce((sum,n)=>sum+n,0);
  $('study-description').textContent=`${count} of ${next.framing.budget} inks used`;
  $('study-swatches').replaceChildren();
  for(const [i,{color}] of next.inks.entries()) {
    if(!used[i+1]) continue;
    const dot=element('span','bp-block-swatch study-ink');dot.style.background=color;dot.title=color;$('study-swatches').append(dot);
  }
  $('prepare-note').textContent=!count?'This preview is all paper. Try a different method or settings to get ink shapes.':
    plan && next.source!==plan.source?'Use this plan to replace the open photograph, or cancel to keep your current plan.':
    'Use these ink shapes for the block plan, or change the settings and preview again.';
  prepared=next;prepControls();
}
async function prepare(blob,name,f) {
  checkPhoto(blob); const decoded=await createImageBitmap(blob);
  bitmap?.close(); bitmap=decoded; source=blob; sourceName=name;
  $('source-name').textContent=`${name} · ${bitmap.width} × ${bitmap.height} px`;
  frame.load(bitmap,f);
  explicitBudget=blob===plan?.source;
  $('budget').value=f.budget; $('smooth').checked=f.smooth;
  $('carving-detail').value=f.detail??'pixel'; $('guide-tool').value='none';
  prepared=drawing=null;hints=[...(f.hints??[])];prepControls();
  $('prepare-note').textContent=blob===plan?.source?'Preview the original photo at the current print size. Your edits stay unchanged until you use a new plan.':plan?'Previewing leaves your open plan untouched. Save your current plan file before accepting a new one to keep both.':
    'Preview the ink shapes before creating a block plan.';
  drawSource(true); $('prepare').showModal();
  $('prepare').querySelector('.prep-grid').scrollTop=0;
}
function runWorker(message,transfers=[]) {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./worker.js',import.meta.url),{type:'module'});
    worker.onerror=e=>{ worker.terminate(); reject(new Error(e.message||'Image worker could not start.')); };
    worker.onmessage=({data})=>{ worker.terminate(); data.error?reject(new Error(data.error)):resolve(data); };
    worker.postMessage(message,transfers);
  });
}
async function generate() {
  const f=framing(), canvas=element('canvas'); renderFrame(canvas,bitmap,f,MAX_EDGE);
  const reprocess=source===plan?.source, settings=reprocess?plan.settings:{...defaults};
  const size=layoutFor({settings,width:canvas.width,height:canvas.height}).image;
  $('prepare-note').textContent=f.detail==='interpret'?'Composing light, middle and dark masses, then cutting ink shapes…':
    f.detail==='directional'?'Separating broad ink shapes and carving directional highlights…':
    f.detail==='pixel'?'Separating colors locally…':'Grouping neighboring shapes, then choosing inks…';
  const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
  const result=await runWorker({kind:'propose',rgba:image.data,width:image.width,height:image.height,
    mm:{width:size.width*25.4,height:size.height*25.4},...f},[image.data.buffer]);
  const inks=result.colors.map(color=>({color,paper:false}));
  const groups=inks.map((_,i)=>({ids:[i+1],included:true})).sort((a,b)=>
    engine.colorLuminance(inks[b.ids[0]-1].color)-engine.colorLuminance(inks[a.ids[0]-1].color));
  const next={version:PLAN_VERSION,name:sourceName,source,framing:f,width:result.width,height:result.height,labels:result.labels,
    inks,groups,settings,reference:result.reference,paperColor:result.paperColor};
  showStudy(next);
}
function acceptProposal(next) {
  const reprocess=source===plan?.source;
  $('prepare').close();
  if (reprocess) { selected=0; guideSelected=false; view='proof'; edit(next); } else setPlan(next,true);
  status(`Local proposal ready · ${next.width} × ${next.height} px. Select a block to review its carving surface.`);
}

$('import').onclick=$('start').onclick=()=>$('photo-file').click();
$('prepare-again').onclick=()=>task(()=>prepare(plan.source,plan.name,plan.framing),'Opening photograph…');
$('print-plan').onclick=()=>task(async()=>{
  const action=$('print-plan');
  action.disabled=true;action.textContent='Preparing sheets…';
  releasePrint();
  try {
    const job=await preparePrint(plan,outputEntries(),status);printJob=job;
    await Promise.all([...new Set(job.pages.map(p=>p.src))].map(src=>{const img=new Image();img.src=src;return img.decode();}));
    $('print-sheets').innerHTML=job.pages.map(({sheet,src})=>sheetSvg(sheet,src)).join('');
    $('print-size').textContent=`@page {size:${job.page.name==='A4'?'A4':'letter'} ${job.page.orientation};margin:0}
      @media print {#print-sheets > svg {width:${job.page.width}in;height:${job.page.height}in}}`;
    document.body.classList.add('printing-plan');
    status('Opening print dialog. Choose a printer or Save as PDF at Actual Size / 100%.');
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    window.addEventListener('afterprint',finishPrint,{once:true});
    window.print();
  } catch(error) {
    releasePrint();throw error;
  } finally {
    action.disabled=false;action.textContent='Print Block Plan';
  }
});
function releasePrint() {
  window.removeEventListener('afterprint',finishPrint);
  document.body.classList.remove('printing-plan');
  $('print-sheets').replaceChildren();$('print-size').textContent='';
  printJob?.release();printJob=null;
}
function finishPrint() {
  // Like Mokuri Studio, retain sheets on iOS, which can fire afterprint before spooling finishes.
  if (!/iPad|iPhone|iPod/.test(navigator.userAgent) && !(navigator.platform==='MacIntel' && navigator.maxTouchPoints>1))
    releasePrint();
  status('Print dialog closed.');
}
$('photo-file').onchange=e=>{ const file=e.target.files[0]; e.target.value=''; if (file) task(()=>prepare(file,file.name,originalFraming),'Opening photograph…'); };
$('project-open').onclick=()=>$('plan-file').click();
$('plan-file').onchange=e=>{
  const file=e.target.files[0]; e.target.value='';
  if (file) task(async()=>{
    const next=await unpack(file);
    if (plan && !confirm('Replace the current workbench with this saved plan?')) return;
    setPlan(next,true); status('Plan reopened with its original photograph and block assignments.');
  });
};
$('project-save').onclick=()=>task(async()=>{ download(await pack(plan),`${stem()}.p2b`); status('Portable plan saved, including the original photo.'); });
$('prepare').addEventListener('cancel',e=>{ if (busy) e.preventDefault(); });
$('prepare').addEventListener('close',()=>{ bitmap?.close();frame.release();bitmap=null; source=null;prepared=drawing=null;hints=[]; });
$('carving-detail').onchange=()=>{
  if(!explicitBudget) $('budget').value=$('carving-detail').value==='directional'?3:originalFraming.budget;
  changePrepView(true);
};
$('generate').onclick=()=>task(generate,'Preparing ink preview…');
$('use-plan').onclick=()=>task(()=>acceptProposal(prepared));
$('move').onclick=()=>{
  if (!region) return;
  const id=Number($('target').value), labels=plan.labels.slice();
  for (const i of region) labels[i]=id;
  edit({labels}); status(`Moved one connected shape to ${inkName(id)}.`);
};
$('reassign').onclick=()=>{picking=!picking;region=null;drawPreview();};
$('undo').onclick=()=>undo(); $('redo').onclick=()=>undo(true);
for (const b of document.querySelectorAll('[data-view]')) b.onclick=()=>{
  if (!plan || guideSelected) return; setView(b.dataset.view); drawSettings();drawPreview();
};
$('guides').onclick=()=>{ if (plan) { guides=!guides; drawPreview(); } };
for(const [id,delta] of [['zoom-in',.2],['zoom-out',-.2],['fit',0]])
  $(id).onclick=()=>{if(plan) delta?viewport.zoomBy(delta):viewport.fit();};
document.addEventListener('keydown',e=>{
  if(!plan || busy || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea')) return;
  if(e.key==='Escape' && (picking||combining)){region=null;picking=combining=false;render();}
  const action={'+':'zoom-in','=':'zoom-in','-':'zoom-out','0':'fit'}[e.key];
  if(action){e.preventDefault();$(action).click();}
});
await task(async()=>{
  plan=await restore();
  if (plan) { render(); $('save-state').textContent='Saved on this device'; status('Restored your last photo block plan.'); }
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(e=>status(`Offline installation failed: ${errorMessage(e)}`,true));
}
