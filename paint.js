// Shared, palette-independent paint choices.
(function(root) {
  'use strict';

  const PAPER = 'paper';

  function isPaper(element, zoneId) {
    return !!element.colorOverrides && element.colorOverrides[zoneId] === PAPER;
  }

  function resolveOverride(override, colors) {
    if (override === undefined || override === null) return null;
    if (typeof override === 'number') {
      return colors[((override % colors.length) + colors.length) % colors.length];
    }
    return override;
  }

  function resolveZone(definition, element, zoneId, colors) {
    const override = resolveOverride(element.colorOverrides && element.colorOverrides[zoneId], colors);
    if (override !== null) return override;
    const zone = (definition.colorZones || []).find(item => item.id === zoneId);
    return resolveOverride(zone ? zone.defaultPaletteSlot : 0, colors);
  }

  root.MokuriPaint = Object.freeze({ PAPER, isPaper, resolveOverride, resolveZone });
})(typeof globalThis !== 'undefined' ? globalThis : window);
