// Pacific Northwest: coast, temperate rainforest, and the Cascades.
// Unreleased; available through the existing development-style controls.

const MOKURI_PNW_PALETTES = {
  'pnw-rainforest': {
    name: 'Rainforest', pack: 'pnw',
    colors: ['#203f36', '#4f7558', '#99a16b', '#9a6749', '#dce3d8'],
  },
  'pnw-salish-sea': {
    name: 'Salish Sea', pack: 'pnw',
    colors: ['#183d50', '#427b80', '#889da6', '#b89b76', '#e1e7df'],
  },
  'pnw-cascade-dawn': {
    name: 'Cascade Dawn', pack: 'pnw',
    colors: ['#253553', '#65869f', '#a2afb6', '#cf8f82', '#e5e7df'],
  },
  'pnw-autumn-river': {
    name: 'Autumn River', pack: 'pnw',
    colors: ['#303c38', '#527c7d', '#91945f', '#b66143', '#ded7c2'],
  },
};

// Presets: hand-curated by the user (none yet).
const MOKURI_PNW_PRESETS = [];

registerPack({
  id: 'pnw',
  name: 'Pacific Northwest',
  shortName: 'PNW',
  fullName: 'Pacific Northwest',
  icon: '\u{1f332}',
  description: 'Coast, rainforest, and Cascades: quiet motifs and expansive natural landscapes',
  affinity: ['landscape', 'flora', 'fauna', 'water', 'organic'],
  elementIds: [
    'pnw-douglas-fir', 'pnw-sword-fern', 'pnw-chinook-salmon',
    'pnw-orca', 'pnw-cascade-peak', 'pnw-driftwood-root',
    'pnw-western-redcedar', 'pnw-pacific-madrone', 'pnw-bigleaf-maple',
    'pnw-coastal-headland', 'pnw-basalt-sea-stack', 'pnw-nurse-log',
    'pnw-salal', 'pnw-oregon-grape', 'pnw-western-trillium',
    'pnw-chanterelle', 'pnw-bull-kelp', 'pnw-ochre-sea-star',
    'pnw-maple-twig', 'pnw-salal-sprig', 'pnw-trillium-profile',
    'pnw-chanterelle-single', 'pnw-sword-fern-clump', 'pnw-banana-slug',
    'pnw-woodland-mouse', 'pnw-kelp-ribbons', 'pnw-oldgrowth-cedar', 'pnw-leaning-madrone',
    'pnw-coho-turn', 'pnw-sockeye-rising', 'pnw-basalt-shore', 'pnw-gravel-beach',
    'pnw-marine-stratus', 'pnw-ridge-fog', 'pnw-douglas-fir-stand',
  ],
  pickerSections: [
    {
      id: 'rainforest', label: 'Rainforest',
      elementIds: [
        'pnw-douglas-fir', 'pnw-douglas-fir-stand', 'pnw-oldgrowth-cedar', 'treeline-pines',
        'pnw-nurse-log', 'pnw-driftwood-root',
      ],
    },
    {
      id: 'branches', label: 'Branches & Leaves',
      elementIds: [
        'pnw-bigleaf-maple', 'pnw-maple-twig', 'pnw-leaning-madrone',
        'pnw-salal', 'pnw-salal-sprig', 'pnw-oregon-grape', 'bare-branch',
      ],
    },
    {
      id: 'understory', label: 'Forest Floor',
      elementIds: [
        'pnw-sword-fern', 'pnw-sword-fern-clump', 'pnw-western-trillium', 'pnw-trillium-profile',
        'pnw-chanterelle', 'pnw-chanterelle-single', 'pnw-banana-slug', 'pnw-woodland-mouse',
      ],
    },
    {
      id: 'coast-river', label: 'Coast & River',
      elementIds: [
        'pnw-coastal-headland', 'pnw-basalt-shore', 'pnw-gravel-beach', 'pnw-basalt-sea-stack',
        'pnw-chinook-salmon', 'pnw-coho-turn', 'pnw-sockeye-rising',
        'pnw-kelp-ribbons', 'swallow-soaring', 'dragonfly',
      ],
    },
    {
      id: 'cascades', label: 'Cascades',
      elementIds: ['pnw-cascade-peak', 'mountain-distant'],
    },
    {
      id: 'water-weather', label: 'Water & Weather',
      elementIds: [
        'gentle-waves', 'water-ripples', 'flowing-stream',
        'shore-waves', 'river-rocky', 'waterfall', 'rock-formation',
        'pnw-marine-stratus', 'pnw-ridge-fog',
        'rain-curtain', 'cloud-wisp', 'cloud-bank', 'full-moon', 'snow-fall',
      ],
    },
  ],
  paletteIds: ['pnw-rainforest', 'pnw-salish-sea', 'pnw-cascade-dawn', 'pnw-autumn-river'],
  presetIds: null,
  atmospherePresets: [
    { id: 'pnw-open-paper', name: 'Open Paper', nameJa: '\u767d\u7d19', background: 'none', foreground: 'none', horizon: 0.62, mist: 0, smoothHorizon: false },
    { id: 'pnw-coastal-fog', name: 'Coastal Fog', nameJa: '\u6d77\u9727', background: 'overcast', foreground: 'water', horizon: 0.62, mist: 1, smoothHorizon: false },
    { id: 'pnw-forest-rain', name: 'Forest Rain', nameJa: '\u68ee\u306e\u96e8', background: 'overcast', foreground: 'earth', horizon: 0.75, mist: 0, smoothHorizon: false },
    { id: 'pnw-alpine-dawn', name: 'Alpine Dawn', nameJa: '\u5c71\u306e\u6681', background: 'dawn', foreground: 'none', horizon: 0.72, mist: 0, smoothHorizon: false },
  ],
  journeys: [],
  prompts: [
    { id: 'pnw-one-frond', text: 'One fern frond, with room to breathe', type: 'scene' },
    { id: 'pnw-salmon-return', text: 'A salmon turns toward its home river', type: 'scene' },
    { id: 'pnw-sound-passage', text: 'A swallow passes over quiet water', type: 'scene' },
    { id: 'pnw-ridgeline', text: 'Old firs frame a distant snowfield', type: 'scene' },
    { id: 'pnw-driftwood', text: 'Driftwood and a single fern', type: 'scene' },
    { id: 'pnw-outer-coast', text: 'A sea stack stands against a distant wooded headland', type: 'scene' },
    { id: 'pnw-cedar-shelter', text: 'A fallen log rests beneath a spreading cedar', type: 'scene' },
    { id: 'pnw-madrone-light', text: 'Light catches the peeling bark of a madrone', type: 'scene' },
    { id: 'pnw-maple-bough', text: 'Three broad maple leaves frame an open sky', type: 'scene' },
    { id: 'pnw-forest-offerings', text: 'Salal berries hang above a small cluster of chanterelles', type: 'scene' },
    { id: 'pnw-spring-understory', text: 'A white trillium opens beside an Oregon grape leaf', type: 'scene' },
    { id: 'pnw-tidepool-drift', text: 'Kelp bends with the tide beside dark basalt', type: 'scene' },
    { id: 'pnw-two-inks', text: 'One subject, two inks, and unprinted paper', type: 'constraint' },
    { id: 'pnw-small-motif', text: 'Build a complete print with no more than three elements', type: 'constraint' },
  ],
});
