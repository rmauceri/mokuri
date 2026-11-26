// Run with Node.js: node dev\check_block_plan.js
(async function () {
  'use strict';
  if (typeof require === 'function') require('..\\block-plan-engine.js');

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

  function visiblePaths(svg) {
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
      };
      if (tag[2] === 'path' && !state.hidden) {
        paths.push({ d: attribute('d'), matrix: state.matrix });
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
    const guideFunctions = source.slice(
      source.indexOf('function escapeBlockPlanHtml('),
      source.indexOf('function blockPlanPageVariants(')
    );
    const guide = new Function('MokuriBlockPlan', '_blockPlan', 'blocks', 'page', 'proofUrl', `
      let _blockPlanRenderSerial = 0;
      const _blockPlanTransfer = 'hanshita';
      const _blockPlanMaster = 'keep';
      const includedBlockPlanBlocks = () => blocks;
      const blockPlanGuideFrame = page => ({ safe: {
        x: 0.5, y: 0.5, width: page.width - 1, height: page.height - 1,
      } });
      ${guideFunctions}
      return {
        html: blockPlanGuideHtml({ page }, true, proofUrl),
        proof: blockPlanGuideProofSvg(blocks),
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
    const printJob = new Function('_blockPlan', 'guide', 'overflow', 'includeGuide', `
      const STATE = { blockPlan: { includeGuide } };
      const _blockPlanPage = 'letter';
      const IS_IOS = false;
      let _blockPlanPrintUrls = [];
      let serial = 0, printed = 0, proofRasters = 0;
      const revoked = [];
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
      const includedBlockPlanBlocks = () => _blockPlan.blocks;
      const blockPlanGuideProofSvg = blocks => guide(blocks, null).proof;
      const blockPlanGuideHtml = (layout, preview, url) => guide(_blockPlan.blocks, url).html;
      const renderBlockPlanMasterRaster = async () => ({});
      const rasterizeBlockPlanSvg = async (svg, bounds, dpi) => {
        if (!svg.includes('Physical Proof') || bounds !== _blockPlan.layout.paper || dpi !== 300) {
          throw new Error('Guide did not rasterize its cropped Physical Proof');
        }
        proofRasters++;
        return {};
      };
      const calculateBlockPlanPrintLayout = () => ({
        type: 'single', page,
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
        return { html, message, printed, proofRasters, revoked, button, classes };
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
    console.log('Block Plan guide: 8- and 10-layer reference checks passed');
  }
  console.log(`Block Plan orientation: ${checks} checks passed`);
})();
