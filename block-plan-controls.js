// Photo to Blocks controls based on Mokuri Studio's Block Plan.
(function (root) {
  'use strict';
  const overlap = 0.5;
  const inset = 0.125;
  const orientations = [['auto','Auto'],['portrait','Portrait'],['landscape','Landscape']];
  const transfers = [['hanshita','Hanshita'],['carbon','Carbon / Graphite']];
  const sheets = [['letter','US Letter'],['a4','A4']];
  function paperSizes(engine) {
    return ['8x10','5x7','4x6','6x6','8x8'].map(id=>[id,engine.PAPER_PRESETS[id].name]).concat([['custom','Custom']]);
  }

  function choices(section, label, entries, active, onSelect, optionsClass = '') {
    const title = document.createElement('div');
    title.className = 'bp-layout-label';
    title.textContent = label;
    const row = document.createElement('div');
    row.className = `bp-output-options ${optionsClass}`.trim();
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', label);
    entries.forEach(([id, text]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'bp-output-option' + (active === id ? ' active' : '');
      button.setAttribute('aria-pressed', String(active === id));
      button.textContent = text;
      button.addEventListener('click', () => onSelect(id));
      row.appendChild(button);
    });
    section.append(title, row);
  }

  function pages(type) {
    const a4 = type === 'a4';
    const portrait = { name: a4 ? 'A4' : 'US Letter', orientation: 'portrait',
      width: a4 ? 8.2677 : 8.5, height: a4 ? 11.6929 : 11 };
    return [portrait, { ...portrait, orientation: 'landscape', width: portrait.height, height: portrait.width }];
  }

  function customPaper(section, paper, apply) {
    const editor = document.createElement('div');
    editor.className = 'bp-custom-inline';
    editor.innerHTML = `
      <div class="bp-custom-hint">Set the paper width and height as placed on the block. Block orientation does not swap them. Leave room for the complete kento construction marks.</div>
      <div class="bp-custom-fields">
        <div class="bp-custom-field"><label for="bp-custom-width">Width</label>
          <input id="bp-custom-width" type="number" min="1" step="0.125"></div>
        <div class="bp-custom-field"><label for="bp-custom-height">Height</label>
          <input id="bp-custom-height" type="number" min="1" step="0.125"></div>
        <div class="bp-custom-field"><label for="bp-custom-units">Units</label>
          <select id="bp-custom-units"><option value="in">in</option><option value="mm">mm</option></select></div>
      </div>
      <div class="bp-custom-error" id="bp-custom-error" role="alert"></div>
      <div class="bp-custom-actions"><button class="primary" id="bp-custom-use" type="button">Apply Size</button></div>`;
    const width = editor.querySelector('#bp-custom-width'), height = editor.querySelector('#bp-custom-height');
    const units = editor.querySelector('select');
    width.value = Number(paper.widthIn.toFixed(3)); height.value = Number(paper.heightIn.toFixed(3));
    units.onchange = () => {
      const mm = units.value === 'mm';
      for (const input of [width,height]) {
        input.min = mm ? '25' : '1'; input.step = mm ? '1' : '0.125';
        if (Number.isFinite(input.valueAsNumber)) {
          input.value = Number((input.valueAsNumber * (mm ? 25.4 : 1/25.4)).toFixed(mm ? 1 : 3));
        }
      }
    };
    editor.querySelector('button').onclick = () => {
      const scale = units.value === 'mm' ? 1/25.4 : 1;
      try { apply({widthIn:width.valueAsNumber*scale, heightIn:height.valueAsNumber*scale}); }
      catch (error) { editor.querySelector('[role=alert]').textContent = error.message; }
    };
    section.appendChild(editor);
  }

  function slices(total, capacity) {
    if (total <= capacity) return [{ offset: 0, size: total }];
    const count = 1 + Math.ceil((total - capacity) / (capacity - overlap));
    const size = Math.min(capacity, (total + overlap * (count - 1)) / count);
    const step = size - overlap;
    return Array.from({ length: count }, (_, i) => ({
      offset: i * step, size: i === count - 1 ? total - i * step : size,
    }));
  }
  function preview(stage, master, resize, {enabled=()=>true, onTap}={}) {
    let zoom=1, pan=null, pinch=null, tap=null;
    const pointers=new Map();
    function zoomBy(delta, clientX, clientY) {
      const oldZoom = zoom;
      zoom = Math.max(
        0.2,
        Math.min(5, zoom * (1 + delta))
      );
      if (zoom === oldZoom) return;
      const stageRect = stage.getBoundingClientRect();
      const anchorX = clientX === undefined
        ? stageRect.left + stageRect.width / 2
        : clientX;
      const anchorY = clientY === undefined
        ? stageRect.top + stageRect.height / 2
        : clientY;
      const oldRect = master.getBoundingClientRect();
      const relativeX = oldRect.width ? (anchorX - oldRect.left) / oldRect.width : 0.5;
      const relativeY = oldRect.height ? (anchorY - oldRect.top) / oldRect.height : 0.5;
      resize(zoom);
      const newRect = master.getBoundingClientRect();
      stage.scrollLeft += newRect.left + relativeX * newRect.width - anchorX;
      stage.scrollTop += newRect.top + relativeY * newRect.height - anchorY;
    }

    function fit() {
      reset();
      zoom = 1;
      resize(zoom);
      stage.scrollLeft = 0;
      stage.scrollTop = 0;
    }

    function rebase() {
      const contacts = Array.from(pointers.entries());
      pan = null;
      pinch = null;
      stage.classList.toggle('panning', contacts.length > 0);
      if (contacts.length >= 2) {
        const [first, second] = contacts.slice(0, 2).map(([, pointer]) => pointer);
        const rect = master.getBoundingClientRect();
        const centerX = (first.x + second.x) / 2;
        const centerY = (first.y + second.y) / 2;
        pinch = {
          distance: Math.max(1, Math.hypot(second.x - first.x, second.y - first.y)),
          zoom,
          relativeX: rect.width ? (centerX - rect.left) / rect.width : 0.5,
          relativeY: rect.height ? (centerY - rect.top) / rect.height : 0.5,
        };
      } else if (contacts.length === 1) {
        const [pointerId, pointer] = contacts[0];
        pan = {
          pointerId,
          startX: pointer.x,
          startY: pointer.y,
          scrollLeft: stage.scrollLeft,
          scrollTop: stage.scrollTop,
        };
      }
    }

    function reset() {
      const pointerIds = Array.from(pointers.keys());
      pointers.clear();
      tap=null;
      rebase();
      pointerIds.forEach(pointerId => {
        if (stage.hasPointerCapture(pointerId)) stage.releasePointerCapture(pointerId);
      });
    }

    function start(event) {
      if (!enabled() || (event.button !== 0 && event.button !== 1)) return;
      tap = !pointers.size && event.button === 0 ? { id:event.pointerId, x:event.clientX, y:event.clientY } : null;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      stage.setPointerCapture(event.pointerId);
      rebase();
      event.preventDefault();
    }

    function move(event) {
      if (!pointers.has(event.pointerId)) return;
      if (tap && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)>4) tap=null;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinch) {
        const [first, second] = Array.from(pointers.values());
        const distance = Math.hypot(second.x - first.x, second.y - first.y);
        const nextZoom = Math.max(0.2, Math.min(5, pinch.zoom * distance / pinch.distance));
        if (nextZoom !== zoom) {
          zoom = nextZoom;
          resize(zoom);
        }
        const rect = master.getBoundingClientRect();
        stage.scrollLeft += rect.left + pinch.relativeX * rect.width - (first.x + second.x) / 2;
        stage.scrollTop += rect.top + pinch.relativeY * rect.height - (first.y + second.y) / 2;
      } else if (pan && event.pointerId === pan.pointerId) {
        stage.scrollLeft =
          pan.scrollLeft
          - (event.clientX - pan.startX);
        stage.scrollTop =
          pan.scrollTop
          - (event.clientY - pan.startY);
      }
      event.preventDefault();
    }

    function end(event) {
      if (event.type === 'lostpointercapture' && event.target !== stage) return;
      if (!pointers.delete(event.pointerId)) return;
      const picked = tap?.id === event.pointerId && event.type === 'pointerup' && Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<=4;
      tap = null;
      rebase();
      if (stage.hasPointerCapture(event.pointerId)) {
        stage.releasePointerCapture(event.pointerId);
      }
      if (picked) onTap?.(event.clientX,event.clientY);
    }

    stage.addEventListener('wheel', event => {
      if (!enabled()) return;
      event.preventDefault();
      zoomBy(
        event.deltaY > 0 ? -0.1 : 0.1,
        event.clientX,
        event.clientY
      );
    }, { passive: false });
    stage.addEventListener('pointerdown', start);
    stage.addEventListener('pointermove', move);
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('lostpointercapture', end);
    // Keep WebKit's scroll-container handling from cancelling custom pointer gestures.
    stage.addEventListener('touchstart', event => { if (enabled()) event.preventDefault(); }, { passive: false });
    stage.addEventListener('touchmove', event => { if (enabled()) event.preventDefault(); }, { passive: false });
    stage.addEventListener('dragstart', event => { if (enabled()) event.preventDefault(); });
    return { zoomBy, fit, reset, get zoom(){return zoom;}, get contacts(){return pointers.size;} };
  }
  function reorderHandle(list, handle, block, getInkBlocks, reorder) {
    let dragState;
    handle.setAttribute('role','button'); handle.tabIndex=0;
    handle.setAttribute('aria-label',`Move ${block.name} in print order`);
    handle.addEventListener('click', event => event.stopPropagation());
    handle.addEventListener('keydown', event => {
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      event.stopPropagation();
      const inkBlocks = getInkBlocks();
      const index = inkBlocks.findIndex(item => item.key === block.key);
      const target = index + (event.key === 'ArrowUp' ? -1 : 1);
      if (index < 0 || target < 0 || target >= inkBlocks.length) return;
      reorder(
        block.key,
        inkBlocks[target].key,
        event.key === 'ArrowDown'
      );
    });
    handle.addEventListener('pointerdown', event => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      dragState = {
        pointerId: event.pointerId,
        sourceKey: block.key,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        targetKey: null,
        after: false,
      };
      handle.setPointerCapture(event.pointerId);
    });
    handle.addEventListener('pointermove', event => {
      const drag = dragState;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (!drag.active) {
        const distance = Math.hypot(
          event.clientX - drag.startX,
          event.clientY - drag.startY
        );
        if (distance < 5) return;
        drag.active = true;
        const sourceCard = Array.from(
          list.querySelectorAll('[data-block-key]')
        ).find(card => card.dataset.blockKey === drag.sourceKey);
        if (sourceCard) sourceCard.classList.add('drag-source');
      }
      event.preventDefault();
      list.querySelectorAll('.drop-before, .drop-after')
        .forEach(card => card.classList.remove('drop-before', 'drop-after'));
      const targetCard = document.elementFromPoint(event.clientX, event.clientY)
        ?.closest('[data-block-key]');
      const target = targetCard
        ? getInkBlocks().find(item => item.key === targetCard.dataset.blockKey)
        : null;
      if (!target || !list.contains(targetCard) || target.key === drag.sourceKey) {
        drag.targetKey = null;
        return;
      }
      const rect = targetCard.getBoundingClientRect();
      drag.targetKey = target.key;
      drag.after = event.clientY >= rect.top + rect.height / 2;
      targetCard.classList.add(drag.after ? 'drop-after' : 'drop-before');
    });
    const finish = event => {
      const drag = dragState;
      if (!drag || drag.pointerId !== event.pointerId) return;
      if (handle.hasPointerCapture(event.pointerId)) {
        handle.releasePointerCapture(event.pointerId);
      }
      dragState = null;
      list.querySelectorAll('.drag-source,.drop-before,.drop-after').forEach(card=>card.classList.remove('drag-source','drop-before','drop-after'));
      if (event.type === 'pointerup' && drag.active && drag.targetKey) {
        reorder(drag.sourceKey, drag.targetKey, drag.after);
      }
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('lostpointercapture', finish);
  }
  root.MokuriBlockControls = Object.freeze({ reorderHandle, preview, choices, customPaper, orientations, paperSizes, transfers, sheets, pages, slices, overlap, inset });
})(globalThis);
