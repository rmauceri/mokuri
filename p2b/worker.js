import { propose } from './regions.js';
import { reviewBlock } from './carving.js';
import { separate } from './separation.js';
import { interpret } from './interpret.js';
import { directionalCut } from './directional.js';
self.onmessage = ({data}) => {
  try {
    if (data.kind==='review') {
      const r=reviewBlock(data.labels,data.width,data.height,data.ids,data.mm,data.area,data.minWidth,data.protectedPixels);
      self.postMessage(r,[r.flags.buffer,r.candidates.buffer]);
    } else if (data.kind==='propose') {
      const method=data.detail==='interpret'?interpret:data.detail==='directional'?directionalCut:null;
      const r=method ? method(data.rgba,data.width,data.height,data.mm,data.hints,data.budget)
        : propose(data.rgba,data.width,data.height,data.budget,data.detail,data.mm,data.smooth);
      self.postMessage(r,r.reference?[r.labels.buffer,r.reference.buffer]:[r.labels.buffer]);
    } else if (data.kind===undefined && data.detail===undefined && data.mm===undefined) {
      // An already-open first-release form requests pixel separation without a print scale.
      const r=separate(data.rgba,data.width,data.height,data.budget,data.smooth);
      self.postMessage(r,[r.labels.buffer]);
    } else throw new Error('Unknown photo processing request. Reopen Photo to Blocks and try again.');
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
