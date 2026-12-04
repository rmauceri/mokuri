import assert from 'node:assert/strict';
import { directionalCut } from '../p2b/directional.js';
import { pixels } from '../p2b/separation.js';

const w=240,h=160,mm={width:60,height:40},rgba=new Uint8ClampedArray(w*h*4);
for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
  const ramp=Math.round(36*y/h);
  const v=x<40?[15+ramp,30+ramp,29+ramp]:x<80?[79+ramp,112+ramp,89+ramp]:
    x<176?[162+ramp,52+ramp,99+ramp]:[209+ramp,209+ramp,208+ramp];
  if(x>=92 && x<=164 && Math.abs(y-80-(x-128)*.35)<2) for(let c=0;c<3;c++) v[c]+=52;
  rgba.set([...v,255],4*(y*w+x));
}
const run=(budget,hints=[])=>directionalCut(rgba,w,h,mm,hints,budget);
const three=run(3),six=run(6);
assert.equal(three.colors.length,3);assert.equal(six.colors.length,6);
assert.deepEqual(three.labels.map(id=>Number(!id)),six.labels.map(id=>Number(!id)));
const quiet=run(3,[{tool:'quiet',points:[[92/w,67/h],[164/w,93/h]]}]);
const cuts=[];
for(let p=0;p<w*h;p++) if(!three.labels[p] && quiet.labels[p]) cuts.push(p);
assert.ok(cuts.length>20,'the bright ridge must become a real paper cut, suppressed by Quiet');
assert.ok(cuts.every(p=>Math.abs((p/w|0)-80-(p%w-128)*.35)<5),'the cut follows the ridge, not uniform hatching');
const model={...three,inks:three.colors.map(color=>({color,paper:false}))};
for(let id=1;id<=three.colors.length;id++) {
  const keep=pixels(model,[id],'keep');
  assert.ok(cuts.every(p=>keep[4*p]===255),'no ink transfer keeps the gouge raised');
}
for(const budget of [1,2,4,5,7,8]) {
  const result=run(budget),used=new Set(result.labels);used.delete(0);
  assert.ok(used.size>0 && used.size<=budget);
  assert.equal(used.size,result.colors.length);
  assert.ok(result.reference.every(v=>v<=result.colors.length));
}
assert.deepEqual(run(3),three);
assert.throws(()=>directionalCut(new Uint8Array(8),2,1,mm),/transparent/);
const cutout=directionalCut(Uint8Array.from([20,70,90,255,255,0,0,0]),2,1,mm,[],8);
assert.deepEqual([...cutout.labels],[1,0]);assert.deepEqual(cutout.colors,['#14465a']);
console.log('Directional Cut: budgets, evidence-led paper cuts, block polarity, guide behavior and alpha passed.');
