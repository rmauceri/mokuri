// Run with Node.js: node dev\check_style_workshop.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const context = vm.createContext({ console });
for (const file of ['pack-registry.js', 'gallery.js', 'kacho-pack.js', 'moribana-pack.js', 'pnw-pack.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'assets', file), 'utf8'), context, { filename: file });
}
const run = code => vm.runInContext(code, context);
const slots = code => Array.from(run(code));
const core = slots("getPackPresetSlots('core', MOKURI_GALLERY_PRESETS)");
assert.deepEqual(core.map(p => p.presetId), [
  'mountain-sunset', 'temple-view', 'farm-and-full-moon', 'cloud-peak',
]);
for (const pack of ['kacho-e', 'moribana', 'pnw']) {
  assert.deepEqual(slots(`getPackPresetSlots('${pack}', MOKURI_GALLERY_PRESETS)`), [null, null, null, null]);
  const atmospheres = slots(`[
    ...getPackById('${pack}').atmospherePresets,
    ...getPackById('core').atmospherePresets,
  ]`);
  assert.deepEqual(atmospheres.filter(p =>
    p.background === 'none' && p.foreground === 'none' && p.mist === 0
  ).map(p => p.id), ['open-paper'], 'Each style offers only the shared core empty-paper preset');
}
assert.ok(slots("getPackById('moribana').atmospherePresets")
  .every(p => p.smoothHorizon === true), 'Ikebana studio atmospheres retain smooth horizons');
assert.deepEqual(slots("getPackPresetSlots('core', MOKURI_GALLERY_PRESETS.slice().reverse())")
  .map(p => p.presetId), core.map(p => p.presetId), 'Manifest IDs preserve order independently of array order');
run(`
  registerPack({ id: 'fixture', name: 'Fixture', presetIds: ['second', null, 'first'] });
  var fixturePresets = [
    { pack: 'core', presetId: 'second' },
    { pack: 'fixture', presetId: 'first' },
    { pack: 'fixture', presetId: 'second' },
  ];
`);
assert.deepEqual(slots("getPackPresetSlots('fixture', fixturePresets)")
  .map(p => p ? p.presetId : null), ['second', null, 'first', null],
  'Partial packs preserve reserved slots and do not borrow another pack');

for (const script of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)) {
  new vm.Script(script[1], { filename: 'index.html' });
}

class Element {
  constructor(tag = 'div') {
    this.tagName = tag;
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.style = {};
    this.listeners = {};
    this.hidden = true;
    this.className = '';
    this.classList = { contains: name => this.className.split(' ').includes(name) };
    this.rect = { left: 12, top: 90, bottom: 122, width: 200, height: 32 };
    this.scrollHeight = 500;
  }
  set innerHTML(value) { assert.equal(value, ''); this.children = []; }
  setAttribute(name, value) { this.attributes[name] = value; }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  addEventListener(name, handler) { this.listeners[name] = handler; }
  focus(options) { this.focusOptions = options; document.activeElement = this; }
  contains(target) { return this === target || this.children.some(child => child.contains(target)); }
  closest(selector) {
    if (this.className.split(' ').includes(selector.slice(1))) return this;
    return this.parent ? this.parent.closest(selector) : null;
  }
  get firstElementChild() { return this.children[0]; }
  querySelector() { return this.children.find(child => child.attributes['aria-checked'] === 'true'); }
  getBoundingClientRect() {
    if (!this.style.maxHeight) return this.rect;
    return { height: Math.min(this.scrollHeight + 2, parseFloat(this.style.maxHeight)) };
  }
}
const ids = new Map();
const $ = id => {
  if (!ids.has(id)) ids.set(id, new Element());
  return ids.get(id);
};
const viewport = { innerWidth: 1280, innerHeight: 800 };
const storage = new Map([['mokuri-dev-styles', '1']]);
const state = { activeStyle: 'core' };
const document = {
  activeElement: null,
  listeners: {},
  createElement: tag => new Element(tag),
  addEventListener(name, handler) { this.listeners[name] = handler; },
};
const workspace = new Element();
$('style-selector').appendChild($('style-toggle'));
let loaded;
let thumbnailCount = 0;
let blankSize;
Object.assign(context, {
  $, STATE: state, window: viewport, MOKURI_IS_DEV: true,
  document, workspaceEl: workspace,
  localStorage: { getItem: key => storage.get(key) },
  generateThumbnailSvg: preset => { thumbnailCount++; return `<svg>${preset.presetId}</svg>`; },
  closeWorkshop: () => {},
  generateCompositionId: () => 'new-composition',
  setActiveCompositionId: () => {},
  resetToCompose: () => {},
  switchActiveStyle: pack => { state.activeStyle = pack; },
  applyCompositionData: preset => { loaded = preset; },
  newComposition: (width, height) => { blankSize = [width, height]; },
  autoSave: () => {},
});
run(`
  let _workshopBuilt = false;
  let _workshopStyle = null;
  let _workshopDevStyles = false;
  let _workshopGalleryGen = 0;
  let workshopPaperW = 600, workshopPaperH = 420;
  const _cachedPresetSvgs = new WeakMap();
  const STYLE_MENU_LAYOUT = { width: 320, maxHeight: 420, margin: 8, gap: 4 };
  ${source.slice(source.indexOf('function svgToDataUri('), source.indexOf('function openWorkshop('))}
  ${source.slice(source.indexOf('function buildWorkshopStarters('), source.indexOf('async function buildWorkshopUI('))}
  ${source.slice(source.indexOf('function getStyleDisplayName('), source.indexOf('function switchActiveStyle('))}
`);
run('buildWorkshopStarters()');
assert.equal($('workshop-starters').children.length, 4);
assert.ok($('workshop-starters').children.every(card => card.tagName === 'button'));
assert.equal($('workshop-preset-note').hidden, true);
const initialCards = $('workshop-starters').children;
run('buildWorkshopStarters()');
assert.equal($('workshop-starters').children, initialCards, 'Unchanged pack retains cached cards');
state.activeStyle = 'pnw';
run('buildWorkshopStarters()');
assert.equal($('workshop-preset-heading').textContent, 'PNW presets');
assert.equal($('workshop-preset-note').hidden, false);
assert.equal($('workshop-starters').children.length, 4);
assert.ok($('workshop-starters').children.every(card =>
  card.tagName === 'div' && !card.listeners.click && card.children[2].textContent === 'Not yet available'));
state.activeStyle = 'core';
run('buildWorkshopStarters()');
assert.equal(thumbnailCount, 4, 'Returning to a pack reuses its thumbnails');
$('workshop-starters').children[1].listeners.click();
assert.equal(loaded, core[1]);
assert.equal(loaded.paperW, core[1].paperW);
assert.equal(loaded.paperH, core[1].paperH);
assert.equal(state.compositionName, 'Temple View');
const blankListenerStart = source.indexOf("  $('workshop-blank').addEventListener('click'");
run(source.slice(blankListenerStart, source.indexOf('  // Workshop prompt inspiration', blankListenerStart)));
run('workshopPaperW = 400; workshopPaperH = 600');
$('workshop-blank').listeners.click();
assert.deepEqual(blankSize, [400, 600], 'Blank composition uses the current paper selection');
state.activeStyle = 'pnw';
storage.clear();
run('buildWorkshopStarters()');
assert.ok($('workshop-starters').children.every(card => card.tagName === 'button'),
  'Turning off dev styles removes unreleased preset slots');
assert.notEqual($('workshop-preset-heading').textContent, 'PNW presets');

storage.set('mokuri-dev-styles', '1');
run('buildStyleSelector()');
const pnwOption = $('style-menu').children.find(option => option.dataset.style === 'pnw');
assert.ok(pnwOption.children[1].children[1].textContent.includes('rainforest'));
assert.equal(pnwOption.attributes['aria-describedby'], pnwOption.children[1].children[1].id);
assert.equal(pnwOption.attributes['aria-labelledby'], pnwOption.children[1].children[0].id);
assert.equal($('style-current').textContent.includes('rainforest'), false,
  'Closed trigger contains the name, not the full description');
run('openStyleMenu()');
assert.equal($('style-menu').hidden, false);
assert.equal(pnwOption.focusOptions.preventScroll, true);
const menu = $('style-menu');
assert.equal(menu.style.width, '320px');
assert.equal(menu.style.left, '12px');
assert.equal(menu.style.top, '126px');
assert.equal(menu.style.maxHeight, '420px');
run('setupStyleSelector()');
const event = extra => Object.assign({
  prevented: false, stopped: false,
  preventDefault() { this.prevented = true; },
  stopPropagation() { this.stopped = true; },
}, extra);
const down = event({ key: 'Home' });
menu.listeners.keydown(down);
assert.ok(down.prevented && down.stopped, 'Popup keyboard input does not trigger workspace shortcuts');
assert.equal(document.activeElement.dataset.style, 'core');
menu.listeners.keydown(event({ key: 'ArrowDown' }));
assert.equal(document.activeElement.dataset.style, 'kacho-e');
menu.listeners.keydown(event({ key: 'p' }));
assert.equal(document.activeElement, pnwOption, 'Type-ahead still matches names, not descriptions');
$('style-selector').listeners.focusout({ relatedTarget: pnwOption });
assert.equal(menu.hidden, false, 'Moving focus into the detached popup keeps it open');
document.listeners.pointerdown(event({ target: pnwOption.children[1].children[1] }));
assert.equal(menu.hidden, false, 'Touching a description is inside the picker');
menu.listeners.click(event({ target: pnwOption.children[1].children[1] }));
assert.equal(state.activeStyle, 'pnw');
assert.equal(menu.hidden, true, 'Selecting a nested description closes the menu');
run('openStyleMenu()');
const dismissal = event({ target: workspace });
document.listeners.pointerdown(dismissal);
assert.ok(dismissal.prevented && dismissal.stopped, 'Dismissal tap cannot place an element on the canvas');
assert.equal(menu.hidden, true);
run('openStyleMenu()');
menu.listeners.keydown(event({ key: 'Escape' }));
assert.equal(menu.hidden, true);
run('openStyleMenu()');
menu.listeners.focusout({ relatedTarget: workspace });
assert.equal(menu.hidden, true, 'Moving focus out dismisses the popup');
run('openStyleMenu()');
viewport.innerWidth = 360;
viewport.innerHeight = 640;
$('style-toggle').rect = { left: 250, top: 90, bottom: 122 };
run('positionStyleMenu()');
assert.equal(menu.style.width, '320px');
assert.equal(menu.style.left, '32px', 'Phone menu clamps to the right viewport margin');
viewport.innerWidth = 280;
run('positionStyleMenu()');
assert.equal(menu.style.width, '264px');
assert.equal(menu.style.left, '8px', 'Narrow menu retains both viewport margins');
viewport.innerWidth = 800;
viewport.innerHeight = 450;
$('style-toggle').rect = { left: 12, top: 360, bottom: 392 };
run('positionStyleMenu()');
assert.equal(menu.style.maxHeight, '348px');
assert.equal(menu.style.top, '8px', 'Low trigger opens upward rather than clipping the list');
viewport.visualViewport = { offsetLeft: 40, offsetTop: 100, width: 300, height: 400 };
$('style-toggle').rect = { left: 12, top: 110, bottom: 142 };
run('positionStyleMenu()');
assert.equal(menu.style.width, '284px');
assert.equal(menu.style.left, '48px');
assert.equal(menu.style.top, '146px');
assert.equal(menu.style.maxHeight, '346px', 'Menu respects visual viewport height');
run('closeStyleMenu(true)');
assert.equal(menu.hidden, true);
assert.equal($('style-toggle').attributes['aria-expanded'], 'false');
assert.equal($('style-toggle').focusOptions.preventScroll, true);
console.log('Style picker and Workshop regression checks passed.');
