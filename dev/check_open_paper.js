// node dev\check_open_paper.js [--edge <isolated Edge debugging port>]
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
require('..\\paint.js');
require('..\\block-plan-engine.js');
const paint = globalThis.MokuriPaint;
const engine = globalThis.MokuriBlockPlan;
const root = path.join(__dirname, '..');
const definition = {
  id: 'open-paper-check', name: 'Paper check', viewBox: '0 0 100 100',
  colorZones: [
    { id: 'body', defaultPaletteSlot: 0 },
    { id: 'opening', defaultPaletteSlot: 1 },
    { id: 'detail', defaultPaletteSlot: 2 },
  ],
  carveLevels: [
    { paths: [{ d: 'M0 0H100V100H0Z', type: 'fill', zone: 'body' }] },
    { paths: [
      { d: 'M0 0H100V100H0Z', type: 'fill', zone: 'body' },
      { d: 'M20 20H80V80H20Z', type: 'fill', zone: 'opening' },
      { d: 'M40 40H60V60H40Z', type: 'fill', zone: 'detail' },
      { d: 'M10 10H90', type: 'stroke', zone: 'opening', strokeWidth: 8 },
    ] },
  ],
};
const element = {
  id: 1, defId: definition.id, x: 50, y: 50, scaleX: 1, scaleY: 1,
  rotation: 0, carveLevel: 1, colorOverrides: { opening: 'paper' },
  zoneBokashi: { opening: 'up' }, carveStrokes: [],
};
const composition = {
  paperW: 100, paperH: 100, paperType: 'kozo', paletteId: 'edo',
  elements: [element], background: 'night', foreground: 'water', horizon: 0.62,
};

function checkModel() {
  const colors = ['#123456', '#abcdef', '#334455'];
  assert.equal(paint.resolveZone(definition, element, 'opening', colors), 'paper');
  assert.equal(paint.resolveZone(definition, element, 'body', colors), colors[0]);
  assert.equal(paint.resolveOverride(-1, colors), colors[2]);
  assert.equal(paint.resolveOverride('#f5f0e6', colors), '#f5f0e6');
  assert.equal(paint.isPaper({ colorOverrides: { opening: '#f5f0e6' } }, 'opening'), false);
  const copy = JSON.parse(JSON.stringify(composition));
  assert.equal(copy.elements[0].colorOverrides.opening, 'paper');
  const plan = engine.createPlan({ composition: copy, definitions: [definition], palette: colors });
  const paper = plan.blocks.find(block => block.openPaper);
  assert.equal(paper.role, 'paper');
  assert.equal(paper.defaultPrint, false);
  assert.equal(paper.bokashi.length, 0);
  assert.equal(paper.recordIds.length, 2, 'Paper fills and strokes share a non-ink reference');
  assert.equal(plan.blocks.filter(block => block.role === 'ink' && !block.isAtmosphere).length, 2);
  const outer = engine.getKeyBlockSilhouette(plan, 1);
  assert.ok(outer.svg.includes('M20 20H80V80H20Z'), 'Paper regions complete the outside silhouette');
  assert.equal(outer.interiorSvgs.length, 2);
  const allPaper = JSON.parse(JSON.stringify(composition));
  allPaper.elements[0].colorOverrides = { body: 'paper', opening: 'paper', detail: 'paper' };
  const paperPlan = engine.createPlan({ composition: allPaper, definitions: [definition], palette: colors });
  assert.equal(paperPlan.blocks.filter(block => !block.isAtmosphere).length, 1);
  assert.equal(paperPlan.blocks.find(block => block.openPaper).role, 'paper');
  assert.equal(engine.getKeyBlockElements(paperPlan)[0].paperOnly, true);
  assert.equal(engine.getKeyBlock(paperPlan).empty, true, 'Paper-only key contours start unchecked');
  const settings = engine.normalizeKeyBlockSettings({ paperElementIds: [1], defaultContourMode: 'all' });
  assert.equal(engine.getKeyBlock(paperPlan, settings).empty, false);
  assert.equal(engine.getKeyBlockElementMode(settings, 1, engine.getKeyBlockElements(paperPlan)[0]), 'outer');
  assert.equal(engine.getKeyBlockSilhouette(paperPlan, 1).interiorSvgs.length, 0);
  assert.deepEqual(engine.normalizeKeyBlockSettings(JSON.parse(JSON.stringify(settings))), settings);
  assert.throws(() => engine.normalizeKeyBlockSettings({ paperElementIds: {} }), /selection/);
  const literal = JSON.parse(JSON.stringify(allPaper));
  literal.elements[0].colorOverrides.detail = plan.paperBase;
  const literalPlan = engine.createPlan({ composition: literal, definitions: [definition], palette: colors });
  assert.ok(literalPlan.blocks.some(block => block.role === 'ink' && block.color === plan.paperBase),
    'Paper-colored pigment remains ink and is not grouped with semantic paper');
  const lineDefinition = JSON.parse(JSON.stringify(definition));
  lineDefinition.carveLevels[1].paths[2] = {
    type: 'stroke', zone: 'detail', d: 'M40 50H60', strokeWidth: 3,
  };
  const lineComposition = JSON.parse(JSON.stringify(allPaper));
  delete lineComposition.elements[0].colorOverrides.detail;
  const linePlan = engine.createPlan({
    composition: lineComposition, definitions: [lineDefinition], palette: colors,
  });
  const lineSource = engine.getKeyBlockElements(linePlan)[0];
  assert.equal(lineSource.paperOnly, false, 'Ink strokes are not classified as entirely paper');
  assert.equal(lineSource.hasInkFills, false);
  assert.equal(engine.getKeyBlock(linePlan).empty, false, 'Ink-lined paper forms start selected');
  assert.equal(engine.getKeyBlockElementMode(settings, 1, lineSource), 'outer',
    'No filled ink regions means no interior mask is requested');
  const lineMask = { bounds: engine.getKeyBlockSilhouette(linePlan, 1).bounds,
    url: 'data:image/png;base64,AAAA' };
  assert.ok(engine.buildMasterSvg(linePlan, 'key-block', {
    view: 'keep', keyBlock: settings, keyBlockMasks: new Map([[1, lineMask]]),
  }).includes('<image'), 'Interior setting accepts the prepared outside-only mask');
  for (const file of ['paint.js', 'print-engine.js', 'block-plan-engine.js']) {
    new vm.Script(fs.readFileSync(path.join(root, file), 'utf8'), { filename: file });
  }
  console.log('Open Paper model, ordered plan, persistence, pigment independence and key eligibility passed.');
}

function checkKeyboardFocus() {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const source = html.slice(html.indexOf('function setupKeyboard()'), html.indexOf('\nfunction updateToolButtons()'));
  let handler;
  const document = {
    activeElement: null,
    addEventListener: (name, callback) => { handler = callback; },
  };
  const context = vm.createContext({
    document, $: () => ({ classList: { contains: () => false } }),
    STATE: { selectedIds: new Set([1]), elements: [element], mode: 'select' },
    primarySelectedId: () => 1, elementsAtPoint: () => [element],
  });
  vm.runInContext(source + '\nsetupKeyboard();', context);
  for (const control of ['swatch button', 'zone row', 'input']) {
    document.activeElement = { closest: () => ({ control }) };
    for (const shiftKey of [false, true]) {
      let prevented = false;
      handler({ key: 'Tab', shiftKey, preventDefault() { prevented = true; } });
      assert.equal(prevented, false, control + ': Tab navigation remains native');
    }
  }
  document.activeElement = { closest: () => null };
  let prevented = false;
  handler({ key: 'Tab', preventDefault() { prevented = true; } });
  assert.equal(prevented, true, 'Workspace retains its element-cycling shortcut');
}

async function checkPrintReliability() {
  const source = fs.readFileSync(path.join(root, 'print-engine.js'), 'utf8');
  const exposed = source.replace('print, exportPng, applyPresentation,', `print, exportPng, applyPresentation,
    checks: {
      drawSvgImpression, renderColoredSvg,
      setStages(stages) {
        drawPaperTexture = stages.paper;
        renderColoredSvg = stages.svg;
        drawSvgImpression = stages.impression;
        applyInkBleed = applyBrushVariation = applyColorMuting = applyInkAbsorption =
          applyBarenPressure = applyWoodGrain = applyFineNoise = () => {};
      }
    },`);
  const images = [], revoked = [], timers = new Map();
  let timerId = 0, draws = 0;
  const context = vm.createContext({
    console, Blob,
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; },
    clearTimeout: id => timers.delete(id),
    URL: { createObjectURL: () => 'blob:check-' + images.length, revokeObjectURL: url => revoked.push(url) },
    Image: class { constructor() { images.push(this); } },
    document: { createElement: () => ({
      getContext: () => ({ drawImage() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) }),
    }) },
    MOKURI_ELEMENTS: [definition],
  });
  vm.runInContext(exposed + '\nglobalThis.engine = PrintEngine;', context);
  const canvasContext = { drawImage() { draws++; } };
  const timedOut = context.engine.checks.drawSvgImpression(canvasContext, '<svg/>', 2, 2, 1);
  const lateLoad = images[0].onload;
  [...timers.values()][0]();
  assert.equal(await timedOut, false);
  lateLoad();
  assert.equal(draws, 0, 'Timed-out image cannot paint over a retry or later impression');
  assert.equal(images[0].onload, null);
  assert.equal(timers.size, 0);
  assert.equal(revoked.length, 1);
  const loaded = context.engine.checks.drawSvgImpression(canvasContext, '<svg/>', 2, 2, 1);
  images[1].onload();
  assert.equal(await loaded, true);
  assert.equal(draws, 1);
  const failed = context.engine.checks.drawSvgImpression(canvasContext, '<svg/>', 2, 2, 1);
  images[2].onerror();
  assert.equal(await failed, false);
  const broken = context.engine.checks.drawSvgImpression({
    drawImage() { throw new Error('Canvas failed'); },
  }, '<svg/>', 2, 2, 1);
  images[3].onload();
  await assert.rejects(broken, /Canvas failed/);
  assert.equal(timers.size, 0);
  assert.equal(revoked.length, 4);

  context.engine.tuning = { blockPerturb: 0, shapePerturb: 0, detailPerturb: 0 };
  context.setTimeout = setTimeout;
  context.clearTimeout = clearTimeout;
  const svg = await context.engine.checks.renderColoredSvg([element], { colors: ['#123456', '#abcdef', '#334455'] },
    100, 100, 2, { opacityMul: 1, edgeMul: 1, turbScale: 3.5, misreg: 0 }, { x: 0, y: 0 }, {}, [], '#f5f0e6', {});
  const paperPath = svg.match(/<path[^>]+data-open-paper="true"[^>]*>/)[0];
  assert.match(paperPath, /fill="#ffffff"/);
  assert.match(paperPath, /fill-opacity="1"/);
  assert.ok(svg.indexOf('M20 20H80V80H20Z') < svg.indexOf('M40 40H60V60H40Z'),
    'Later ink stays above the paper knockout inside each impression');

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const thumbnailSource = html.slice(
    html.indexOf('function generateThumbnailSvg('), html.indexOf('\nfunction relativeTime(')
  );
  const thumbnails = vm.createContext({
    PAPER_TYPES: { kozo: { base: '#f5f0e6' } },
    PALETTES: { edo: { colors: ['#123456'] } },
  });
  vm.runInContext(thumbnailSource, thumbnails);
  for (const [horizon, expected] of [[0, 0], [0.3, 0.3], [1, 1], [undefined, 0.62], [null, 0.62]]) {
    const atmosphere = { horizon, smoothHorizon: true };
    const stops = [{ offset: 0, color: '#7a7a80', opacity: 1 },
      { offset: 1, color: '#7a7a80', opacity: 0 }];
    for (const field of ['sky', 'ground']) {
      const rendered = await context.engine.checks.renderColoredSvg(
        [], { colors: ['#123456'] }, 100, 100, 1, null, null,
        { ...atmosphere, [field]: { stops } }, [], '#f5f0e6', {}
      );
      const id = field === 'sky' ? 'pe-sky' : 'pe-ground';
      const path = rendered.match(new RegExp(`<path d="([^"]+)" fill="url\\(#${id}\\)"`));
      if (field === 'sky' && expected === 0 || field === 'ground' && expected === 1) {
        assert.equal(path, null, `${field} has no area at horizon ${horizon}`);
      } else {
        assert.ok(path[1].includes(`L100,${100 * expected} L0,${100 * expected}`),
          `${field} print preserves horizon ${horizon}`);
      }
    }
    const thumbnail = thumbnails.generateThumbnailSvg({
      paperW: 100, paperH: 100, background: 'day', foreground: 'stone', horizon,
    });
    const y = Math.round(120 * expected);
    assert.ok(thumbnail.includes(`<rect width="120" height="${y}"`),
      `Background thumbnail preserves horizon ${horizon}`);
    assert.ok(thumbnail.includes(`<rect y="${y}" width="120" height="${120 - y}"`),
      `Foreground thumbnail preserves horizon ${horizon}`);
  }

  const layer = { innerHTML: '' };
  const stops = [{ offset: 0, color: '#7a7a80', opacity: 0 },
    { offset: 1, color: '#7a7a80', opacity: 1 }];
  const workspace = vm.createContext({
    $: () => layer,
    STATE: { viewMode: 'ink', paperW: 100, paperH: 100,
      background: 'day', foreground: 'water', mist: 0 },
    BACKGROUND_TYPES: { day: { stops } },
    FOREGROUND_TYPES: { water: { stops } },
    generateWaterRipples: () => '<path id="test-ripples"/>',
  });
  vm.runInContext(html.slice(
    html.indexOf('function renderAtmosphere()'), html.indexOf('\n}', html.indexOf('function renderAtmosphere()')) + 2
  ), workspace);
  context.generateWaterRipples = () => '<path id="test-ripples"/>';
  for (const smoothHorizon of [false, true]) {
    for (const horizon of [0, 0.01, 0.5, 0.99, 1]) {
      Object.assign(workspace.STATE, { horizon, smoothHorizon });
      workspace.renderAtmosphere();
      const printed = await context.engine.checks.renderColoredSvg(
        [], { colors: ['#123456'] }, 100, 100, 1, null, null,
        { horizon, smoothHorizon, sky: { stops }, ground: { stops }, groundType: 'water' },
        [], '#f5f0e6', {}
      );
      for (const [markup, prefix] of [[layer.innerHTML, 'atmo'], [printed, 'pe']]) {
        const skyId = prefix === 'pe' ? 'pe-sky' : 'atmo-sky-grad';
        const groundId = prefix === 'pe' ? 'pe-ground' : 'atmo-ground-grad';
        const pathFor = id => markup.match(new RegExp(`<path d="([^"]+)" fill="url\\(#${id}\\)"`));
        const sky = pathFor(skyId), ground = pathFor(groundId);
        assert.equal(!!sky, horizon > 0, `${prefix}: background endpoint visibility`);
        assert.equal(!!ground, horizon < 1, `${prefix}: foreground endpoint visibility`);
        assert.equal(markup.includes('test-ripples'), horizon < 1, `${prefix}: no collapsed water ripples`);
        if (horizon === 0) assert.equal(ground[1], 'M0,100 L100,100 L100,0 L0,0 Z');
        else if (horizon === 1) assert.equal(sky[1], 'M0,0 L100,0 L100,100 L0,100 Z');
        else for (const path of [sky[1], ground[1]]) {
          assert.equal((path.match(/ L/g) || []).length, smoothHorizon ? 3 : 15,
            `${prefix}: interior horizon shape remains unchanged`);
        }
        assert.ok(markup.includes('stop-opacity="0"') && markup.includes('stop-opacity="1"'),
          `${prefix}: bokashi stops preserved`);
      }
    }
  }

  const stock = new Uint8ClampedArray([245, 240, 230, 255, 245, 240, 230, 255]);
  let pixels, impression = 0, reads = 0;
  const output = {
    getImageData() { reads++; return { data: pixels.slice() }; },
    putImageData(image) { pixels = image.data.slice(); },
  };
  context.document.createElement = () => ({ getContext: () => output });
  context.PALETTES = { edo: {} };
  context.engine.checks.setStages({
    paper() { pixels = stock.slice(); },
    svg: async () => ++impression,
    impression(ctx, pass, w, h, opacity) {
      // First pixel stays paper. Second contains ink in pass 1 but not pass 2.
      if (pass === 1) {
        for (let channel = 0; channel < 3; channel++) {
          pixels[4 + channel] = Math.round(pixels[4 + channel] * (1 - opacity + opacity * 0.3));
        }
      }
      return true;
    },
  });
  await context.engine.print([element], 'edo', 1, 0.5, {
    paperType: { base: '#f5f0e6' }, inkLoad: {}, impressions: 2,
  });
  assert.deepEqual(pixels.slice(0, 4), stock.slice(0, 4), 'Unprinted stock remains unchanged');
  assert.ok(pixels[4] < 150, 'Later paper must not erase the first impression ink');
  assert.equal(reads, 1, 'Only the reusable stock cache needs a full-sheet pixel read');
  console.log('Print: ordered paper, earlier-impression ink, bounded image loading and late-callback cleanup passed.');
}

async function checkOfflineUpdates() {
  const workerSource = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  const cacheName = workerSource.match(/const CACHE_NAME = '([^']+)'/)[1];
  const handlers = {}, entries = new Map(), installedRequests = [];
  let fetches = 0, skipped = false, rejectInstall = false;
  const cache = {
    match: async request => entries.get(request.url)?.clone(),
    async addAll(requests) {
      installedRequests.push(...requests);
      if (rejectInstall) throw new Error('Offline during install');
      requests.forEach(request => entries.set(request.url, new Response('installed:' + request.url)));
    },
  };
  const worker = vm.createContext({
    URL, Request,
    self: {
      location: { href: 'https://mokuri.test/sw.js' },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => { skipped = true; },
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => cache,
      match() { throw new Error('Must not search other versions'); },
      keys: async () => ['mokuri-v115', cacheName, 'unrelated'],
      delete: async key => { assert.equal(key, 'mokuri-v115'); },
    },
    fetch: async () => { fetches++; throw new Error('Offline'); },
  });
  vm.runInContext(workerSource, worker);
  const dispatch = async (type, options = {}) => {
    let task;
    handlers[type]({ ...options, waitUntil: promise => { task = promise; },
      respondWith: promise => { task = promise; } });
    return task;
  };
  rejectInstall = true;
  await assert.rejects(dispatch('install'), /Offline during install/);
  assert.equal(skipped, false, 'An interrupted installation never takes control');
  rejectInstall = false;
  await dispatch('install');
  assert.equal(skipped, true);
  assert.ok(installedRequests.some(request => request.url.endsWith('/paint.js')));
  assert.ok(installedRequests.every(request => request.cache === 'reload' && request.redirect === 'error'));
  await dispatch('activate');
  for (const resource of ['index.html', 'paint.js', 'print-engine.js', 'block-plan-engine.js']) {
    const url = 'https://mokuri.test/' + resource;
    assert.equal(await (await dispatch('fetch', { request: new Request(url) })).text(), 'installed:' + url);
  }
  assert.equal(fetches, 0, 'Cached shell entries do not revalidate independently');
  assert.equal(await dispatch('fetch', {
    request: new Request('https://mokuri.test/index.html?_update=123'),
  }), undefined, 'Explicit retry navigation bypasses the cached shell');
  for (const resource of ['p2b', 'p2b/', 'p2b/app.js', 'p2b/sw.js']) {
    assert.equal(await dispatch('fetch', {
      request: new Request('https://mokuri.test/' + resource),
    }), undefined, 'Photo to Blocks stays outside the Mokuri app-shell worker');
  }

  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const scripts = Array.from(html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g), match => match[1]);
  const bootstrap = scripts.find(script => script.includes('const MOKURI_APP_READY'));
  const mainGuard = scripts.find(script => script.includes('if (!MOKURI_APP_READY) throw'))
    .split('// ============================================================')[0];
  for (const missing of ['none', 'paint', 'print', 'block']) {
    const events = {}, notices = [], storage = new Map();
    let reloads = 0;
    const browser = vm.createContext({
      console, Date,
      location: { hostname: 'mokuri.test', pathname: '/index.html', reload() { reloads++; } },
      sessionStorage: { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) },
      document: {
        createElement: () => ({ style: {}, setAttribute() {}, addEventListener() {}, append() {}, focus() {} }),
        body: { appendChild: node => notices.push(node) },
        addEventListener() {},
      },
      navigator: { serviceWorker: {
        controller: {},
        addEventListener: (name, handler) => { events[name] = handler; },
        register: async () => ({ update: async () => {} }),
      } },
      ...(missing === 'paint' ? {} : { MokuriPaint: paint }),
      MokuriBlockPlan: missing === 'block' ? {} : engine,
      PrintEngine: missing === 'print' ? {} : { paintVersion: 1 },
    });
    vm.runInContext(bootstrap, browser);
    if (missing === 'none') {
      assert.equal(notices.length, 0);
      vm.runInContext(mainGuard, browser);
    } else {
      assert.equal(notices.length, 1, missing + ': incomplete app shows a recovery notice');
      await assert.rejects(async () => vm.runInContext(mainGuard, browser), /incomplete/);
    }
    events.controllerchange();
    events.controllerchange();
    assert.equal(reloads, 1, 'A complete activated worker causes one reload');
  }

  // An old HTML page can receive either new engine without loading paint.js.
  const legacy = vm.createContext({ console });
  vm.runInContext(fs.readFileSync(path.join(root, 'block-plan-engine.js'), 'utf8'), legacy);
  const legacyPlan = legacy.MokuriBlockPlan.createPlan({
    composition, definitions: [definition], palette: ['#123456', '#abcdef', '#334455'],
  });
  assert.ok(legacyPlan.blocks.some(block => block.openPaper));
  console.log('Offline updates: immutable scoped shell, interrupted installs, mixed-version recovery and legacy engine loading passed.');
}

async function checkEdge(port) {
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = pages.find(item => item.type === 'page');
  assert.ok(page, 'Isolated Edge must have a page');
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let serial = 0;
  const pending = new Map();
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (!message.id) return;
    const job = pending.get(message.id);
    pending.delete(message.id);
    message.error ? job.reject(new Error(JSON.stringify(message.error))) : job.resolve(message.result);
  });
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async expression => {
    const result = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  try {
    await call('Page.enable');
    await call('Network.enable');
    await call('Network.setCacheDisabled', { cacheDisabled: true });
    await call('Page.navigate', { url: pathToFileURL(path.join(root, 'index.html')).href });
    let ready = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      ready = await evaluate('document.readyState === "complete" && typeof STATE !== "undefined"');
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.ok(ready, 'Mokuri loaded in isolated Edge');
    console.log(await evaluate(`(async () => {
      const check = (condition, label) => { if (!condition) throw new Error(label); };
      const def = ${JSON.stringify(definition)};
      const data = ${JSON.stringify(composition)};
      MOKURI_ELEMENTS.push(def);
      rebuildElementMap();
      applyCompositionData(data);
      STATE.viewMode = 'ink';
      STATE.selectedIds = new Set([1]);
      STATE.activeZone = 'opening';
      rerenderAll();
      await _workspacePaperTextureReady;
      buildInkStudioUI();
      const picker = document.querySelectorAll('.is-zone-picker button');
      check(picker.length === PALETTES[STATE.paletteId].colors.length + 1, 'One additional picker choice');
      check(picker[picker.length - 1].getAttribute('aria-label') === 'Open Paper', 'Paper is last');
      check(picker[picker.length - 1].getAttribute('aria-pressed') === 'true', 'Paper selected accessibly');
      check(Array.from(document.querySelectorAll('.is-bokashi-btn')).every(button => button.disabled),
        'Bokashi disabled for paper');
      check(!document.querySelector('.is-accent-current-label'), 'Paper is not a custom accent');
      const opening = document.querySelector('[data-id="1"] > svg > path[d="M20 20H80V80H20Z"]');
      check(opening.getAttribute('fill') === PAPER_TYPES.kozo.base
        && document.querySelector('[data-id="1"] > svg > rect[fill="url(#paper-paint-1)"]'),
        'Ink preview paints the shared paper surface once over ordered paper regions');
      const outline = document.querySelector('[data-id="1"] > svg > path[d="M10 10H90"]');
      check(outline.getAttribute('stroke-opacity') === '1', 'Paper strokes fully knock out earlier ink');
      const raster = async svg => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 200;
        const url = URL.createObjectURL(new Blob([svg], {type:'image/svg+xml'}));
        try {
          const image = new Image();
          await new Promise((resolve,reject) => {image.onload=resolve;image.onerror=reject;image.src=url;});
          canvas.getContext('2d').drawImage(image, 0, 0, 200, 200);
          return canvas;
        } finally { URL.revokeObjectURL(url); }
      };
      const rgb = color => color.slice(1).match(/../g).map(value => parseInt(value,16));
      const pixel = (canvas,x,y) => Array.from(canvas.getContext('2d').getImageData(x,y,1,1).data).slice(0,3);
      const same = (left,right) => left.every((value,index) => value === right[index]);
      const thumbnail = await raster(generateThumbnailSvg(getCompositionData()));
      check(same(pixel(thumbnail,60,60),rgb(PAPER_TYPES.kozo.base)), 'Thumbnail paper is opaque over atmosphere');
      check(!same(pixel(thumbnail,100,100),rgb(PAPER_TYPES.kozo.base)), 'Later detail survives in thumbnail');
      STATE.paperType = 'kakishibu';
      STATE.elements[0].carveStrokes = [{
        tool:'fine', points:[{x:25,y:30,pressure:1},{x:30,y:30,pressure:1},{x:35,y:30,pressure:1}]
      }];
      rerenderAll();
      await _workspacePaperTextureReady;
      const workspaceRoot = document.querySelector('#workspace-svg').cloneNode(true);
      workspaceRoot.setAttribute('width',200);workspaceRoot.setAttribute('height',200);
      workspaceRoot.setAttribute('viewBox','0 0 100 100');
      workspaceRoot.querySelector('#paper').setAttribute('filter','url(#paper-texture)');
      workspaceRoot.querySelectorAll('#selection-layer,#guide-layer,#overlay-layer,#wood-grain-overlay').forEach(node=>node.remove());
      const workspace = await raster(new XMLSerializer().serializeToString(workspaceRoot));
      workspaceRoot.querySelector('#comp-layer').innerHTML='';
      workspaceRoot.querySelector('#atmo-layer').innerHTML='';
      const barePaper = await raster(new XMLSerializer().serializeToString(workspaceRoot));
      const samePaper = (left,right) => left.every((value,index)=>Math.abs(value-right[index])<=2);
      check(samePaper(pixel(workspace,60,60),pixel(barePaper,60,60)),
        'Freehand carving preserves the shared textured stock');
      const hitRoot=document.querySelector('#workspace-svg').cloneNode(true);
      hitRoot.setAttribute('viewBox','0 0 100 100');
      hitRoot.style.cssText='position:fixed;left:0;top:0;width:200px;height:200px;z-index:2147483647';
      hitRoot.querySelectorAll('#selection-layer,#guide-layer,#overlay-layer,#carve-ring').forEach(node=>node.remove());
      document.body.appendChild(hitRoot);
      try{
        check(document.elementFromPoint(60,60)?.closest('[data-id]')?.getAttribute('data-id')==='1',
          'Batched paper geometry retains selection hit coverage');
      }finally{hitRoot.remove();}
      const transformBefore={x:STATE.elements[0].x,rotation:STATE.elements[0].rotation,
        scaleX:STATE.elements[0].scaleX,scaleY:STATE.elements[0].scaleY};
      Object.assign(STATE.elements[0],{x:48,rotation:90,scaleX:-1,scaleY:0.8});
      rerenderTransformOnly([1]);
      const movedRoot=document.querySelector('#workspace-svg').cloneNode(true);
      movedRoot.setAttribute('width',200);movedRoot.setAttribute('height',200);
      movedRoot.setAttribute('viewBox','0 0 100 100');
      movedRoot.querySelector('#paper').setAttribute('filter','url(#paper-texture)');
      movedRoot.querySelectorAll('#selection-layer,#guide-layer,#overlay-layer,#wood-grain-overlay').forEach(node=>node.remove());
      const moved=await raster(new XMLSerializer().serializeToString(movedRoot));
      check(samePaper(pixel(moved,128,140),pixel(barePaper,128,140)),
        'Transform-only dragging keeps paper texture fixed through rotation, reflection and scale');
      Object.assign(STATE.elements[0],transformBefore);
      STATE.paletteId = 'sumi';
      STATE.paperType = 'kakishibu';
      rerenderAll();
      buildInkStudioUI();
      check(STATE.elements[0].colorOverrides.opening === 'paper', 'Palette switches preserve paper intent');
      check(document.querySelector('#paper').getAttribute('fill') === 'url(#workspace-paper-paint)'
        && document.querySelector('[data-id="1"] > svg > path[d="M20 20H80V80H20Z"]').getAttribute('fill')
        === PAPER_TYPES.kakishibu.base, 'Paper stock changes the shared preview surface');
      const exported = serializeMokuriFile([{name:'Paper check', data:getCompositionData()}]);
      applyCompositionData(parseMokuriFile(exported).compositions[0].data);
      check(STATE.elements[0].colorOverrides.opening === 'paper', 'File export/import preserves paper');
      STATE.selectedIds = new Set([1]);
      STATE.activeZone = 'opening';
      buildInkStudioUI();
      document.querySelector('.is-zone-picker button').click();
      check(!MokuriPaint.isPaper(STATE.elements[0], 'opening'), 'Ink can replace paper');
      check(STATE.elements[0].zoneBokashi.opening === 'up', 'Ink restores retained Bokashi direction');
      undo();
      check(MokuriPaint.isPaper(STATE.elements[0], 'opening'), 'Undo restores paper');
      redo();
      check(!MokuriPaint.isPaper(STATE.elements[0], 'opening'), 'Redo restores ink');
      setElementOpenPaper(STATE.elements[0], ['body','opening','detail']);
      STATE.selectedIds = new Set([1]);
      duplicateSelected();
      check(STATE.elements.every(element => Object.values(element.colorOverrides).every(value => value === 'paper')),
        'Duplication preserves paper choices');
      applyCompositionData(data);
      STATE.viewMode = 'carve'; rerenderAll();
      check(document.querySelector('[data-id="1"] > svg > path[d="M0 0H100V100H0Z"]').getAttribute('fill') !== PAPER_COLOR,
        'Ink zones remain wood in carve preview');
      check(document.querySelector('[data-id="1"] > svg > path[d="M20 20H80V80H20Z"]').getAttribute('fill') === PAPER_COLOR,
        'Paper zone reads as carved away');
      return 'Edge: picker, previews, paper/palette switching, thumbnails, import/export, undo/redo and duplication passed.';
    })()`));
    await evaluate(`(() => {
      STATE.viewMode='ink';STATE.selectedIds=new Set([1]);STATE.activeZone='body';buildInkStudioUI();
      document.querySelector('#ink-studio').classList.add('open');
      const button=document.querySelector('.is-zone-picker button');
      button.dataset.tabCheck='first';button.focus();
    })()`);
    await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    assert.equal(await evaluate(`document.activeElement?.matches('.is-pick-swatch')
      && document.activeElement.dataset.tabCheck!=='first' && primarySelectedId()===1`), true,
    'Native Tab advances through color swatches without cycling the selected element');
    console.log(await evaluate(`(async () => {
      const check=(condition,label)=>{if(!condition)throw new Error(label);};
      const data={paperW:500,paperH:500,paperType:'kozo',paletteId:'hokusai',elements:[
        {id:3,defId:'full-moon',x:234.1663,y:242.1666,scaleX:3.9471,scaleY:3.9471,rotation:0,
          carveLevel:0,colorOverrides:{body:3},zoneBokashi:{body:'up'}},
        {id:1,defId:'koi-above',x:309.5555,y:331.4723,scaleX:0.4411,scaleY:0.4411,rotation:0,
          carveLevel:2,colorOverrides:{body:'paper',accent:1}},
        {id:2,defId:'koi',x:160.2634,y:156.2506,scaleX:0.171,scaleY:0.1925,rotation:19.746,
          carveLevel:0,colorOverrides:{body:'paper',marking:'paper',fins:'paper',detail:'paper'}},
      ]};
      applyCompositionData(data);STATE.viewMode='ink';rerenderAll();
      await _workspacePaperTextureReady;
      const pattern=document.querySelector('#workspace-paper-paint');
      const image=pattern.firstElementChild;
      check(image.localName==='image'&&image.getAttribute('href').startsWith('data:image/png'),
        'Live procedural texture is rasterized before interactive zoom');
      check(!pattern.querySelector('[filter]'),'No procedural SVG paper filter remains on the paint path');
      const painted=document.querySelectorAll('#comp-layer [fill^="url(#paper-paint"]');
      check(painted.length<=3,'Complex Koi paper paths are batched into contiguous paint runs');
      check(Array.from(painted).every(node=>node.getAttribute('pointer-events')==='none'),
        'Paper surface overlays do not expand element hit targets');
      const frame=()=>new Promise(requestAnimationFrame);
      const measure=async()=>{
        fitPaperToView();await frame();await frame();
        const times=[],rect=workspaceEl.getBoundingClientRect();
        for(let i=0;i<16;i++){
          const before=performance.now();
          zoomBy(i<8?0.12:-0.12,rect.width/2,rect.height/2);
          await frame();await frame();times.push(performance.now()-before);
        }
        return times.sort((a,b)=>a-b)[8];
      };
      const cached=await measure();
      check(pattern.firstElementChild===image,'Zoom does not rebuild or replace the paper bitmap');
      const flat=document.createElementNS('http://www.w3.org/2000/svg','rect');
      flat.setAttribute('width',500);flat.setAttribute('height',500);flat.setAttribute('fill',PAPER_TYPES.kozo.base);
      let baseline;
      try{pattern.replaceChildren(flat);baseline=await measure();}
      finally{pattern.replaceChildren(image);}
      check(cached<=baseline*2+20,
        'Cached-texture zoom must stay near flat-paper baseline: '+cached.toFixed(1)+' vs '+baseline.toFixed(1)+' ms');
      STATE.paletteId='sumi';rerenderAll();await _workspacePaperTextureReady;
      check(pattern.firstElementChild===image,'Palette edits reuse the existing stock bitmap');
      STATE.paperType='kakishibu';updateWorkspaceSurface();
      STATE.paperType='kozo';updateWorkspaceSurface();await _workspacePaperTextureReady;
      check(pattern.firstElementChild.getAttribute('href')===image.getAttribute('href'),
        'A stale stock request cannot overwrite the current stock');
      check(_workspacePaperTextureCache.size<=WORKSPACE_PAPER_TEXTURE_CACHE_SIZE,
        'Preview stock bitmap cache is bounded');
      return 'Edge: Koi zoom '+cached.toFixed(1)+' ms vs flat '+baseline.toFixed(1)
        +' ms; paint batching, stable cache, material races and pointer targets passed.';
    })()`));
    console.log(await evaluate(`(async () => {
      const check = (condition, label) => { if (!condition) throw new Error(label); };
      const data = ${JSON.stringify(composition)};
      const rgb = color => color.slice(1).match(/../g).map(value => parseInt(value,16));
      const pixel = (canvas,x,y) => Array.from(canvas.getContext('2d').getImageData(x,y,1,1).data).slice(0,3);
      const same = (left,right) => left.every((value,index) => value === right[index]);
      const nearPaper = (left,right) => left.every((value,index)=>Math.abs(value-right[index])<=25);
      const print = async (elements,paperType,impressions=1) => {
        const random = Math.random;
        let seed=12345;
        Math.random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
        try{return await PrintEngine.print(
          elements,'edo',100,100,{paperType,impressions,inkLoad:INK_LOADS.heavy,
          atmosphere:{sky:BACKGROUND_TYPES.night,ground:FOREGROUND_TYPES.water,horizon:0.62,paperBase:paperType.base}});
        }finally{Math.random=random;}
      };
      const entirelyPaper = JSON.parse(JSON.stringify(data.elements));
      entirelyPaper[0].colorOverrides = {body:'paper',opening:'paper',detail:'paper'};
      const results=[];
      for (const type of ['kozo','kakishibu']) {
        const paperType = PAPER_TYPES[type];
        await print(entirelyPaper,paperType); // Warm the stock cache before comparing seeded finishes.
        const blank = await print(entirelyPaper,paperType,3);
        const mixed = await print(data.elements,paperType,3);
        const paper = pixel(blank,60,60);
        check(same(pixel(mixed,60,60),paper), type+': three impressions expose equally finished paper');
        check(!same(pixel(mixed,100,100),pixel(blank,100,100)), type+': later detail still prints');
        check(!same(pixel(mixed,8,80),pixel(blank,8,80)), type+': earlier outer ink still prints');
        check(nearPaper(pixel(mixed,70,20),pixel(blank,70,20)), type+': paper stroke remains unprinted with natural edge bleed');
        const patch = mixed.getContext('2d').getImageData(52,52,10,10).data;
        const stock = blank.getContext('2d').getImageData(52,52,10,10).data;
        check(patch.every((value,index)=>value===stock[index]), type+': reserved paper matches the same finished sheet pixel-for-pixel');
        const tuning=PrintEngine.tuning;
        let noGrain;
        try{PrintEngine.tuning={...tuning,grainOpacity:0};noGrain=await print(data.elements,paperType,3);}
        finally{PrintEngine.tuning=tuning;}
        const without=noGrain.getContext('2d').getImageData(52,52,10,10).data;
        check(patch.filter((value,index)=>index%4!==3&&Math.abs(value-without[index])>2).length>=8,
          type+': reserved paper receives the common woodgrain finish');
        const tones = new Set();
        for(let index=0;index<stock.length;index+=4) tones.add(stock[index]+','+stock[index+1]+','+stock[index+2]);
        check(tones.size>1,type+': paper was not replaced by a flat fill');
        const patterned = JSON.parse(JSON.stringify(data.elements));
        patterned[0].carvePattern = 'crosshatch';
        patterned[0].carveStrokes = [{
          tool:'fine',points:[{x:25,y:30,pressure:1},{x:30,y:30,pressure:1},{x:35,y:30,pressure:1}]
        }];
        const patternPrint = await print(patterned,paperType);
        check(nearPaper(pixel(patternPrint,60,60),pixel(blank,60,60)),type+': pattern does not re-ink paper');
        const later = { ...JSON.parse(JSON.stringify(data.elements[0])), id:2,
          x:30,y:30,scaleX:-0.2,scaleY:0.2,rotation:25,carveLevel:0,colorOverrides:{body:'#b83a3a'} };
        const above = await print([...data.elements,later],paperType);
        const below = await print([later,...data.elements],paperType);
        check(!same(pixel(above,60,60),pixel(blank,60,60)),type+': later element can print over paper');
        check(nearPaper(pixel(below,60,60),pixel(blank,60,60)),type+': reordering below paper removes its ink');
        const transformed = JSON.parse(JSON.stringify(data.elements));
        Object.assign(transformed[0],{rotation:90,scaleX:-1,scaleY:0.8});
        const rotated = await print(transformed,paperType);
        check(nearPaper(pixel(rotated,132,140),pixel(blank,132,140)),type+': paper follows rotation, reflection and scale');
        results.push(type);
      }
      applyCompositionData(data);
      const plan=createCurrentBlockPlan();
      const paperBlock=plan.blocks.find(block=>block.openPaper);
      check(paperBlock && paperBlock.role==='paper','Semantic paper becomes Paper Reveal');
      check(paperBlock.defaultPrint===false,'Paper reference is optional');
      const raster = async svg => {
        const canvas=document.createElement('canvas');canvas.width=canvas.height=600;
        const url=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));
        try{
          const image=new Image();await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=reject;image.src=url;});
          canvas.getContext('2d').drawImage(image,0,0,600,600);return canvas;
        }finally{URL.revokeObjectURL(url);}
      };
      const proofSvg=MokuriBlockPlan.buildMasterSvg(plan,null,{view:'physical-proof',crop:'paper',annotations:false,guides:false});
      const proof=await raster(proofSvg);
      const paperRGB=rgb(plan.paperBase);
      check(same(pixel(proof,220,220),paperRGB),'Physical proof clears earlier geometry');
      check(!same(pixel(proof,300,300),paperRGB),'Physical proof retains later detail');
      const settings=MokuriBlockPlan.normalizeKeyBlockSettings({included:true,defaultContourMode:'all'});
      const masks=await prepareBlockPlanKeyMasks(plan,settings,()=>true);
      check(masks.size===1,'Mixed paper/ink element prepares nominal-width key contours');
      const key=MokuriBlockPlan.buildMasterSvg(plan,'key-block',{view:'keep',keyBlock:settings,keyBlockMasks:masks});
      check(key.includes('<image'),'Key master uses prepared geometry');
      data.elements[0]=entirelyPaper[0];
      applyCompositionData(data);
      const paperPlan=createCurrentBlockPlan();
      check(MokuriBlockPlan.getKeyBlock(paperPlan).empty,'Entirely paper element starts without a key');
      const paperSettings=MokuriBlockPlan.normalizeKeyBlockSettings({paperElementIds:[1],defaultContourMode:'all'});
      const paperMasks=await prepareBlockPlanKeyMasks(paperPlan,paperSettings,()=>true);
      const paperKey=MokuriBlockPlan.buildMasterSvg(paperPlan,'key-block',{
        view:'keep',keyBlock:paperSettings,keyBlockMasks:paperMasks});
      check(paperKey.includes('<image'),'Opted-in paper-only outside contour renders');
      const lineDef=JSON.parse(JSON.stringify(getElementDef(data.elements[0].defId)));
      lineDef.id='open-paper-ink-lines';
      lineDef.carveLevels[1].paths[2]={type:'stroke',zone:'detail',d:'M40 50H60',strokeWidth:6};
      MOKURI_ELEMENTS.push(lineDef);rebuildElementMap();
      const lineData=JSON.parse(JSON.stringify(data));
      lineData.elements[0].defId=lineDef.id;
      lineData.elements[0].colorOverrides={body:'paper',opening:'paper',detail:'#132b40'};
      applyCompositionData(lineData);
      const linePlan=createCurrentBlockPlan();
      const lineSettings=MokuriBlockPlan.normalizeKeyBlockSettings({defaultContourMode:'all'});
      const lineMasks=await prepareBlockPlanKeyMasks(linePlan,lineSettings,()=>true);
      const lineKey=MokuriBlockPlan.buildMasterSvg(linePlan,'key-block',{
        view:'keep',keyBlock:lineSettings,keyBlockMasks:lineMasks});
      await raster(lineKey);
      check(lineMasks.size===1,'Ink-lined paper form prepares and renders outside contours with interiors enabled');

      const shiftedPrint=async paperOnly=>{
        const elements=JSON.parse(JSON.stringify(lineData.elements));
        if(paperOnly)elements[0].colorOverrides.detail='paper';
        const random=Math.random,tuning=PrintEngine.tuning;
        const values=[0.5,0.5,0,0.5,0.5,0.5,0.5,1];
        Math.random=()=>values.length?values.shift():0.5;
        PrintEngine.tuning={...tuning,blockPerturb:0,shapePerturb:0,detailPerturb:0,wobbleScale:0};
        try{return await PrintEngine.print(elements,'edo',100,100,{
          paperType:PAPER_TYPES.kozo,inkLoad:{...INK_LOADS.standard,misreg:20},impressions:2});
        }finally{Math.random=random;PrintEngine.tuning=tuning;}
      };
      const shifted=await shiftedPrint(false),shiftedStock=await shiftedPrint(true);
      const earlyInk=pixel(shifted,100,80),bare=pixel(shiftedStock,100,80);
      check(earlyInk.reduce((sum,c)=>sum+c,0)<bare.reduce((sum,c)=>sum+c,0)-120,
        'Ink from the first impression survives where the shifted final impression is paper');
      const empty=await PrintEngine.print(entirelyPaper,'edo',100,100,{paperType:PAPER_TYPES.kozo,inkLoad:INK_LOADS.standard});
      check(empty.width===200,'An intentionally paper-only print is valid without atmosphere');
      return 'Edge: '+results.join(', ')+' textured printing, three impressions, strokes, patterns, Physical Proof and key masters passed.';
    })()`));
    for (const [width, height] of [[1440, 1000], [600, 900], [390, 844]]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      console.log(await evaluate(`(() => {
        STATE.selectedIds=new Set([1]);STATE.activeZone='opening';STATE.inkStudioOpen=true;
        document.querySelector('#ink-studio')?.classList.add('open');buildInkStudioUI();
        const picker=document.querySelector('.is-zone-picker');
        const paper=picker.lastElementChild;
        if(paper.getBoundingClientRect().right>picker.getBoundingClientRect().right+1)
          throw new Error('Paper swatch overflows at '+innerWidth);
        return 'Edge: color picker fits '+innerWidth+'px viewport.';
      })()`));
    }
  } finally { socket.close(); }
}

(async () => {
  checkModel();
  checkKeyboardFocus();
  await checkPrintReliability();
  await checkOfflineUpdates();
  const edgeIndex = process.argv.indexOf('--edge');
  if (edgeIndex !== -1) await checkEdge(Number(process.argv[edgeIndex + 1]));
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
