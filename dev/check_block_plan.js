// Run with Node.js: node dev\check_block_plan.js
(async function () {
  'use strict';
  if (typeof require === 'function') {
    require('..\\paint.js');
    require('..\\block-plan-engine.js');
  }

  const engine = globalThis.MokuriBlockPlan;
  const identity = [1, 0, 0, 1, 0, 0];
  const shape = 'M2 3 L14 3 L2 10 Z';
  let checks = 0;

  function near(actual, expected, label) {
    if (Math.abs(actual - expected) > 0.00005) {
      throw new Error(`${label}: expected ${expected}, got ${actual}`);
    }
    checks++;
  }

  function multiply(a, b) {
    return [
      a[0] * b[0] + a[2] * b[1],
      a[1] * b[0] + a[3] * b[1],
      a[0] * b[2] + a[2] * b[3],
      a[1] * b[2] + a[3] * b[3],
      a[0] * b[4] + a[2] * b[5] + a[4],
      a[1] * b[4] + a[3] * b[5] + a[5],
    ];
  }

  function transform(value) {
    let result = identity;
    for (const match of value.matchAll(/(translate|scale|rotate)\(([^)]*)\)/g)) {
      const values = match[2].trim().split(/[\s,]+/).map(Number);
      let next;
      if (match[1] === 'translate') {
        next = [1, 0, 0, 1, values[0], values[1] || 0];
      } else if (match[1] === 'scale') {
        next = [values[0], 0, 0, values[1] === undefined ? values[0] : values[1], 0, 0];
      } else {
        const angle = values[0] * Math.PI / 180;
        next = [Math.cos(angle), Math.sin(angle), -Math.sin(angle), Math.cos(angle), 0, 0];
      }
      result = multiply(result, next);
    }
    return result;
  }

  function visiblePaths(svg, includeImages = false) {
    const stack = [{ matrix: identity, hidden: false }];
    const paths = [];
    for (const tag of svg.matchAll(/<(\/?)([\w:-]+)\b([^>]*?)(\/?)>/g)) {
      if (tag[1]) {
        stack.pop();
        continue;
      }
      const parent = stack[stack.length - 1];
      const attribute = name => {
        const match = tag[3].match(new RegExp(`\\b${name}="([^"]*)"`));
        return match ? match[1] : '';
      };
      const state = {
        matrix: multiply(parent.matrix, transform(attribute('transform'))),
        hidden: parent.hidden || tag[2] === 'defs',
        masks: [...(parent.masks || []), ...(attribute('mask') ? [attribute('mask')] : [])],
      };
      if (!state.hidden && (tag[2] === 'path' || (includeImages && tag[2] === 'image'))) {
        paths.push({ d: tag[2] === 'image' ? '__image__' : attribute('d'),
          matrix: state.matrix, masks: state.masks });
      }
      if (!tag[4]) stack.push(state);
    }
    return paths;
  }

  function point(path, x, y) {
    const m = path.matrix;
    return { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
  }

  for (const orientation of ['portrait', 'landscape']) {
    for (const rotation of [0, 90, -90]) {
      const plan = engine.createPlan({
        composition: {
          paperW: 100, paperH: 80,
          elements: [{
            id: 1, defId: 'asymmetric', x: 25, y: 20,
            scaleX: 1.2, scaleY: 0.8, rotation: 17, carveLevel: 0,
          }],
        },
        definitions: [{
          id: 'asymmetric', name: 'Asymmetric', viewBox: '0 0 20 20',
          colorZones: [{ id: 'body', defaultPaletteSlot: 0 }],
          carveLevels: [{ paths: [{ d: shape, type: 'fill', zone: 'body' }] }],
        }],
        layout: {
          sourceWidth: 100, sourceHeight: 80, placementMode: 'margin',
          paperPreset: '8x10', marginPreset: 'standard',
          blockOrientation: orientation, paperOrientation: orientation,
          compositionRotation: rotation,
        },
      });
      // An off-center layout catches accidental mirroring around the page center.
      plan.layout.paper.x += 0.1;
      plan.layout.image.x += 0.1;
      const block = plan.blocks[0];
      const image = plan.layout.image;
      const width = plan.layout.block.width;
      const radians = 17 * Math.PI / 180;
      const sourceX = 25 - 9.6 * Math.cos(radians) + 5.6 * Math.sin(radians);
      const sourceY = 20 - 9.6 * Math.sin(radians) - 5.6 * Math.cos(radians);
      const rotated = rotation === 90
        ? { x: 80 - sourceY, y: sourceX }
        : rotation === -90 ? { x: sourceY, y: 100 - sourceX }
          : { x: sourceX, y: sourceY };
      const sourceWidth = rotation ? 80 : 100;
      const sourceHeight = rotation ? 100 : 80;
      const scale = Math.min(image.width / sourceWidth, image.height / sourceHeight);
      const expectedX = image.x + (image.width - sourceWidth * scale) / 2 + rotated.x * scale;
      const expectedY = image.y + (image.height - sourceHeight * scale) / 2 + rotated.y * scale;

      for (const view of ['keep', 'carve-away', 'proof', 'paper-mask']) {
        for (const crop of [undefined, 'master']) {
          const output = method => visiblePaths(engine.buildMasterSvg(plan, block.id, {
            method, view, crop, annotations: false,
          }));
          const carbonPaths = output('carbon');
          const hanshitaPaths = output('hanshita');
          const carbon = point(carbonPaths.find(path => path.d === shape), 2, 3);
          const hanshita = point(hanshitaPaths.find(path => path.d === shape), 2, 3);
          near(carbon.x, expectedX, `${view}: direct transfer matches composition`);
          near(carbon.y, expectedY, `${view}: direct transfer preserves vertical position`);
          near(width - hanshita.x, carbon.x, `${view}: face-down hanshita matches carbon`);
          near(hanshita.y, carbon.y, `${view}: hanshita preserves vertical position`);
          const kento = carbonPaths.filter(path => path.d !== shape);
          const hanshitaKento = hanshitaPaths.filter(path => path.d !== shape);
          near(hanshitaKento.length, kento.length, `${view}: kento count`);
          kento.forEach((path, index) => {
            const direct = point(path, 1, 2);
            const transferred = point(hanshitaKento[index], 1, 2);
            near(width - transferred.x, direct.x, `${view}: transferred kento x`);
            near(transferred.y, direct.y, `${view}: transferred kento y`);
          });
        }
      }
      for (const method of ['carbon', 'hanshita']) {
        const svg = engine.buildMasterSvg(plan, block.id, { method, view: 'physical-proof' });
        const proof = point(visiblePaths(svg).find(path => path.d === shape), 2, 3);
        near(proof.x, image.x * 2 + image.width - expectedX, 'Physical Proof matches final print');
        near(proof.y, expectedY, 'Physical Proof preserves vertical position');
        const cropped = engine.buildMasterSvg(plan, block.id, {
          method, view: 'physical-proof', crop: 'paper', annotations: false,
        });
        const viewBox = cropped.match(/\bviewBox="([^"]+)"/)[1].split(' ').map(Number);
        const paper = plan.layout.paper;
        [paper.x, paper.y, paper.width, paper.height].forEach((value, index) =>
          near(viewBox[index], value, 'Guide proof crops to the paper without changing geometry')
        );
        const croppedPoint = point(visiblePaths(cropped).find(path => path.d === shape), 2, 3);
        near(croppedPoint.x, proof.x, 'Guide proof preserves normal-reading x');
        near(croppedPoint.y, proof.y, 'Guide proof preserves normal-reading y');
      }
      block.role = 'paper';
      for (const method of ['carbon', 'hanshita']) {
        const paths = visiblePaths(engine.buildMasterSvg(plan, block.id, { method, view: 'keep' }));
        const mask = point(paths.find(path => path.d === shape), 2, 3);
        near(method === 'hanshita' ? width - mask.x : mask.x, expectedX, 'Paper-role transfer');
        const proof = engine.buildMasterSvg(plan, block.id, { method, view: 'physical-proof' });
        near(visiblePaths(proof).length, 0, 'Physical Proof excludes paper roles');
      }
    }
  }
  if (typeof require === 'function') {
    const assert = require('node:assert/strict');
    const fs = require('node:fs');
    const path = require('node:path');
    const source = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
    const functionSource = name => {
      let start = source.indexOf(`function ${name}(`);
      if (source.slice(start - 6, start) === 'async ') start -= 6;
      const next = source.slice(start + 1).search(/\n(?:async )?function /);
      return source.slice(start, next < 0 ? undefined : start + 1 + next);
    };
    const printLayout = new Function('MokuriBlockPlan', '_blockPlan', '_blockPlanTransfer', `
      const BLOCK_PLAN_PRINT_BUFFER = 0.125;
      const BLOCK_PLAN_GUIDE_MARGIN = 0.5;
      const BLOCK_PLAN_PRINT_OVERLAP = 0.5;
      ${source.slice(
        source.indexOf('function blockPlanPageVariants('),
        source.indexOf('function blockPlanOutputSummary(')
      )}
      return calculateBlockPlanPrintLayout('letter');
    `);
    const customPlan = (width, height, orientation) => engine.createPlan({
      composition: { paperW: 700, paperH: 500, elements: [] },
      layout: {
        paperPreset: 'custom', customPaper: { widthIn: width, heightIn: height },
        placementMode: 'margin', marginPreset: 'standard',
        blockOrientation: orientation, paperOrientation: orientation,
      },
    });
    for (const orientation of ['portrait', 'landscape']) {
      for (const [width, height] of [[7, 5], [5, 7], [177.8 / 25.4, 127 / 25.4]]) {
        const plan = customPlan(width, height, orientation);
        near(plan.layout.paper.width, width, 'Custom paper preserves the entered width');
        near(plan.layout.paper.height, height, 'Custom paper preserves the entered height');
        assert.equal(plan.layout.registration.edge, height > width ? 'right' : 'bottom');
      }
    }
    const horizontalPaper = customPlan(7, 5, 'portrait');
    near(horizontalPaper.layout.image.width / horizontalPaper.layout.image.height, 7 / 5,
      'Horizontal composition remains aspect-correct on landscape paper and a portrait block');
    for (const method of ['hanshita', 'carbon']) {
      const output = printLayout(engine, horizontalPaper, method);
      assert.equal(output.type, 'single');
      assert.equal(output.page.orientation, 'portrait');
      assert.equal(output.pageCount, 1);
      assert.ok(output.bounds.width > 7 && output.bounds.width < output.frame.transfer.width,
        'Portrait Letter retains the paper width and complete kento geometry without scaling');
      assert.ok(output.bounds.height > 5 && output.bounds.height < output.frame.transfer.height);
    }
    assert.throws(() => customPlan(10, 8.5, 'portrait'), /insufficient room for kento/,
      'Custom dimensions are not silently swapped to fit a block');
    assert.doesNotThrow(() => customPlan(10, 8.5, 'landscape'));
    const preset = engine.createPlan({
      composition: { paperW: 700, paperH: 500, elements: [] },
      layout: { paperPreset: '5x7', blockOrientation: 'landscape', paperOrientation: 'landscape' },
    });
    near(preset.layout.paper.width, 7, 'Standard presets still follow the selected orientation');
    near(preset.layout.paper.height, 5, 'Standard presets still follow the selected orientation');
    const rectangle = 'M0 0 H20 V20 H0 Z';
    const patch = 'M10 0 H20 V20 H10 Z';
    const reveal = 'M0 5 H6 V15 H0 Z';
    const authoredLine = 'M4 4 L16 16';
    const keyDefinition = {
      id: 'key-fixture', name: 'Key Fixture', viewBox: '0 0 20 20',
      colorZones: [
        { id: 'body', defaultPaletteSlot: 0 },
        { id: 'patch', defaultPaletteSlot: 1 },
        { id: 'paper', defaultPaletteSlot: 2 },
      ],
      carveLevels: [{ paths: [
        { d: rectangle, type: 'fill', zone: 'body' },
        { d: patch, type: 'fill', zone: 'patch' },
        { d: reveal, type: 'fill', zone: 'paper' },
        { d: authoredLine, type: 'stroke', zone: 'body', strokeWidth: 0.8 },
      ] }],
    };
    const keyPlan = rotation => engine.createPlan({
      composition: {
        paperW: 100, paperH: 80, background: 'day',
        elements: [
          {
            id: 1, defId: 'key-fixture', x: 40, y: 40, scaleX: -1.4, scaleY: 0.7,
            rotation: 30, carveStrokes: [{
              tool: 'fine', points: [{ x: 2, y: 2, pressure: 1 }, { x: 18, y: 18, pressure: 1 }],
            }],
          },
          { id: 2, defId: 'key-fixture', x: 45, y: 40, scaleX: 1, scaleY: 1 },
        ],
      },
      definitions: [keyDefinition],
      palette: ['#335577', '#aa6633', '#eeeeee'],
      paperRevealColors: ['#eeeeee'],
      layout: {
        paperPreset: 'custom', customPaper: { widthIn: 7, heightIn: 5 },
        placementMode: 'margin', marginPreset: 'standard',
        blockOrientation: 'portrait', compositionRotation: rotation,
      },
    });
    const keyOptions = {
      view: 'key-block', idPrefix: 'key-check', guides: false, annotations: false,
      keyBlockMasks: new Map([[1, {
        bounds: { x: 0, y: 0, width: 100, height: 80 },
        url: 'data:image/png;base64,AAAA', interiorUrls: ['data:image/png;base64,AQAA'],
      }]]),
      keyBlock: {
        included: false, widthMm: 0.5, color: '#123456', excludedElementIds: [2],
        defaultContourMode: 'all',
      },
    };
    for (const rotation of [0, 90, -90]) {
      const plan = keyPlan(rotation);
      const snapshot = JSON.stringify(plan);
      const proofOptions = { view: 'physical-proof', idPrefix: 'unchanged-proof' };
      const original = engine.buildMasterSvg(plan, null, proofOptions);
      const key = engine.buildMasterSvg(plan, null, keyOptions);
      assert.deepEqual(engine.getKeyBlockElements(plan).map(element => element.id), [1, 2],
        'Only filled, non-paper element sources are offered, not atmosphere');
      const filtered = key.match(/<g filter="[^"]+">([\s\S]*?)<\/g>/)[1];
      assert.ok(filtered.includes('href="data:image/png;base64,AAAA"'));
      assert.ok(key.includes('href="data:image/png;base64,AQAA"'),
        'Interior outlines are added separately, retaining the outside reference');
      assert.equal((key.match(/<filter /g) || []).length, 2,
        'Outside and centered interior contours have separate physical-width filters');
      assert.equal(filtered.includes(reveal), false);
      assert.equal(filtered.includes(authoredLine), false, 'Authored strokes are not copied into the key');
      assert.ok(key.includes('flood-color="#123456"'), 'Key ink is independent of source colors');
      assert.ok(key.includes('mask="url(#key-check-key-element-1-coverage)"'));
      const keyImages = visiblePaths(key, true).filter(path => path.d === '__image__');
      assert.equal(keyImages[0].masks.some(mask => mask.includes('-coverage')), false,
        'Outside borders are not removed when their edge zones become Paper Reveal');
      assert.ok(keyImages[0].masks.some(mask => mask.includes('-element-1-mask')),
        'Outside borders still respect later-element occlusion and carving');
      assert.ok(keyImages[1].masks.some(mask => mask.includes('-coverage')),
        'Interior outlines remain clipped to ordered ink coverage');
      assert.ok(key.includes('mask="url(#key-check-key-element-1-mask)"'),
        'Existing occlusion and carving masks apply outside the filtered silhouette');
      assert.ok(key.includes('fill="#000"') && key.includes('key-check-key-element-1-run-0-mask'),
        'Paper Reveal still clips interior lines without becoming interior contour geometry');
      assert.ok(key.includes(plan.carveCuts[0].d), 'Carve cuts survive key generation');
      const fit = key.match(/<g transform="[^"]*scale\(([\d.]+) ([\d.]+)\)[^"]*">/);
      const scales = [Number(fit[1]), Number(fit[2])];
      if (rotation) scales.reverse();
      assert.ok(key.includes('<feFuncA type="discrete" tableValues="0 1"/>'),
        'Binary alpha normalization precedes edge extraction, suppressing antialiased seams');
      const offsets = Array.from(key.matchAll(/<feOffset in="[^"]+-contour-solid" dx="([^"]+)" dy="([^"]+)"/g))
        .map(match => [Number(match[1]) * scales[0] * 25.4, Number(match[2]) * scales[1] * 25.4]);
      offsets.forEach(([x, y]) =>
        near(Math.hypot(x, y), 0.5, 'Contour radius remains physical after composition/element transforms')
      );
      assert.equal(key.includes('-contour-interior-solid'), false,
        'Prepared interior bands are tinted without screen-resolution erosion or alpha thresholding');
      for (let angle = 0; angle < Math.PI; angle += Math.PI / 100) {
        const thickness = Math.max(...offsets.map(([x, y]) =>
          x * Math.cos(angle) + y * Math.sin(angle)
        ));
        assert.ok(thickness >= 0.49 && thickness <= 0.50001,
          'Sampled contour thickness is within 2% on straight edges at every orientation');
      }
      const wider = engine.buildMasterSvg(plan, null, {
        ...keyOptions, keyBlock: { ...keyOptions.keyBlock, widthMm: 1 },
      });
      const widerOffset = wider.match(/<feOffset in="[^"]+" dx="([^"]+)"/);
      near(Number(widerOffset[1]) * scales[0] * 25.4, 1, 'Changing line width changes physical geometry');
      const composite = engine.buildMasterSvg(plan, null, {
        ...keyOptions, view: 'key-composite', includedBlockIds: [],
      });
      assert.equal(composite.includes('fill="#335577"'), false,
        'Excluded color blocks stay absent while the key can be studied alone');
      assert.equal(JSON.stringify(plan), snapshot, 'Study generation never changes production records or blocks');
      assert.equal(engine.buildMasterSvg(plan, null, {
        ...proofOptions, keyBlock: keyOptions.keyBlock,
      }), original, 'Physical Proof leaves an unrequested key out');
      const withKey = engine.buildMasterSvg(plan, null, {
        ...proofOptions, keyBlock: keyOptions.keyBlock, includeKeyBlock: true,
        keyBlockMasks: keyOptions.keyBlockMasks,
      });
      assert.ok(withKey.includes('flood-color="#123456"'),
        'Included key ink appears in the Physical Proof');
      const descriptor = engine.getKeyBlock(plan, keyOptions.keyBlock);
      assert.equal(descriptor.defaultPrint, false);
      assert.equal(descriptor.role, 'key');
      for (const method of ['carbon', 'hanshita']) {
        for (const view of ['keep', 'carve-away', 'proof']) {
          const master = engine.buildMasterSvg(plan, descriptor.id, {
            ...keyOptions, method, view, crop: 'master',
          });
          const matchingBlock = plan.blocks.find(block => block.role === 'ink'
            && plan.records.some(record => record.d === rectangle && block.recordIds.includes(record.id)));
          const standard = engine.buildMasterSvg(plan, matchingBlock.id, {
            method, view, crop: 'master',
          });
          const keyPath = visiblePaths(master, true).find(path => path.d === '__image__');
          const colorPath = visiblePaths(standard).find(path => path.d === rectangle);
          const record = plan.records.find(record => record.d === rectangle && record.elementId === 1);
          const sourcePoint = point({ matrix: transform(record.transform) }, 2, 3);
          const keyPoint = point(keyPath, sourcePoint.x, sourcePoint.y);
          const colorPoint = point(colorPath, 2, 3);
          near(keyPoint.x, colorPoint.x, 'Key transfer horizontal placement matches color blocks');
          near(keyPoint.y, colorPoint.y, 'Key transfer vertical placement matches color blocks');
          assert.equal(master.match(/viewBox="([^"]+)"/)[1], standard.match(/viewBox="([^"]+)"/)[1],
            'Key and color masters use identical physical crop and kento bounds');
          assert.ok(master.includes(`flood-color="${view === 'keep' ? '#5f5f5f'
            : view === 'carve-away' ? '#ffffff' : '#123456'}"`),
            'Key supports block surface, carve-away and isolated ink views');
        }
      }
      const ids = Array.from(key.matchAll(/\bid="([^"]+)"/g), match => match[1]);
      assert.equal(new Set(ids).size, ids.length);
      for (const reference of key.matchAll(/url\(#([^)]+)\)/g)) {
        assert.ok(ids.includes(reference[1]), 'Every key mask/filter reference resolves');
      }
    }
    const framePlan = keyPlan(0);
    const frame = engine.buildMasterSvg(framePlan, null, {
      ...keyOptions, keyBlock: { ...keyOptions.keyBlock, frame: true, excludedElementIds: [1, 2] },
    });
    assert.equal(frame.includes('<filter '), false, 'Frame-only studies need no element contours');
    const frameRect = frame.match(/<rect x="([^"]+)" y="([^"]+)" width="([^"]+)" height="([^"]+)" fill="none" stroke="#123456" stroke-width="([^"]+)"/);
    const [x, y, width, height, strokeWidth] = frameRect.slice(1).map(Number);
    near(x - strokeWidth / 2, framePlan.layout.image.x, 'Frame remains inside image left edge');
    near(y - strokeWidth / 2, framePlan.layout.image.y, 'Frame remains inside image top edge');
    near(x + width + strokeWidth / 2, framePlan.layout.image.x + framePlan.layout.image.width,
      'Frame remains inside image right edge');
    near(y + height + strokeWidth / 2, framePlan.layout.image.y + framePlan.layout.image.height,
      'Frame remains inside image bottom edge');
    assert.throws(() => engine.buildMasterSvg(framePlan, 'key-block', {
      view: 'keep', keyBlock: { excludedElementIds: [1, 2] },
    }), /Key Block is empty/);
    assert.throws(() => engine.normalizeKeyBlockSettings({ widthMm: NaN }), /line width/);
    assert.throws(() => engine.normalizeKeyBlockSettings({ color: 'red' }), /hex color/);
    assert.throws(() => engine.normalizeKeyBlockSettings({ excludedElementIds: {} }), /selection/);
    const restored = engine.normalizeKeyBlockSettings(JSON.parse(JSON.stringify(keyOptions.keyBlock)));
    assert.deepEqual(restored.excludedElementIds, [2]);
    const maskPixels = rows => {
      const data = new Uint8ClampedArray(rows.length * rows[0].length * 4);
      rows.forEach((row, y) => Array.from(row).forEach((pixel, x) => {
        data[(y * row.length + x) * 4 + 3] = pixel === '#' ? 255 : pixel === '~' ? 191 : 0;
      }));
      return data;
    };
    const normalizeRows = (rows, outer, minSpan = 0) => {
      const data = engine.normalizeKeyBlockMask(maskPixels(rows), rows[0].length, rows.length, outer, minSpan);
      return rows.map((row, y) => Array.from(row, (_, x) =>
        data[(y * row.length + x) * 4 + 3] ? '#' : '.'
      ).join(''));
    };
    const closed = ['.....', '.###.', '.#.#.', '.###.', '.....'];
    assert.deepEqual(normalizeRows(closed, false), closed, 'Openings mode preserves enclosed holes');
    assert.deepEqual(normalizeRows(closed, true),
      ['.....', '.###.', '.###.', '.###.', '.....'], 'Outside-only fills enclosed holes before contouring');
    assert.deepEqual(normalizeRows(closed, false, 2), normalizeRows(closed, true),
      'Sub-width pinholes do not become circular interior outlines');
    const structural = ['.........', '.#######.', '.#.....#.', '.#######.', '.........'];
    assert.deepEqual(normalizeRows(structural, false, 2), structural,
      'Long narrow structural openings survive pinhole removal');
    assert.deepEqual(normalizeRows(closed, false, 1), closed,
      'Openings at the minimum span remain eligible');
    const notch = ['.....', '.#.#.', '.#.#.', '.###.', '.....'];
    assert.deepEqual(normalizeRows(notch, true), notch, 'Open indentations remain exterior boundaries');
    const diagonal = ['.....', '..##.', '.#.#.', '.###.', '.....'];
    assert.deepEqual(normalizeRows(diagonal, true), diagonal, 'Diagonal openings stay connected to the exterior');
    assert.deepEqual(normalizeRows(diagonal, false, 2), diagonal,
      'Pinhole filtering never fills exterior-connected gaps');
    const specks = ['.........', '.#..####.', '....####.', '.........'];
    assert.deepEqual(normalizeRows(specks, false, 2),
      ['.........', '....####.', '....####.', '.........'],
      'Isolated sub-width ink specks do not become circular interior contours');
    assert.deepEqual(normalizeRows(specks, true), specks,
      'Interior filtering leaves the validated outside silhouette unchanged');
    const bandRows = ['.......', '.#####.', '.#####.', '.#####.', '.#####.', '.#####.', '.......'];
    const band = engine.keyBlockContourMask(maskPixels(bandRows), 7, 7, 1);
    const bandAlpha = (x, y) => band[(y * 7 + x) * 4 + 3];
    assert.equal(bandAlpha(0, 0), 0);
    assert.equal(bandAlpha(3, 3), 0);
    for (let x = 1; x <= 5; x++) assert.equal(bandAlpha(x, 1), 255,
      'A straight contour is a continuous band, not sampled circular dots');
    const fractionalBand = engine.keyBlockContourMask(maskPixels(bandRows), 7, 7, 0.5);
    assert.equal(fractionalBand[(1 * 7 + 3) * 4 + 3], 128,
      'Fractional physical widths retain partial alpha instead of disappearing below one pixel');
    assert.throws(() => engine.keyBlockContourMask(new Uint8ClampedArray(4), 1, 1, 0), /pixel data/);
    const leftRegion = Array.from({ length: 14 }, (_, y) =>
      y >= 1 && y <= 12 ? '.' + '#'.repeat(12) + '.'.repeat(13) : '.'.repeat(26));
    const rightRegion = leftRegion.map(row => row.includes('#')
      ? '.'.repeat(13) + '#'.repeat(12) + '.' : row);
    const fullBand = engine.keyBlockInteriorMask(
      [maskPixels(leftRegion), maskPixels(rightRegion)], 26, 14, 4
    );
    const inkColumns = y => Array.from({ length: 26 }, (_, x) =>
      fullBand[(y * 26 + x) * 4 + 3] === 255 ? x : null
    ).filter(x => x !== null);
    assert.deepEqual(inkColumns(6), [1, 2, 3, 4, 11, 12, 13, 14, 21, 22, 23, 24],
      'Shared seam is four pixels total; both exposed outer sides also receive four pixels');
    const isolatedBand = engine.keyBlockInteriorMask([maskPixels(leftRegion)], 26, 14, 2);
    const rowAlpha = x => isolatedBand[(6 * 26 + x) * 4 + 3];
    assert.deepEqual([1, 2, 3, 10, 11, 12].map(rowAlpha), [255, 255, 0, 0, 255, 255],
      'Single ink regions retain the full nominal width against paper on either side');
    assert.throws(() => engine.keyBlockInteriorMask([], 1, 1, 1), /region pixel data/);
    const separate = ['........', '.##..##.', '.##..##.', '........'];
    assert.deepEqual(normalizeRows(separate, true), separate, 'Separate components are not joined across background');
    assert.deepEqual(normalizeRows(['.....', '.#~#.', '.#~#.', '.###.', '.....'], false),
      ['.....', '.###.', '.###.', '.###.', '.....'], 'Partially covered interior seams normalize to solid coverage');
    assert.deepEqual(normalizeRows(['...', '...', '...'], true), ['...', '...', '...']);
    assert.throws(() => engine.normalizeKeyBlockMask(new Uint8ClampedArray(1), 1, 1, true), /pixel data/);
    assert.throws(() => normalizeRows(closed, false, NaN), /pixel data/);
    assert.throws(() => engine.normalizeKeyBlockSettings({ defaultContourMode: 'random' }), /contour mode/);
    const modes = engine.normalizeKeyBlockSettings({
      defaultContourMode: 'outer', excludedElementIds: [2],
    });
    assert.equal(engine.getKeyBlockElementMode(modes, 1), 'outer');
    assert.equal(engine.getKeyBlockElementMode(modes, 2), 'none', 'Checkbox exclusions suppress one instance');
    assert.equal(engine.getKeyBlockElementMode(modes, 4), 'outer', 'Unspecified elements inherit the global default');
    const savedModes = engine.normalizeKeyBlockSettings(JSON.parse(JSON.stringify(modes)));
    assert.deepEqual(savedModes, modes);
    const outsideOptions = {
      ...keyOptions, keyBlock: { ...keyOptions.keyBlock, defaultContourMode: 'outer' },
    };
    assert.throws(() => engine.buildMasterSvg(framePlan, null, {
      ...outsideOptions, keyBlockMasks: undefined,
    }), /prepared silhouette/);
    const silhouette = engine.getKeyBlockSilhouette(framePlan, 1);
    assert.ok(silhouette.svg.includes(rectangle) && silhouette.svg.includes(patch));
    assert.ok(silhouette.svg.includes(reveal),
      'Paper-role regions contribute to the whole-element outside shape, not its printed ink');
    assert.equal(silhouette.svg.includes(authoredLine), false);
    const interiorSvg = silhouette.interiorSvgs.join('');
    assert.ok(interiorSvg.includes('key-source-0-element-0-run-0-mask')
      && interiorSvg.includes(`d="${reveal}"`),
    'Interior references apply ordered Paper Reveal before contour extraction');
    assert.equal(silhouette.interiorSvgs.length, 2,
      'Different ink blocks retain separate interior regions instead of losing their shared boundary');
    assert.equal(interiorSvg.includes(authoredLine), false);
    assert.equal(interiorSvg.includes(framePlan.carveCuts[0].d), false,
      'Freehand carving does not create synthetic interior boundaries');
    assert.equal(interiorSvg.includes('clip-path='), false,
      'Interior references do not invent an edge at the composition crop');
    const preparedMasks = new Map([[1, {
      bounds: { x: 0, y: 0, width: 100, height: 80 },
      url: 'data:image/png;base64,AAAA',
    }]]);
    const outsideSvg = engine.buildMasterSvg(framePlan, null, {
      ...outsideOptions, keyBlockMasks: preparedMasks,
    });
    assert.ok(outsideSvg.includes('<image '), 'Outside-only uses the prepared hole-filled silhouette');
    assert.throws(() => engine.buildMasterSvg(framePlan, null, {
      ...keyOptions, keyBlockMasks: preparedMasks,
    }), /mask is invalid/, 'Interior mode cannot silently fall back to an outside-only mask');
    assert.equal(outsideSvg.includes('key-check-key-element-1-coverage'), false,
      'Outside-only borders cover the full form rather than only its existing ink zones');
    assert.equal(JSON.stringify(framePlan), JSON.stringify(keyPlan(0)),
      'Preparing silhouette sources does not change production geometry');
    const koiDefinitions = require('node:vm').runInNewContext(
      fs.readFileSync(path.join(__dirname, '..', 'assets', 'kacho-elements.js'), 'utf8')
        + '\nMOKURI_KACHOE_ELEMENTS;',
      { console, MOKURI_ELEMENTS: [] }
    );
    const koiDefinition = koiDefinitions.find(definition => definition.id === 'koi-above');
    const koiComposition = {
      paperW: 500, paperH: 500,
      elements: [{
        id: 1, defId: 'koi-above', x: 309.56, y: 331.47,
        scaleX: 0.4411, scaleY: 0.4411, carveLevel: 2,
        colorOverrides: { body: '#1a1a1a', scales: '#f5f0e1', accent: '#f5f0e1' },
      }],
    };
    const makeKoiPlan = paperRevealColors => engine.createPlan({
      composition: koiComposition, definitions: [koiDefinition], paperRevealColors,
      layout: { paperPreset: '8x8', placementMode: 'margin', marginPreset: 'none' },
    });
    const koiInk = makeKoiPlan([]);
    const koiReveal = makeKoiPlan(['#f5f0e1']);
    const koiSilhouette = engine.getKeyBlockSilhouette(koiReveal, 1).svg;
    assert.equal(koiSilhouette, engine.getKeyBlockSilhouette(koiInk, 1).svg,
      'Koi outside shape is invariant when scale/fin zones become Paper Reveal');
    assert.equal((koiSilhouette.match(/<path /g) || []).length,
      koiReveal.records.filter(record => record.type === 'fill').length,
      'The koi source includes its complete multi-zone filled form, not isolated ink fin rays');
    const koiProof = engine.buildMasterSvg(koiReveal, null, { view: 'physical-proof' });
    assert.equal(koiProof.includes('fill="#f5f0e1"'), false,
      'Including Paper Reveal in the outside reference never turns it into printing ink');
    const koiMasks = new Map([[1, preparedMasks.get(1)]]);
    const koiOutsideOptions = {
      view: 'key-block', guides: false, annotations: false,
      keyBlock: { defaultContourMode: 'outer' }, keyBlockMasks: koiMasks,
      idPrefix: 'koi-outline',
    };
    assert.equal(engine.buildMasterSvg(koiReveal, null, koiOutsideOptions),
      engine.buildMasterSvg(koiInk, null, koiOutsideOptions),
      'The rendered Koi outside border, not just its reference source, is invariant to Paper Reveal');
    const swallow = koiDefinitions.find(definition => definition.id === 'swallow-flight');
    const swallowPlan = engine.createPlan({
      composition: {
        paperW: 500, paperH: 500,
        elements: [{
          id: 2, defId: swallow.id, x: 136.5225, y: 175.0552,
          scaleX: 0.4034, scaleY: 0.4034, rotation: 14.0492, carveLevel: 2,
          colorOverrides: { marking: 3, belly: 3, accent: '#d4a030' },
        }],
      },
      definitions: [swallow],
      palette: ['#4a5560', '#a8b8c4', '#7a6048', '#d8d4cc', '#6a7a7a'],
      paperRevealColors: ['#d8d4cc'],
      layout: { paperPreset: '8x8', placementMode: 'margin', marginPreset: 'standard' },
    });
    const swallowSource = engine.getKeyBlockSilhouette(swallowPlan, 2);
    const swallowPaper = swallowPlan.blocks.filter(block => block.role === 'paper')
      .flatMap(block => block.recordIds);
    assert.ok(swallowPaper.length > 0);
    assert.ok(swallowPlan.records.filter(record => swallowPaper.includes(record.id) && record.type === 'fill')
      .every(record => swallowSource.interiorSvgs.some(svg => svg.includes(record.d))),
    'Swallow belly/marking geometry participates in interior knockout, not just raw path pinholes');
    const swallowInkPlan = structuredClone(swallowPlan);
    swallowInkPlan.blocks.forEach(block => { block.role = 'ink'; });
    const swallowInkSource = engine.getKeyBlockSilhouette(swallowInkPlan, 2);
    assert.equal(swallowInkSource.svg, swallowSource.svg,
      'Changing Chalk to Ink leaves the outside reference invariant');
    assert.ok(swallowInkSource.interiorSvgs.length > swallowSource.interiorSvgs.length,
      'Swallow retains belly/marking boundaries when Chalk becomes Ink, matching the reported setup');
    const chalkIds = new Set(swallowPaper);
    const chalkSource = swallowInkSource.interiorSvgs.find(svg =>
      visiblePaths(svg).some(path => swallowInkPlan.records.some(record =>
        chalkIds.has(record.id) && path.d === record.d
      ))
    );
    assert.ok(chalkSource, 'The newly ink-bearing Chalk region has its own contour reference');
    const mergedSwallow = structuredClone(swallowInkPlan);
    mergedSwallow.blocks = [{
      ...mergedSwallow.blocks[0],
      recordIds: mergedSwallow.blocks.flatMap(block => block.recordIds),
    }];
    assert.equal(engine.getKeyBlockSilhouette(mergedSwallow, 2).interiorSvgs.length, 1,
      'Merged ink blocks do not create interior seams between their former color regions');

    const keyUi = new Function('MokuriBlockPlan', '_blockPlan', `
      const STATE = { blockPlan: {
        keyBlock: MokuriBlockPlan.normalizeKeyBlockSettings(), inclusions: {}, includeGuide: true,
      } };
      let _blockPlanView = 'keep', _blockPlanSelectedKey = 'key-block', saved = 0;
      let _blockPlanMergeSourceKey = null;
      const BLOCK_PLAN_GUIDE_KEY = '__carve-inking-guide__';
      const BLOCK_PLAN_KEY_CARVING_WARNING_MM = 0.5;
      const _blockPlanCustomOpen = false, _blockPlanTransfer = 'carbon', _blockPlanPage = 'letter';
      const flashes = [];
      const element = tag => ({
        tag, children: [], handlers: {}, style: {}, dataset: {}, attributes: {}, value: '', checked: false,
        classList: { add() {} },
        set innerHTML(value) { this.children = []; },
        setAttribute(name, value) { this.attributes[name] = value; },
        append(...children) { this.children.push(...children); },
        appendChild(child) { this.children.push(child); },
        addEventListener(name, handler) { this.handlers[name] = handler; },
        focus() { document.activeElement = this; },
      });
      const inspector = element('div'), details = element('div'), list = element('div');
      const printButton = element('button'), summary = element('div');
      const document = {
        activeElement: null, createElement: element,
        createTextNode: text => ({ text }),
      };
      const descendants = node => [node, ...node.children?.flatMap(descendants) || []];
      const roots = { 'bp-block-list': list, 'bp-block-details': details, 'bp-inspector': inspector,
        'bp-block-summary': summary, 'bp-print-masters': printButton };
      const $ = id => roots[id] || [...descendants(inspector), ...descendants(details), ...descendants(list)]
        .find(node => node.id === id);
      const autoSave = () => saved++;
      const blockPlanKeyBlock = () => MokuriBlockPlan.getKeyBlock(_blockPlan, STATE.blockPlan.keyBlock);
      const blockPlanSwatchBackground = block => block.color;
      const blockPlanMemberKeys = block => [block.key];
      const blockPlanDefaultIncluded = block => block.role === 'ink' && block.defaultPrint !== false;
      const calculateBlockPlanPrintLayout = () => ({
        type: 'single', pageCount: 1, page: { name: 'US Letter', orientation: 'portrait' },
      });
      const bindBlockPlanReorderHandle = () => {};
      const renderBlockPlanKeyThumbnail = () => {};
      const showFlash = message => flashes.push(message);
      const renderBlockPlanWorkspace = () => {
        renderBlockPlanList();
        renderBlockPlanSelectedDetails();
        renderBlockPlanInspector();
      };
      ${source.slice(source.indexOf('function appendBlockPlanChoiceGroup('),
        source.indexOf('function appendBlockPlanCustomEditor('))}
      ${functionSource('blockPlanIncluded')}
      ${functionSource('selectedBlockPlanBlock')}
      ${functionSource('blockPlanGuideSelected')}
      ${functionSource('includedBlockPlanBlocks')}
      ${functionSource('renderBlockPlanList')}
      ${functionSource('renderBlockPlanSelectedDetails')}
      ${functionSource('renderBlockPlanInspector')}
      ${functionSource('blockPlanOutputSummary')}
      renderBlockPlanWorkspace();
      return {
        settings: () => STATE.blockPlan.keyBlock,
        view: () => _blockPlanView, saved: () => saved, flashes,
        find: $, focus: id => { document.activeElement = $(id); },
        carvingWarning: () => descendants(details).some(node =>
          node.textContent?.startsWith('Below 0.5 mm:')),
        focused: () => document.activeElement.id,
        cards: () => list.children.map(node => node.dataset?.blockKey || 'guide'),
        included: () => includedBlockPlanBlocks().map(block => block.key),
        include: checked => {
          const checkbox = list.children.find(node => node.dataset?.blockKey === 'key-block').children[0];
          checkbox.checked = checked; checkbox.handlers.change();
        },
        inOutput: () => descendants(inspector).some(node => node.id?.startsWith('bp-key-')),
        output: () => $('bp-output-plan').textContent,
        click: text => descendants(details).find(node => node.tag === 'button' && node.textContent === text)
          .handlers.click(),
        updateBlockPlanKeySettings,
      };
    `)(engine, framePlan);
    assert.equal(keyUi.settings().included, false);
    assert.deepEqual(keyUi.cards().slice(-2), ['key-block', 'guide'],
      'Key is always the last block tile immediately before the Guide');
    assert.equal(keyUi.included().includes('key-block'), false);
    assert.equal(keyUi.inOutput(), false, 'Key settings belong only to the selected block details');
    assert.equal(keyUi.view(), 'keep');
    assert.equal(keyUi.find('bp-key-interior').checked, false);
    assert.equal(keyUi.find('bp-key-all'), undefined);
    assert.equal(keyUi.find('bp-key-none'), undefined);
    keyUi.focus('bp-key-width');
    keyUi.find('bp-key-width').value = '0.9';
    keyUi.find('bp-key-width').handlers.change();
    assert.equal(keyUi.settings().widthMm, 0.9);
    assert.equal(keyUi.focused(), 'bp-key-width', 'Keyboard focus survives a settings rerender');
    assert.equal(keyUi.settings().defaultContourMode, 'outer');
    keyUi.updateBlockPlanKeySettings({ widthMm: 0.4 });
    assert.equal(keyUi.settings().widthMm, 0.4, 'Experienced carvers can still choose finer lines');
    assert.equal(keyUi.carvingWarning(), true);
    keyUi.updateBlockPlanKeySettings({ widthMm: 0.5 });
    assert.equal(keyUi.carvingWarning(), false, 'The conservative default does not trigger the warning');
    keyUi.updateBlockPlanKeySettings({ widthMm: 0.9 });
    keyUi.find('bp-key-element-1').checked = false;
    keyUi.find('bp-key-element-1').handlers.change();
    keyUi.find('bp-key-element-2').checked = true;
    keyUi.find('bp-key-element-2').handlers.change();
    assert.deepEqual(keyUi.settings().excludedElementIds, [1]);
    keyUi.focus('bp-key-interior');
    keyUi.find('bp-key-interior').checked = true;
    keyUi.find('bp-key-interior').handlers.change();
    assert.equal(keyUi.focused(), 'bp-key-interior');
    assert.equal(keyUi.settings().defaultContourMode, 'all');
    assert.equal(engine.getKeyBlockElementMode(keyUi.settings(), 1), 'none');
    keyUi.find('bp-key-element-1').checked = true;
    keyUi.find('bp-key-element-1').handlers.change();
    assert.deepEqual(keyUi.settings().excludedElementIds, []);
    assert.equal(engine.getKeyBlockElementMode(keyUi.settings(), 1), 'all');
    keyUi.find('bp-key-frame').checked = true;
    keyUi.find('bp-key-frame').handlers.change();
    assert.equal(keyUi.settings().frame, true);
    keyUi.find('bp-key-ink').value = '#fedcba';
    keyUi.find('bp-key-ink').handlers.change();
    assert.equal(keyUi.settings().color, '#fedcba');
    keyUi.updateBlockPlanKeySettings({ widthMm: 99 });
    assert.equal(keyUi.settings().widthMm, 0.9);
    assert.equal(keyUi.flashes.length, 1, 'Invalid settings produce an explicit error');
    keyUi.find('bp-key-interior').checked = false;
    keyUi.find('bp-key-interior').handlers.change();
    assert.equal(keyUi.settings().defaultContourMode, 'outer');
    assert.equal(keyUi.settings().included, false, 'Editing an excluded key never includes it');
    keyUi.focus('bp-key-include');
    keyUi.include(true);
    assert.equal(keyUi.focused(), 'bp-key-include');
    assert.equal(keyUi.settings().included, true);
    assert.equal(keyUi.included().at(-1), 'key-block', 'Key is appended after included color/paper sheets');
    assert.ok(keyUi.output().includes('key included'));
    assert.equal(keyUi.output().includes('paper guide'), false, 'The key is not counted as a paper guide');
    assert.equal(keyUi.view(), 'keep', 'Inclusion does not hijack the current preview');
    assert.ok(keyUi.saved() >= 7, 'Key settings are persisted after edits');
    keyUi.include(false);
    assert.equal(keyUi.included().includes('key-block'), false);
    const restoreStart = source.indexOf('STATE.blockPlan = {', source.indexOf('function applyCompositionData('));
    const restore = new Function('MokuriBlockPlan', 'savedBlockPlan', `
      const STATE = {};
      ${source.slice(restoreStart, source.indexOf('\n  };', restoreStart) + 5)}
      return STATE.blockPlan;
    `);
    const oldStudy = restore(engine, { keyBlock: { enabled: true, widthMm: 1.4 }, includeGuide: false });
    assert.equal(oldStudy.keyBlock.included, false);
    assert.equal(oldStudy.keyBlock.widthMm, 0.5, 'Experimental study state resets without changing guide inclusion');
    assert.equal(oldStudy.includeGuide, false);
    assert.deepEqual(restore(engine, { keyBlock: keyUi.settings() }).keyBlock, keyUi.settings(),
      'New key settings round-trip through the actual composition restore path');
    const rasterJob = new Function('MokuriBlockPlan', '_blockPlan', 'settings', 'masks', `
      const STATE = { blockPlan: { keyBlock: settings } };
      const _blockPlanRasterCache = new WeakMap();
      const _blockPlanTransfer = 'carbon', _blockPlanMaster = 'keep';
      let _blockPlanRasterSerial = 0;
      const prepareBlockPlanKeyMasks = async () => masks;
      const rasterizeBlockPlanSvg = async svg => svg;
      ${functionSource('blockPlanRasterKey')}
      ${functionSource('renderBlockPlanMasterRaster')}
      return {
        raster: renderBlockPlanMasterRaster,
        width: value => { STATE.blockPlan.keyBlock = { ...STATE.blockPlan.keyBlock, widthMm: value }; },
      };
    `)(engine, framePlan, engine.normalizeKeyBlockSettings(keyOptions.keyBlock), keyOptions.keyBlockMasks);
    const firstRaster = rasterJob.raster('key-block');
    assert.equal(rasterJob.raster('key-block'), firstRaster, 'Unchanged key masters reuse their raster job');
    const firstSvg = await firstRaster;
    const colorRaster = rasterJob.raster(framePlan.blocks[0].id);
    await colorRaster;
    rasterJob.width(1);
    const changedRaster = rasterJob.raster('key-block');
    assert.notEqual(changedRaster, firstRaster, 'Changing key width invalidates only its printable raster');
    const changedSvg = await changedRaster;
    near(Number(changedSvg.match(/<feOffset[^>]*dx="([^"]+)"/)[1]),
      Number(firstSvg.match(/<feOffset[^>]*dx="([^"]+)"/)[1]) * 2,
      'The new printable raster contains the changed contour width');
    assert.equal(rasterJob.raster(framePlan.blocks[0].id), colorRaster,
      'Key edits leave color-master raster caches unchanged');
    const maskJob = new Function('MokuriBlockPlan', `
      const _blockPlanKeyMaskCache = new WeakMap();
      const BLOCK_PLAN_KEY_MASK_DPI = 300, BLOCK_PLAN_KEY_MASK_MAX_PIXELS = 12000000;
      const BLOCK_PLAN_KEY_MIN_OPENING_WIDTHS = 2;
      let images = 0, removed = 0, revoked = 0, failures = 0, holeAlpha, exteriorAlpha;
      const svg = {
        localName: 'svg', style: {}, attributes: {},
        getBBox: () => ({ x: 5, y: 7, width: 20, height: 10 }),
        setAttribute(name, value) { this.attributes[name] = value; },
        removeAttribute(name) { delete this.attributes[name]; },
        remove() { removed++; },
      };
      const document = {
        body: { appendChild() {} },
        createElement: () => ({
          width: 0, height: 0,
          getContext: () => ({
            drawImage() {},
            getImageData(x, y, width, height) {
              const data = new Uint8ClampedArray(width * height * 4);
              for (let row = 2; row < height - 2; row++) {
                for (let col = 2; col < width - 2; col++) data[(row * width + col) * 4 + 3] = 255;
              }
              data[(Math.floor(height / 2) * width + Math.floor(width / 2)) * 4 + 3] = 0;
              this.width = width; this.height = height;
              return { data, width, height };
            },
            putImageData(pixels) {
              holeAlpha = pixels.data[(Math.floor(pixels.height / 2) * pixels.width
                + Math.floor(pixels.width / 2)) * 4 + 3];
              exteriorAlpha = pixels.data[3];
            },
          }),
          toDataURL: () => 'data:image/png;base64,AAAA',
        }),
      };
      class DOMParser { parseFromString() { return { documentElement: svg }; } }
      class XMLSerializer { serializeToString() { return '<svg/>'; } }
      class Image {
        constructor() { images++; }
        set src(value) {
          queueMicrotask(() => {
            if (failures) { failures--; this.onerror(); } else this.onload();
          });
        }
      }
      const URL = { createObjectURL: () => 'blob:mask', revokeObjectURL: () => revoked++ };
      const waitForBlockPlanPaint = async () => {};
      ${source.slice(source.indexOf('function rasterizeBlockPlanKeySilhouette('),
        source.indexOf('async function renderBlockPlanPreview('))}
      return {
        prepareBlockPlanKeyMasks, rasterizeBlockPlanKeySilhouette,
        failOnce: () => { failures = 1; },
        stats: () => ({ images, removed, revoked, holeAlpha, exteriorAlpha,
          viewBox: svg.attributes.viewBox }),
      };
    `)(engine);
    const maskSettings = engine.normalizeKeyBlockSettings(outsideOptions.keyBlock);
    const prepared = await maskJob.prepareBlockPlanKeyMasks(framePlan, maskSettings, () => true);
    assert.equal(prepared.size, 1);
    assert.equal(maskJob.stats().holeAlpha, 255, 'The actual mask preparation path fills enclosed holes');
    assert.equal(maskJob.stats().exteriorAlpha, 0, 'Mask preparation retains transparent exterior');
    assert.equal(maskJob.stats().images, 1);
    assert.equal(maskJob.stats().revoked, 1, 'Temporary SVG URLs are released after rendering');
    const cached = await maskJob.prepareBlockPlanKeyMasks(framePlan, maskSettings, () => true);
    assert.equal(cached.get(1), prepared.get(1));
    assert.equal(maskJob.stats().images, 1, 'Changing ink/width can reuse the prepared silhouette');
    const interiors = await maskJob.prepareBlockPlanKeyMasks(framePlan,
      engine.normalizeKeyBlockSettings(keyOptions.keyBlock), () => true);
    assert.equal(interiors.size, 1);
    assert.equal(interiors.get(1).interiorUrls.length, 1,
      'All interior bands are unioned into one mask instead of overlapping layers');
    assert.deepEqual(interiors.get(1).bounds, prepared.get(1).bounds,
      'Outside and interior images use an identical crop and pixel grid');
    assert.deepEqual(maskJob.stats().viewBox.split(' ').map(Number),
      ['x', 'y', 'width', 'height'].map(key => prepared.get(1).bounds[key]),
      'The serialized interior SVG uses the original crop without adding another padding offset');
    assert.equal(maskJob.stats().images, 4, 'Interior mode prepares the full form and each visible ink block');
    await maskJob.prepareBlockPlanKeyMasks(framePlan,
      engine.normalizeKeyBlockSettings({ ...keyOptions.keyBlock, color: '#fedcba' }), () => true);
    assert.equal(maskJob.stats().images, 4, 'Ink changes reuse interior geometry');
    await maskJob.prepareBlockPlanKeyMasks(framePlan,
      engine.normalizeKeyBlockSettings({ ...keyOptions.keyBlock, widthMm: 1 }), () => true);
    assert.equal(maskJob.stats().images, 7, 'Interior pinhole filtering is refreshed for the physical line width');
    assert.equal((await maskJob.prepareBlockPlanKeyMasks(framePlan, maskSettings, () => false)).size, 0,
      'Superseded previews stop preparing additional masks');
    const retryPlan = keyPlan(0);
    maskJob.failOnce();
    await assert.rejects(maskJob.prepareBlockPlanKeyMasks(retryPlan, maskSettings, () => true), /rasterized/);
    assert.equal((await maskJob.prepareBlockPlanKeyMasks(retryPlan, maskSettings, () => true)).size, 1,
      'Failed mask preparation is retryable rather than cached as a permanent failure');
    assert.equal(maskJob.stats().revoked, 9);
    assert.throws(() => maskJob.rasterizeBlockPlanKeySilhouette({
      ...silhouette, scale: 100,
    }), /pixel limit/, 'Oversized masks fail explicitly before allocating their pixels');

    const previewJob = new Function('normalizer', `
      let _blockPlanKeyPreviewSerial = 0, _blockPlanRenderSerial = 0;
      let _blockPlanView = 'keep', resolveMasks, guideSelected = false;
      const _blockPlan = { blocks: [{ id: 'key-block', key: 'key-block', role: 'key' }],
        layout: { block: { width: 9, height: 12 } } };
      const _blockPlanTransfer = 'hanshita', _blockPlanGuides = false;
      const _blockPlanPage = 'letter';
      const BLOCK_PLAN_PREVIEW_PAGE_GAP = 0.2;
      const STATE = { blockPlan: { keyBlock: normalizer() } };
      const master = { style: {}, innerHTML: '', appendChild() {} };
      const control = { classList: { toggle() {} } };
      const buttons = ['physical-proof', 'keep', 'carve-away'].map(bpView => ({
        dataset: { bpView }, classList: { toggle(name, value) { this[name] = value; } },
      }));
      const $ = id => id === 'bp-master' ? master : control;
      const document = { querySelectorAll: () => buttons };
      const blockPlanGuideSelected = () => guideSelected;
      const selectedBlockPlanBlock = () => guideSelected ? null : _blockPlan.blocks[0];
      const calculateBlockPlanPrintLayout = () => ({ page: { width: 8.5, height: 11 }, pageCount: 1 });
      const blockPlanGuideHtml = () => 'carving guide';
      const blockPlanIncluded = () => true;
      const updateBlockPlanPreviewZoom = () => {};
      const blockPlanPrintPreviewHtml = () => '<svg>key transfer</svg>';
      const prepareBlockPlanKeyMasks = () => new Promise(resolve => { resolveMasks = resolve; });
      const MokuriBlockPlan = {
        normalizeKeyBlockSettings: normalizer,
        buildMasterSvg: (plan, id, options) => '<svg width="9in" height="12in">' + options.view + '</svg>',
      };
      ${source.slice(source.indexOf('async function renderBlockPlanPreview('),
        source.indexOf('function calculateBlockPlanPreviewFitWidth('))}
      ${source.slice(source.indexOf('function blockPlanPreviewSize('),
        source.indexOf('function updateBlockPlanPreviewZoom('))}
      return {
        renderBlockPlanPreview, html: () => master.innerHTML,
        physical: () => { _blockPlanView = 'physical-proof'; },
        guide: () => { guideSelected = true; _blockPlanView = 'keep'; },
        buttons, size: blockPlanPreviewSize,
        finish: () => resolveMasks(new Map()),
      };
    `)(engine.normalizeKeyBlockSettings);
    const waiting = previewJob.renderBlockPlanPreview();
    previewJob.physical();
    await previewJob.renderBlockPlanPreview();
    const currentPreview = previewJob.html();
    previewJob.finish();
    await waiting;
    assert.equal(previewJob.html(), currentPreview, 'Late mask results cannot overwrite a newer preview');
    assert.ok(currentPreview.includes('physical-proof'));
    previewJob.guide();
    await previewJob.renderBlockPlanPreview();
    assert.ok(previewJob.html().includes('carving guide'));
    assert.equal(previewJob.buttons[0].disabled, false, 'Physical Proof remains available on the guide');
    assert.ok(previewJob.buttons.slice(1).every(button => button.disabled));
    assert.ok(previewJob.buttons.every(button => !button.classList.active),
      'Guide preview does not incorrectly highlight Block Surface');
    assert.deepEqual(previewJob.size(), { width: 8.5, height: 11 });
    previewJob.physical();
    await previewJob.renderBlockPlanPreview();
    assert.ok(previewJob.html().includes('physical-proof'), 'Proof overrides selected guide preview');
    assert.deepEqual(previewJob.size(), { width: 9, height: 12 },
      'Proof uses block proportions rather than guide-page proportions');
    assert.equal(previewJob.buttons[0].classList.active, true);
    previewJob.guide();
    await previewJob.renderBlockPlanPreview();
    assert.ok(previewJob.html().includes('carving guide'), 'Reselecting guide returns to its page');
    const guideClick = new Function(`
      let _blockPlanView = 'physical-proof', _blockPlanMaster = 'carve-away';
      let _blockPlanSelectedKey = 'guide', _blockPlanMergeSourceKey = 'ink';
      const BLOCK_PLAN_GUIDE_KEY = 'guide';
      let click, renders = 0;
      const guideCard = { addEventListener(name, handler) { click = handler; } };
      const localStorage = { setItem() {} };
      const renderBlockPlanWorkspace = () => { renders++; };
      ${source.slice(source.indexOf('function selectBlockPlanKey('),
        source.indexOf('function toggleBlockPlanRole('))}
      ${source.slice(source.indexOf("guideCard.addEventListener('click'"),
        source.indexOf('  list.appendChild(guideCard);'))}
      click();
      return { view: _blockPlanView, selected: _blockPlanSelectedKey,
        merge: _blockPlanMergeSourceKey, renders };
    `)();
    assert.deepEqual(guideClick, { view: 'keep', selected: 'guide', merge: null, renders: 1 },
      'Actual guide-card click exits Physical Proof using the shared block selection handler');
    console.log('Block Plan key: geometry, transfer, visibility, frame, and control checks passed');
    const guideFunctions = source.slice(
      source.indexOf('function escapeBlockPlanHtml('),
      source.indexOf('function blockPlanPageVariants(')
    );
    const guide = new Function('MokuriBlockPlan', '_blockPlan', 'blocks', 'page', 'proofUrl', 'keySettings', `
      let _blockPlanRenderSerial = 0;
      const STATE = { blockPlan: { keyBlock: MokuriBlockPlan.normalizeKeyBlockSettings(
        keySettings || { defaultContourMode: 'all' }
      ) } };
      const _blockPlanTransfer = 'hanshita';
      const _blockPlanMaster = 'keep';
      const includedBlockPlanBlocks = () => blocks;
      const blockPlanGuideFrame = page => ({ safe: {
        x: 0.5, y: 0.5, width: page.width - 1, height: page.height - 1,
      } });
      ${guideFunctions}
      const masks = new Map(MokuriBlockPlan.getKeyBlockElements(_blockPlan).map(element => [
        element.id, {
          bounds: { x: 0, y: 0, width: 100, height: 80 },
          url: 'data:image/png;base64,AAAA', interiorUrls: ['data:image/png;base64,AQAA'],
        },
      ]));
      return {
        html: blockPlanGuideHtml({ page }, true, proofUrl, masks),
        proof: blockPlanGuideProofSvg(blocks, masks),
      };
    `);
    const colors = [
      '#234567', '#456789', '#6789ab', '#89abcd', '#abcd12',
      '#cd1234', '#1234cd', '#34cd56', '#56ab78', '#781234',
    ];
    let printPlan;
    for (const layerCount of [8, 10]) {
      for (const orientation of ['portrait', 'landscape']) {
        const plan = engine.createPlan({
          composition: {
            name: 'Ten-layer color study', paperW: 100, paperH: 80,
            elements: colors.slice(0, layerCount).map((color, index) => ({
              id: index + 1, defId: 'asymmetric', carveLevel: 0,
              x: 10 + index % 5 * 20, y: 20 + Math.floor(index / 5) * 40,
              scaleX: 1, scaleY: 1, rotation: 0,
              colorOverrides: { body: color },
            })),
          },
          definitions: [{
            id: 'asymmetric', name: 'Asymmetric', viewBox: '0 0 20 20',
            colorZones: [{ id: 'body', defaultPaletteSlot: 0 }],
            carveLevels: [{ paths: [{ d: shape, type: 'fill', zone: 'body' }] }],
          }],
          layout: {
            paperPreset: '8x10', marginPreset: 'standard',
            blockOrientation: orientation, paperOrientation: orientation,
          },
        });
        assert.equal(plan.blocks.length, layerCount);
        const page = orientation === 'landscape'
          ? { width: 11, height: 8.5, orientation }
          : { width: 8.5, height: 11, orientation };
        const output = guide(engine, plan, plan.blocks, page, null);
        assert.equal((output.html.match(/class="bp-guide-block"/g) || []).length, layerCount);
        assert.equal((output.html.match(/class="bp-guide-column"/g) || []).length, 2);
        assert.ok(output.html.includes('Reduced-size color reference only'));
        assert.ok(output.html.includes('Workshop notes'));
        assert.ok(output.html.includes('Verify both marks'));
        assert.ok(output.html.includes('Face-down hanshita'));
        assert.ok(output.html.includes('bp-guide-proof-art'));
        assert.ok(output.html.includes(orientation === 'landscape'
          ? 'bp-guide-sheet landscape' : 'class="bp-guide-sheet"'));
        const printed = guide(engine, plan, plan.blocks, page, 'blob:guide-proof');
        assert.ok(printed.html.includes('<img src="blob:guide-proof"'));
        assert.equal(printed.html.includes('id="bp-guide-proof-'), false,
          'Printed guide uses the prepared raster, not an inline proof SVG');
        const omitted = plan.blocks[0];
        const partial = guide(engine, plan, plan.blocks.slice(1), page, null);
        assert.equal(partial.proof.includes(`fill="${omitted.color}"`), false,
          'Guide proof excludes omitted inks');
        omitted.role = 'paper';
        const paper = guide(engine, plan, plan.blocks, page, null);
        assert.equal(paper.proof.includes(`fill="${omitted.color}"`), false,
          'Paper-role regions remain unprinted in the guide proof');
        assert.ok(paper.html.includes('Paper guide'));
        omitted.role = 'ink';
        printPlan = plan;
        const a4 = orientation === 'landscape'
          ? { width: 11.6929, height: 8.2677, orientation }
          : { width: 8.2677, height: 11.6929, orientation };
        const a4Output = guide(engine, plan, plan.blocks, a4, null);
        assert.equal((a4Output.html.match(/class="bp-guide-block"/g) || []).length, layerCount);
        assert.ok(a4Output.html.includes(`width:${a4.width - 1}in;height:${a4.height - 1}in`));
      }
    }
    const printFunctions = source.slice(
      source.indexOf('function releaseBlockPlanPrintUrls('),
      source.indexOf('function bindBlockPlanUI(')
    );
    const printJob = new Function('_blockPlan', 'guide', 'overflow', 'includeGuide', 'includeKey', 'tiled', `
      const STATE = { blockPlan: { includeGuide, keyBlock: { included: Boolean(includeKey) } } };
      const _blockPlanPage = 'letter';
      let _blockPlanKeyPreviewSerial = 0;
      const IS_IOS = false;
      let _blockPlanPrintUrls = [];
      let serial = 0, printed = 0, proofRasters = 0;
      const revoked = [];
      const renderedIds = [];
      const masks = new Map();
      const classes = new Set();
      const handlers = {};
      const page = { width: 11, height: 8.5, orientation: 'landscape' };
      const information = {
        clientHeight: 200, scrollHeight: overflow ? 240 : 180,
        clientWidth: 200, scrollWidth: 200,
      };
      const root = {
        innerHTML: '', offsetHeight: 0,
        querySelectorAll: () => [{ decode: async () => {} }],
        querySelector: () => includeGuide && classes.has('bp-printing') ? information : null,
      };
      const button = { disabled: false };
      const status = { textContent: '' };
      const $ = id => id === 'bp-print-masters' ? button
        : id === 'bp-output-status' ? status
          : id === 'block-plan-print-root' ? root : {};
      const document = { body: { classList: {
        add: name => classes.add(name), remove: name => classes.delete(name),
      } } };
      const URL = {
        createObjectURL: () => 'blob:' + ++serial,
        revokeObjectURL: url => revoked.push(url),
      };
      const includedBlockPlanBlocks = () => _blockPlan.blocks.concat(includeKey ? [{
        id: 'key-block', key: 'key-block', name: 'Key Block', role: 'key',
        color: '#25211e', colors: ['#25211e'], empty: includeKey === 'empty',
      }] : []);
      const prepareBlockPlanKeyMasks = async () => {
        if (includeKey === 'changed') _blockPlanKeyPreviewSerial++;
        return masks;
      };
      const blockPlanGuideProofSvg = blocks => guide(blocks, null).proof;
      const blockPlanGuideHtml = (layout, preview, url) => guide(includedBlockPlanBlocks(), url).html;
      const renderBlockPlanMasterRaster = async (id, dpi, prepared) => {
        if (id === 'key-block' && prepared !== masks) throw new Error('Key master lost prepared masks');
        renderedIds.push(id);
        return {};
      };
      const rasterizeBlockPlanSvg = async (svg, bounds, dpi) => {
        if (!svg.includes('Physical Proof') || bounds !== _blockPlan.layout.paper || dpi !== 300) {
          throw new Error('Guide did not rasterize its cropped Physical Proof');
        }
        proofRasters++;
        return {};
      };
      const calculateBlockPlanPrintLayout = () => ({
        type: tiled ? 'tiled' : 'single', page,
        tiles: [{ x: 0, y: 0, width: 4, height: 5 }, { x: 3.5, y: 0, width: 4, height: 5 }],
        frame: { transfer: { x: 0.125, y: 0.125, width: 10.75, height: 8.25 } },
        bounds: { width: 7, height: 5 },
      });
      const blockPlanPrintLabel = () => '';
      const blockPlanCssPageSize = () => 'letter landscape';
      const MokuriAudio = { pauseForPrint: async () => {}, resumeAfterPrint: () => {} };
      const waitForBlockPlanPaint = async () => {};
      const window = {
        addEventListener: (name, handler) => { handlers[name] = handler; },
        removeEventListener: name => { delete handlers[name]; },
        print: () => { printed++; },
      };
      ${printFunctions}
      return printBlockPlanMasters().then(() => {
        const html = root.innerHTML;
        const message = status.textContent;
        if (handlers.afterprint) handlers.afterprint();
        return { html, message, printed, proofRasters, revoked, button, classes, renderedIds };
      });
    `);
    const page = { width: 11, height: 8.5, orientation: 'landscape' };
    const guideForPrint = (blocks, url) => guide(engine, printPlan, blocks, page, url);
    const printed = await printJob(printPlan, guideForPrint, false, true);
    assert.equal(printed.printed, 1);
    assert.equal(printed.proofRasters, 1);
    assert.ok(printed.html.includes(`<img src="blob:${printPlan.blocks.length + 1}"`));
    assert.equal(printed.revoked.length, printPlan.blocks.length + 1);
    assert.equal(printed.classes.has('bp-printing'), false);
    const overflow = await printJob(printPlan, guideForPrint, true, true);
    assert.equal(overflow.printed, 0, 'An overflowing guide never opens the print dialog');
    assert.ok(overflow.message.includes('exceeds one page'));
    assert.equal(overflow.button.disabled, false);
    assert.equal(overflow.revoked.length, printPlan.blocks.length + 1);
    assert.equal(overflow.classes.has('bp-printing'), false);
    const withoutGuide = await printJob(printPlan, guideForPrint, false, false);
    assert.equal(withoutGuide.printed, 1);
    assert.equal(withoutGuide.proofRasters, 0, 'Unchecked guide does not prepare or print a proof');
    const withKey = await printJob(printPlan, guideForPrint, false, true, true);
    assert.equal(withKey.printed, 1, 'An included key is printable');
    assert.equal(withKey.renderedIds.at(-1), 'key-block', 'Key sheets follow all other block sheets');
    assert.equal(withKey.proofRasters, 1);
    assert.equal(withKey.revoked.length, printPlan.blocks.length + 2);
    assert.equal((withKey.html.match(/class="bp-guide-block"/g) || []).length, 11,
      'Ten color layers plus the key are listed on the Guide');
    assert.ok(withKey.html.includes('0.5 mm · Outside + interior outlines'));
    const emptyKey = await printJob(printPlan, guideForPrint, false, true, 'empty');
    assert.equal(emptyKey.printed, 0, 'An empty included key prevents export');
    assert.equal(emptyKey.proofRasters, 0);
    assert.ok(emptyKey.message.includes('Key Block is empty'));
    const changedKey = await printJob(printPlan, guideForPrint, false, true, 'changed');
    assert.equal(changedKey.printed, 0, 'Superseded key preparation never prints a partial set');
    assert.ok(changedKey.message.includes('changed during print preparation'));
    const tiledKey = await printJob(printPlan, guideForPrint, false, true, true, true);
    assert.equal(tiledKey.printed, 1);
    assert.equal((tiledKey.html.match(new RegExp(`src="blob:${printPlan.blocks.length + 1}"`, 'g')) || []).length, 2,
      'Key transfer uses the same full-size overlapping printer tiles as other blocks');
    console.log('Block Plan guide: 8- and 10-layer reference checks passed');
  }
  console.log(`Block Plan orientation: ${checks} checks passed`);
})();
