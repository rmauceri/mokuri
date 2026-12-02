import { pixels, PAPER } from './separation.js';
import '../assets/palette-catalog.js';
import { makeInkNamer } from './study-inks.js';

const engine = globalThis.MokuriBlockPlan;
const controls = globalThis.MokuriBlockControls;
export const defaults = { paperPreset:'8x10', customPaper:{ widthIn:8, heightIn:10 },
  marginPreset:'standard', orientation:'auto', method:'hanshita', sheet:'letter', includeGuide:true };

export function blockOrientation(p) {
  return p.settings.orientation === 'auto'
    ? (p.width > p.height ? 'landscape' : 'portrait') : p.settings.orientation;
}

export function layoutFor(p) {
  const orientation = blockOrientation(p);
  const {paperPreset,customPaper,marginPreset}=p.settings;
  return engine.makeLayout({ paperPreset,customPaper,marginPreset, sourceWidth:p.width, sourceHeight:p.height,
    placementMode:'margin', blockOrientation:orientation, paperOrientation:orientation });
}

export function pagination(layout, settings) {
  const bounds = engine.getMasterBounds({layout}, settings.method, 0);
  const page = controls.pages(settings.sheet).find(s => s.orientation === layout.orientation);
  const columns = controls.slices(bounds.width, page.width-2*controls.inset);
  const rows = controls.slices(bounds.height, page.height-2*controls.inset);
  return { page, bounds, columns, rows, count:rows.length*columns.length };
}

export function raster(p, ids, view) {
  const canvas = document.createElement('canvas');
  canvas.width = p.width; canvas.height = p.height;
  canvas.getContext('2d').putImageData(new ImageData(pixels(p,ids,view), p.width,p.height),0,0);
  return canvas;
}

export function previewSvg(layout, method, view, url, guides, cropped, paperColor=PAPER) {
  // The photo reads as the finished print. A face-down sheet reads the same;
  // carbon is applied directly to the reversed block face.
  const proof = view === 'proof';
  const carbon = !proof && method === 'carbon';
  const place = r => carbon ? r : engine.mirrorRect(r,layout.block.width);
  const art = place(layout.image), paper = place(layout.paper);
  const box = cropped || { x:0,y:0,...layout.block };
  const rect = r => `x="${r.x}" y="${r.y}" width="${r.width}" height="${r.height}"`;
  const reflect = x => `translate(${x} 0) scale(-1 1)`;
  const outlines = !guides ? '' : proof
    ? `<rect ${rect(paper)} fill="none" stroke="#8b806e" stroke-width=".012" stroke-dasharray=".07 .05" pointer-events="none"/>`
    : engine.guideGeometrySvg({layout},paper,art);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}in" height="${box.height}in" viewBox="${box.x} ${box.y} ${box.width} ${box.height}">
    <rect ${rect(box)} fill="${proof && guides ? '#e5d8c1' : 'white'}"/>
    ${proof ? `<rect ${rect(paper)} fill="${paperColor}"/>` : ''}
    <image id="art" ${rect(art)} href="${url}" preserveAspectRatio="none" ${carbon ? `transform="${reflect(2*art.x+art.width)}"` : ''}/>
    ${outlines}
    ${!proof || guides ? `<g pointer-events="none" ${carbon ? '' : `transform="${reflect(layout.block.width)}"`}>${engine.physicalKentoSvg(layout)}</g>` : ''}
  </svg>`;
}

export const inkColorName=makeInkNamer(globalThis.MokuriColorNames.names);
export function groupName(p,g) {
  return g.ids.map(id => inkColorName(p.inks[id-1].color)).join(' + ');
}

const n = x => Number(x.toFixed(4));
const text=(x,y,size,value)=>({type:'text',x,y,size,value});
const line=(x,y,x2,y2)=>({type:'line',x,y,x2,y2});
const image=(x,y,w,h,clip)=>({type:'image',x,y,w,h,clip});
const box=(x,y,w,h,color)=>({type:'box',x,y,w,h,color});
const esc=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
// Page coordinates are printer points measured from the top left. The preview,
// native print and PDF all consume this same description, including the clip.
export function transferSheets(p,entry,pg) {
  const {page,bounds,columns,rows,count}=pg, w=page.width*72,h=page.height*72;
  const label=entry.paper?'Paper guide':`Block ${entry.order}`;
  const surface=entry.paper?'Paper mask':p.settings.master==='away'?'Carve away':'Block surface';
  return rows.flatMap((r,ri)=>columns.map((c,ci)=>{
    const cw=c.size*72,ch=r.size*72,x=(w-cw)/2,y=(h-ch)/2;
    const title=`${label}: ${groupName(p,entry.g)} | ${surface} | Sheet ${ri*columns.length+ci+1} of ${count}`;
    const ops=[image(x-c.offset*72,y-r.offset*72,bounds.width*72,bounds.height*72,[x,y,cw,ch]),
      text(12,h-3,6,`${title} | row ${ri+1}/${rows.length}, column ${ci+1}/${columns.length} | ${count>1?'Overlap 0.5 in | ':''}100%`)];
    const tick=controls.overlap*36;
    for (const mark of [...(ci?[x+tick]:[]),...(ci<columns.length-1?[x+cw-tick]:[])])
      ops.push(line(mark,y,mark,y-6),line(mark,y+ch,mark,y+ch+6));
    for (const mark of [...(ri?[y+tick]:[]),...(ri<rows.length-1?[y+ch-tick]:[])])
      ops.push(line(x,mark,x-6,mark),line(x+cw,mark,x+cw+6,mark));
    return {w,h,title,ops};
  }));
}

export function guideSheet(p,groups,layout,pg) {
  const w=pg.page.width*72,h=pg.page.height*72,{paper,image:art}=layout;
  const factor=Math.min((w-72)/paper.width,(h-275)/paper.height);
  const left=(w-paper.width*factor)/2,top=70,title='Carve & Inking Guide';
  const ops=[text(36,35,18,`Photo to Blocks | ${title}`),
    text(36,53,10,`${p.name.slice(0,50)} | Physical Proof: included inks on paper`),
    box(left,top,paper.width*factor,paper.height*factor,p.paperColor??PAPER),
    image(left+(paper.x+paper.width-art.x-art.width)*factor,top+(art.y-paper.y)*factor,art.width*factor,art.height*factor),
    text(36,h-185,10,`Image ${n(art.width)} x ${n(art.height)} in | Paper ${n(paper.width)} x ${n(paper.height)} in | Stock ${layout.block.width} x ${layout.block.height} in`),
    text(36,h-170,10,p.settings.method==='carbon'?'Carbon / Graphite: transfer directly in the mirrored orientation shown.':'Hanshita: paste printed face down. Do not mirror again.'),
    text(36,h-155,10,`Black = ${p.settings.master==='away'?'carve away':'raised surface'} on ink sheets; kento are registration marks. ${pg.count} sheet(s) per master.`)];
  groups.forEach(({g,order,paper:mask},i)=>{
    const y=h-137+i*13;let x=36;
    for (const id of g.ids) {ops.push(box(x,y-9,10,9,p.inks[id-1].color));x+=12;}
    const name=g.ids.length>1?`${g.ids.length} inks (ink selectively)`:groupName(p,g);
    ops.push(text(x+4,y,9,`${mask?'Paper guide':order+'.'} ${name}  ${g.ids.map(id=>p.inks[id-1].color).join(' / ')}${mask?' - unprinted':''}`));
  });
  ops.push(line(36,h-25,108,h-25),line(36,h-29,36,h-21),line(108,h-29,108,h-21),
    text(117,h-22,9,'1 inch | Print Actual Size / 100%. Check scale before transfer.'));
  return {w,h,title,ops};
}

export function sheetSvg({w,h,title,ops},src) {
  const content=ops.map(op=>{
    const {x,y}=op;
    if(op.type==='text') return `<text x="${x}" y="${y}" font-family="Helvetica,Arial,sans-serif" font-size="${op.size}">${esc(op.value)}</text>`;
    if(op.type==='line') return `<line x1="${x}" y1="${y}" x2="${op.x2}" y2="${op.y2}" stroke="black" stroke-width=".5"/>`;
    if(op.type==='box') return `<rect x="${x}" y="${y}" width="${op.w}" height="${op.h}" fill="${op.color}"/>`;
    if(!op.clip) return `<image x="${x}" y="${y}" width="${op.w}" height="${op.h}" preserveAspectRatio="none" href="${esc(src)}"/>`;
    const [cx,cy,cw,ch]=op.clip;
    return `<svg x="${cx}" y="${cy}" width="${cw}" height="${ch}" overflow="hidden"><image x="${x-cx}" y="${y-cy}" width="${op.w}" height="${op.h}" preserveAspectRatio="none" href="${esc(src)}"/></svg>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${esc(title)}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="white"/>${content}</svg>`;
}
async function svgRaster(svg,w,h) {
  const url = URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(w*300); canvas.height = Math.ceil(h*300);
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  } finally { URL.revokeObjectURL(url); }
}

export async function preparePrint(p, groups, progress) {
  const includeGuide=p.settings.includeGuide!==false;
  if (!groups.length && !includeGuide) throw new Error('Include a block sheet or the guide.');
  const layout=layoutFor(p), pg=pagination(layout,p.settings), {bounds}=pg;
  const pages=[], urls=[];
  const release=()=>urls.splice(0).forEach(url=>URL.revokeObjectURL(url));
  async function add(canvas,sheets) {
    try {
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      if (!blob) throw new Error('Could not prepare the print preview image.');
      const src=URL.createObjectURL(blob); urls.push(src);
      for (const sheet of sheets) {
        pages.push({sheet,src});
      }
    } finally { canvas.width=canvas.height=0; }
  }
  try {
    for (const entry of groups) {
      const surface=entry.paper?'keep':p.settings.master??'keep';
      progress(`Preparing ${entry.paper?'paper guide':'block '+entry.order}: ${groupName(p,entry.g)}…`);
      const source=raster(p,entry.g.ids,surface).toDataURL();
      const svg=previewSvg(layout,p.settings.method,surface,source,true,bounds);
      await add(await svgRaster(svg,bounds.width,bounds.height),transferSheets(p,entry,pg));
    }
    if (includeGuide) {
      progress('Preparing the guide Physical Proof…');
      await add(raster(p,groups.filter(e=>!e.paper).flatMap(e=>e.g.ids),'guide-proof'),[guideSheet(p,groups,layout,pg)]);
    }
    return {pages,page:pg.page,release};
  } catch (error) {
    release(); throw error;
  }
}
