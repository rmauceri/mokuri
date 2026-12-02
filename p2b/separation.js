// Label zero is reserved for unprinted paper. Every other pixel belongs to exactly one ink.
export const PAPER = '#faf6ee';
export const MAX_EDGE = 3000;
export const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const hex = channels => '#' + channels.map(c => Math.round(c).toString(16).padStart(2, '0')).join('');
const distance = (a, b) => 2*(a[0]-b[0])**2 + 3*(a[1]-b[1])**2 + (a[2]-b[2])**2;

export function separate(data, width, height, budget, smooth) {
  if (!Number.isInteger(budget) || budget < 1 || budget > 8 ||
      data.length !== width * height * 4 || width > MAX_EDGE || height > MAX_EDGE) {
    throw new Error('Invalid separation size or ink budget.');
  }
  const hist = new Uint32Array(32768);
  const sums = new Float64Array(32768 * 3);
  const keyAt = new Uint16Array(width * height);
  const base = rgb(PAPER);
  for (let p = 0; p < keyAt.length; p++) {
    const i = p*4, a = data[i+3]/255;
    if (!a) continue;
    const r = Math.round(data[i]*a + base[0]*(1-a));
    const g = Math.round(data[i+1]*a + base[1]*(1-a));
    const b = Math.round(data[i+2]*a + base[2]*(1-a));
    const key = ((r>>3)<<10) | ((g>>3)<<5) | (b>>3);
    keyAt[p] = key; hist[key]++;
    sums[key*3] += r; sums[key*3+1] += g; sums[key*3+2] += b;
  }
  const bins = [];
  for (let i = 0; i < hist.length; i++) if (hist[i]) {
    bins.push({ key:i, n:hist[i], color:[0,1,2].map(k => sums[i*3+k]/hist[i]) });
  }
  if (!bins.length) throw new Error('This image is fully transparent.');
  // Deterministic weighted farthest-point seeds keep small, distinct colors in contention.
  const centers = [bins.reduce((a,b) => a.n >= b.n ? a : b).color];
  const nearest = new Float64Array(bins.length).fill(Infinity);
  while (centers.length < Math.min(budget, bins.length)) {
    let best = 0, score = -1;
    bins.forEach((bin, i) => {
      nearest[i] = Math.min(nearest[i], distance(bin.color, centers[centers.length-1]));
      const weight = nearest[i]*Math.sqrt(bin.n);
      if (weight > score) { best = i; score = weight; }
    });
    centers.push(bins[best].color);
  }
  const lookup = new Uint8Array(hist.length);
  for (let pass = 0; pass < 12; pass++) {
    const totals = centers.map(() => [0,0,0,0]);
    let changed = false;
    for (const bin of bins) {
      let ix = 0, min = Infinity;
      centers.forEach((c,j) => {
        const d = distance(c, bin.color);
        if (d < min) { ix = j; min = d; }
      });
      changed ||= lookup[bin.key] !== ix+1;
      lookup[bin.key] = ix+1;
      const sum = totals[ix]; sum[3] += bin.n;
      for (let c = 0; c < 3; c++) sum[c] += bin.color[c]*bin.n;
    }
    totals.forEach((sum,i) => { if (sum[3]) centers[i] = sum.slice(0,3).map(n => n/sum[3]); });
    if (!changed) break;
  }
  let labels = Uint8Array.from(keyAt, (key, i) => data[i*4+3] ? lookup[key] : 0);
  if (smooth) {
    const cleaned = labels.slice();
    const counts = new Uint8Array(centers.length+1);
    for (let y = 1; y < height-1; y++) for (let x = 1; x < width-1; x++) {
      const p = y*width+x;
      if (!labels[p]) continue;
      counts.fill(0);
      for (const row of [-width,0,width]) for (let j=-1;j<=1;j++) counts[labels[p+row+j]]++;
      for (let j=1;j<counts.length;j++) if (counts[j]>=5) { cleaned[p]=j; break; }
    }
    labels = cleaned;
  }
  return { width, height, colors:centers.map(hex), labels };
}

// Four-connected, iterative flood fill. Return only the chosen island, even for repeated colors.
export function regionAt(labels, width, start) {
  const target = labels[start], seen = new Uint8Array(labels.length);
  const queue = new Int32Array(labels.length);
  let head = 0, tail = 0;
  function add(i) {
    if (!seen[i] && labels[i] === target) { seen[i] = 1; queue[tail++] = i; }
  }
  add(start);
  while (head < tail) {
    const i = queue[head++], x = i%width;
    if (x) add(i-1);
    if (x+1 < width) add(i+1);
    if (i>=width) add(i-width);
    if (i+width<labels.length) add(i+width);
  }
  return queue.subarray(0,tail);
}

export function pixels(model, ids, mode) {
  const paper=model.paperColor??PAPER;
  const colors = [rgb(paper), ...model.inks.map(ink => rgb(ink.paper ? paper : ink.color))];
  const include = new Set(ids);
  const table = colors.map((c,id) => {
    const ink = id !== 0 && include.has(id);
    if (mode === 'proof') return [...c,255];
    if (mode === 'guide-proof') return [...(ink ? c : colors[0]),255];
    const black = mode === 'away' ? !ink : ink;
    return black ? [0,0,0,255] : [255,255,255,255];
  });
  const out = new Uint8ClampedArray(model.labels.length*4);
  const packed = new Uint32Array(out.buffer);
  const palette = table.map(c => new Uint32Array(Uint8Array.from(c).buffer)[0]);
  for (let i=0;i<packed.length;i++) packed[i] = palette[model.labels[i]];
  return out;
}
