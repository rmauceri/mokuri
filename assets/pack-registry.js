// Mokuri — Pack Registry
// Central registry for content packs. Each pack bundles elements, palettes,
// presets, creative journeys, and prompts into a themed collection.
//
// Core pack is registered here. Expansion packs register themselves by
// calling registerPack() from their own JS files.

const MOKURI_PACKS = [];
const MOKURI_RELEASED_STYLE_IDS = ['core'];
const MOKURI_PRESET_SLOT_COUNT = 4;

function registerPack(manifest) {
  if (!manifest || !manifest.id) {
    console.warn('Mokuri: invalid pack manifest (missing id)');
    return;
  }
  if (MOKURI_PACKS.some(p => p.id === manifest.id)) {
    console.warn('Mokuri: duplicate pack id "' + manifest.id + '"');
    return;
  }
  MOKURI_PACKS.push(manifest);
}

function getPackById(id) {
  return MOKURI_PACKS.find(p => p.id === id) || null;
}

function getAllPacks() {
  return MOKURI_PACKS.slice();
}

function isStyleReleased(id) {
  return MOKURI_RELEASED_STYLE_IDS.includes(id);
}

function getPickerSourceElements(packId, allElements, allowActiveUnreleased) {
  const allowedPackIds = new Set(MOKURI_RELEASED_STYLE_IDS);
  if (allowActiveUnreleased && packId) allowedPackIds.add(packId);

  // Element IDs must be unique in the picker. When dev content temporarily
  // duplicates a released ID, preserve the last allowed definition because it
  // matches getElementDef()'s runtime lookup behavior.
  const byId = new Map();
  allElements.forEach(el => {
    const ownerId = el.pack || 'core';
    if (allowedPackIds.has(ownerId)) byId.set(el.id, el);
  });
  return Array.from(byId.values());
}

function getPackForElement(defId) {
  for (const pack of MOKURI_PACKS) {
    if (pack.elementIds && pack.elementIds.includes(defId)) return pack;
  }
  return getPackById('core');
}

function getPackPrompts(packId) {
  const pack = packId ? getPackById(packId) : null;
  if (pack) return pack.prompts || [];
  return MOKURI_PACKS.flatMap(p => p.prompts || []);
}

function getPackJourneys(packId) {
  const pack = packId ? getPackById(packId) : null;
  if (pack) return pack.journeys || [];
  return MOKURI_PACKS.flatMap(p => p.journeys || []);
}

function getPackPresetSlots(packId, presets) {
  const pack = getPackById(packId);
  if (!pack) console.warn('Mokuri: unknown preset pack "' + packId + '"');
  const owned = pack ? presets.filter(preset => (preset.pack || 'core') === packId) : [];
  const ordered = pack && Array.isArray(pack.presetIds) ? pack.presetIds.map(id => {
    if (!id) return null;
    const preset = owned.find(preset => preset.presetId === id);
    if (!preset) console.warn('Mokuri: missing preset "' + id + '" in style "' + packId + '"');
    return preset || null;
  }) : owned;
  return Array.from({ length: MOKURI_PRESET_SLOT_COUNT }, (_, index) => ordered[index] || null);
}

function getPackAtmospherePresets(packId) {
  const pack = packId ? getPackById(packId) : null;
  if (pack) return pack.atmospherePresets || [];
  return MOKURI_PACKS.flatMap(p => p.atmospherePresets || []);
}

function getAllAtmospherePresets() {
  return MOKURI_PACKS.flatMap(p => p.atmospherePresets || []);
}

function getCuratedPackElements(packId, allElements) {
  const pack = getPackById(packId);
  if (!pack || !pack.pickerSections) return null;

  const byId = new Map(allElements.map(el => [el.id, el]));
  const seen = new Set();
  const sections = [];
  const featured = [];

  pack.pickerSections.forEach(section => {
    const elements = [];
    (section.elementIds || []).forEach(id => {
      if (seen.has(id)) {
        console.warn('Mokuri: duplicate picker element "' + id + '" in style "' + packId + '"');
        return;
      }
      const element = byId.get(id);
      if (!element) {
        console.warn('Mokuri: missing picker element "' + id + '" in style "' + packId + '"');
        return;
      }
      seen.add(id);
      elements.push(element);
      featured.push(element);
    });
    sections.push({
      id: section.id,
      label: section.label,
      elements,
    });
  });

  return {
    sections,
    featured,
    all: allElements.slice(),
  };
}

function getPackPickerElements(packId, allElements) {
  const curated = getCuratedPackElements(packId, allElements);
  if (curated) return curated;

  const affinity = getAffinityElements(packId, allElements);
  return {
    sections: null,
    featured: affinity.featured,
    all: allElements.slice(),
  };
}

/**
 * Get elements with affinity to a pack, sorted by match strength.
 * Returns pack's own elements first, then core elements whose tags
 * overlap with the pack's affinity list (highest overlap first).
 * Elements with no tag overlap are excluded from the affinity set.
 * @param {string} packId - Pack to compute affinity for
 * @param {Array} allElements - Full MOKURI_ELEMENTS array
 * @returns {{ featured: Array, rest: Array }} featured = pack + affinity matches; rest = everything else
 */
function getAffinityElements(packId, allElements) {
  const pack = getPackById(packId);
  if (!pack) return { featured: allElements.slice(), rest: [] };

  const packElIds = new Set(pack.elementIds || []);
  const affinity = pack.affinity || [];

  const featured = [];
  const rest = [];

  // Pack's own elements first (preserve original order)
  const ownEls = [];
  const coreEls = [];
  for (const el of allElements) {
    if (packElIds.has(el.id)) {
      ownEls.push(el);
    } else if (!el.pack || el.pack === 'core' || el.pack === packId) {
      // Only include core elements and this pack's own — skip other packs' elements
      coreEls.push(el);
    }
  }

  // Score core elements by tag overlap with pack affinity
  const scored = coreEls.map(el => {
    const tags = el.tags || [];
    const overlap = tags.filter(t => affinity.includes(t)).length;
    return { el, overlap };
  });

  // Sort by overlap descending
  scored.sort((a, b) => b.overlap - a.overlap);

  // Featured: own elements + core with 2+ tag overlap (minimum affinity threshold)
  // Custom elements (e.g. custom hanko) always featured
  featured.push(...ownEls);
  for (const { el, overlap } of scored) {
    if (overlap >= 2 || el.custom) {
      featured.push(el);
    } else {
      rest.push(el);
    }
  }

  return { featured, rest };
}

// --- Core Pack ---

registerPack({
  id: 'core',
  name: 'Fūkei-ga',
  shortName: 'Fūkei-ga',
  fullName: 'Fūkei-ga 風景画',
  nameJa: '風景画',
  icon: '景',
  description: 'Landscapes, nature, architecture, and human life in the Ukiyo-e tradition',
  affinity: ['landscape', 'structural', 'atmospheric', 'figure', 'water'],
  categoryOrder: ['landscape', 'structures', 'objects', 'flora', 'fauna', 'figures'],
  elementIds: [
    // --- Landscape elements
    'mountain-distant', 'mountain-near', 'mountain-fuji-peak', 'rolling-hills',
    'farmland', 'terrace','distant-village-hills', 'stone-path', 'rock-formation',

    // --- water and atmospheric elements
    'tranquil-pond', 'gentle-waves', 'shore-waves', 'pond-edge','water-ripples',
    'flowing-stream', 'river-rapids', 'waterfall', 'waterfall-tiered', 'river-rocky',
    'full-moon', 'cloud-bank', 'cloud-wisp', 'rain-curtain', 'snow-fall', 

    // --- Structural elements
    'distant-village', 'pagoda', 'pagoda-with-trees', 'tea-house', 'teahouse-open', 'farmhouse', 'farmhouse-simple',
    'stone-wall', 'castle-wall', 'torii-gate', 'torii-detailed', 'torii-grand',
    'torii-gate', 'wooden-bridge', 'foot-bridge', 'wood-dock', 'boat-fishing', 'sail-boat', 'boat-junk', 

     // --- Object elements
    'asanoha-star', 'bamboo-fence', 'paper-lantern', 'lantern-toro', 'lantern-yukimi', 'latern-kasuga', 'koinobori-pole', 'koinobori-higoi',
   'tsukubai', 'shimenawa', 'vessel-tall', 'tsubo-jar',
   
    // --- Flora and fauna elements
    'treeline-mixed', 'treeline-pines','pine-tree','twisted-pine', 'weeping-willow', 'cherry-tree', 'cherry-tree-simple',
    'pine-bough', 'bare-branch', 'maple-branch', 'cherry-branch', 'sakura-blossom', 'ume-blossom', 
    'wisteria-vine', 'ginko-branch', 'bamboo-grove', 'susuki-grass', 'lotus-cluster', 'iris-cluster', 'chrysanthemum',

    'koi', 'koi-swim', 'koi-leaping', 'koi-overhead',
    'turtle', 'rabbit', 'rabbit-laying', 'rabbit-run', 'frog', 'frog-leaping', 'dragonfly', 'butterfly',
    'swallow-soaring', 'sparrow', 'sparrow-alert', 
    'crane-standing', 'crane-flying', 'crane-landing', 
     
    // --- Figure elements
    'traveler', 'traveler-standing','two-travelers', 'umbrella-figure', 'fisherman', 'fisherman-standing',
    'field-worker', 'field-worker-hoe', 'porter', 'boatman', 'boatman-standing', 'seated-figure', 
    'woman-umbrella','woman-kimono', 'woman-elegant', 'woman-bundle', 

   // -- Forms and Hanko elements
    'form-circle','form-oval', 'form-rectangle', 'form-square', 'form-triangle',
    'form-diamond', 'form-arch', 'form-hexagon', 'form-leaf', 'form-cloud', 'form-wave-band', 'form-pebble',
    'hanko-circle','hanko-square', 'hanko-gourd', 'hanko-oval', 'hanko-diamond', 'hanko-cloud', 'hanko-mokuri',
  ],

  paletteIds: [
    'sumi', 'edo', 'hokusai', 'hiroshige', 'sakura',
    'aki', 'yoru', 'fuyu', 'beni', 'matcha',
  ],

  presetIds: ['mountain-sunset', 'temple-view', 'farm-and-full-moon', 'cloud-peak'],

  atmospherePresets: [
    { id: 'mountain-dawn', name: 'Mountain Dawn', nameJa: '山暁', background: 'dawn', foreground: 'earth', horizon: 0.55, mist: 1, smoothHorizon: false },
    { id: 'clear-day', name: 'Clear Day', nameJa: '晴昼', background: 'day', foreground: 'grass', horizon: 0.65, mist: 0, smoothHorizon: false },
    { id: 'coastal', name: 'Coastal', nameJa: '海辺', background: 'day', foreground: 'water', horizon: 0.38, mist: 0, smoothHorizon: false },
    { id: 'golden-hour', name: 'Golden Hour', nameJa: '夕映', background: 'dusk', foreground: 'earth', horizon: 0.62, mist: 0, smoothHorizon: false },
    { id: 'snowscape', name: 'Snowscape', nameJa: '雪景', background: 'overcast', foreground: 'snow', horizon: 0.55, mist: 2, smoothHorizon: false },
    { id: 'open-paper', name: 'Open Paper', nameJa: '白紙', background: 'none', foreground: 'none', horizon: 0.62, mist: 0, smoothHorizon: false },
  ],

  journeys: [
    {
      id: 'first-print',
      title: 'Your First Print',
      titleJa: '初摺',
      prompt: 'A quiet mountain morning',
      promptType: 'scene',
      startingPreset: 0,
      featureHints: ['move', 'resize', 'carve', 'carve-level', 'palette', 'print', 'pull-print'],
      suggestedNext: 'evening-scene',
    },
    {
      id: 'evening-scene',
      title: 'Evening Scene',
      titleJa: '夕景',
      prompt: 'A calm evening by the water',
      promptType: 'scene',
      startingPreset: 1,
      featureHints: ['open-ink', 'atmosphere', 'print-2', 'choose-paper', 'pull-print', 'open-gallery', 'exit-gallery'],
      completionMessage: 'Visit the Workshop to create new art work.',
      suggestedNext: null,
    },
    {
      id: 'weather-study',
      title: 'Weather Study',
      titleJa: '天候',
      prompt: 'Rain on a quiet village',
      promptType: 'scene',
      startingPreset: null,
      featureHints: ['atmosphere', 'elements', 'carve-pattern'],
      suggestedNext: null,
    },
  ],

  prompts: [
    { id: 'misty-mountains', text: 'Misty mountains at dawn', type: 'scene' },
    { id: 'ocean-at-night', text: 'The ocean at night', type: 'scene' },
    { id: 'spring-blossoms', text: 'Spring blossoms in the wind', type: 'scene' },
    { id: 'snow-village', text: 'A village after snowfall', type: 'scene' },
    { id: 'moonlit-water', text: 'Moonlight on still water', type: 'scene' },
    { id: 'calm-evening', text: 'A calm evening', type: 'emotion' },
    { id: 'solitude', text: 'Solitude', type: 'emotion' },
    { id: 'anticipation', text: 'The moment before rain', type: 'emotion' },
    { id: 'two-colors', text: 'Only two colors', type: 'constraint' },
    { id: 'three-elements', text: 'Tell a story with three elements', type: 'constraint' },
    { id: 'no-ground', text: 'A scene without ground', type: 'constraint' },
    { id: 'turn-night', text: 'Turn this into night', type: 'transformation' },
    { id: 'add-weather', text: 'Add weather to your scene', type: 'transformation' },
    { id: 'simplify', text: 'Remove until only the essential remains', type: 'transformation' },
  ],
});
