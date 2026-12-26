/**
 * Renders AutoCAD DCL dialog ASTs as real, accessible HTML modal dialogs
 * matching the Street Design Studio design system.
 */

export function showDclModal(dialogSpec, onAction) {
  closeDclModal();

  const overlay = document.createElement('div');
  overlay.className = 'sds-dcl-overlay';
  overlay.id = 'sdsDclModal';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'sdsDclTitle');

  const box = document.createElement('div');
  box.className = 'sds-dcl-box';

  const header = document.createElement('div');
  header.className = 'sds-dcl-header';
  const title = document.createElement('h3');
  title.id = 'sdsDclTitle';
  title.textContent = dialogSpec.title || dialogSpec.name || 'Dialog';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sds-dcl-close';
  closeBtn.setAttribute('aria-label', 'Cancel dialog');
  closeBtn.textContent = '×';
  closeBtn.addEventListener('click', () => {
    closeDclModal();
    onAction({ cancelled: true });
  });
  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'sds-dcl-body';

  const controlMap = new Map(); // tileKey -> () => string value

  function collectTileValues() {
    const vals = {};
    for (const [k, getter] of controlMap.entries()) {
      vals[k] = getter();
    }
    return vals;
  }

  function dispatchAction(actionKey, reason = 1) {
    const tileValues = collectTileValues();
    closeDclModal();
    onAction({ actionKey, tileValues, reason });
  }

  function renderNode(node) {
    const type = node.type;
    const attrs = node.attrs || {};
    const key = attrs.key;
    const liveTile = key && dialogSpec.tiles ? dialogSpec.tiles[key] : null;

    if (type === 'dialog' || type === 'column' || type === 'boxed_column' || type === 'radio_column' || type === 'boxed_radio_column') {
      const el = document.createElement(type.startsWith('boxed') ? 'fieldset' : 'div');
      el.className = `sds-dcl-col ${type.startsWith('boxed') ? 'sds-dcl-boxed' : ''}`;
      if (type.startsWith('boxed') && attrs.label) {
        const leg = document.createElement('legend');
        leg.textContent = attrs.label;
        el.appendChild(leg);
      }
      for (const ch of node.children || []) {
        const rendered = renderNode(ch);
        if (rendered) el.appendChild(rendered);
      }
      return el;
    }

    if (type === 'row' || type === 'boxed_row' || type === 'radio_row' || type === 'boxed_radio_row') {
      const el = document.createElement(type.startsWith('boxed') ? 'fieldset' : 'div');
      el.className = `sds-dcl-row ${type.startsWith('boxed') ? 'sds-dcl-boxed' : ''}`;
      if (type.startsWith('boxed') && attrs.label) {
        const leg = document.createElement('legend');
        leg.textContent = attrs.label;
        el.appendChild(leg);
      }
      for (const ch of node.children || []) {
        const rendered = renderNode(ch);
        if (rendered) el.appendChild(rendered);
      }
      return el;
    }

    if (type === 'text' || type === 'text_part') {
      const p = document.createElement('p');
      p.className = 'sds-dcl-text';
      p.textContent = (liveTile && liveTile.value) || attrs.label || attrs.value || '';
      return p;
    }

    if (type === 'list_box') {
      const wrap = document.createElement('div');
      wrap.className = 'sds-dcl-field';
      if (attrs.label) {
        const lbl = document.createElement('label');
        lbl.textContent = attrs.label;
        wrap.appendChild(lbl);
      }
      const sel = document.createElement('select');
      sel.className = 'sds-dcl-listbox';
      const multi = !!attrs.multiple_select;
      sel.multiple = multi;
      sel.size = Math.min(12, Math.max(5, Number(attrs.height) || 8));
      const items = liveTile?.items || [];
      const curVal = String(liveTile?.value || '').trim();
      const selectedSet = new Set(curVal ? curVal.split(/\s+/) : []);
      items.forEach((item, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = item;
        if (selectedSet.has(String(idx))) opt.selected = true;
        sel.appendChild(opt);
      });
      if (liveTile?.disabled) sel.disabled = true;
      if (key) {
        controlMap.set(key, () => [...sel.selectedOptions].map(o => o.value).join(' '));
        sel.addEventListener('dblclick', () => {
          if (liveTile?.hasAction) dispatchAction(key, 4);
        });
      }
      wrap.appendChild(sel);
      return wrap;
    }

    if (type === 'popup_list') {
      const wrap = document.createElement('div');
      wrap.className = 'sds-dcl-field';
      if (attrs.label) {
        const lbl = document.createElement('label');
        lbl.textContent = attrs.label;
        wrap.appendChild(lbl);
      }
      const sel = document.createElement('select');
      sel.className = 'sds-input';
      const items = liveTile?.items || [];
      items.forEach((item, idx) => {
        const opt = document.createElement('option');
        opt.value = String(idx);
        opt.textContent = item;
        if (String(idx) === String(liveTile?.value || '0')) opt.selected = true;
        sel.appendChild(opt);
      });
      if (liveTile?.disabled) sel.disabled = true;
      if (key) controlMap.set(key, () => sel.value);
      wrap.appendChild(sel);
      return wrap;
    }

    if (type === 'edit_box') {
      const wrap = document.createElement('div');
      wrap.className = 'sds-dcl-field';
      if (attrs.label) {
        const lbl = document.createElement('label');
        lbl.textContent = attrs.label;
        wrap.appendChild(lbl);
      }
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.className = 'sds-input';
      inp.value = liveTile?.value ?? attrs.value ?? '';
      if (liveTile?.disabled) inp.disabled = true;
      if (key) controlMap.set(key, () => inp.value);
      wrap.appendChild(inp);
      return wrap;
    }

    if (type === 'toggle') {
      const lbl = document.createElement('label');
      lbl.className = 'sds-dcl-check';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = String(liveTile?.value ?? attrs.value ?? '0') === '1';
      if (liveTile?.disabled) cb.disabled = true;
      if (key) controlMap.set(key, () => (cb.checked ? '1' : '0'));
      lbl.append(cb, document.createTextNode(' ' + (attrs.label || key || '')));
      return lbl;
    }

    if (type === 'radio_button') {
      const lbl = document.createElement('label');
      lbl.className = 'sds-dcl-check';
      const rb = document.createElement('input');
      rb.type = 'radio';
      rb.name = 'sds-dcl-radio';
      rb.checked = String(liveTile?.value ?? attrs.value ?? '0') === '1';
      if (liveTile?.disabled) rb.disabled = true;
      if (key) controlMap.set(key, () => (rb.checked ? '1' : '0'));
      lbl.append(rb, document.createTextNode(' ' + (attrs.label || key || '')));
      return lbl;
    }

    if (type === 'button') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = attrs.is_default ? 'sds-btn sds-btn-primary' : 'sds-btn';
      btn.textContent = attrs.label || key || 'Button';
      if (liveTile?.disabled) btn.disabled = true;
      btn.addEventListener('click', () => {
        if (attrs.is_cancel || key === 'cancel') {
          closeDclModal();
          onAction({ cancelled: true });
        } else {
          dispatchAction(key || 'accept', 1);
        }
      });
      return btn;
    }

    if (type === 'ok_cancel' || type === 'ok_only') {
      const bar = document.createElement('div');
      bar.className = 'sds-dcl-actions';
      const ok = document.createElement('button');
      ok.type = 'button';
      ok.className = 'sds-btn sds-btn-primary';
      ok.textContent = 'OK';
      ok.addEventListener('click', () => dispatchAction('accept', 1));
      bar.appendChild(ok);
      if (type === 'ok_cancel') {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'sds-btn';
        cancel.textContent = 'Cancel';
        cancel.addEventListener('click', () => {
          closeDclModal();
          onAction({ cancelled: true });
        });
        bar.appendChild(cancel);
      }
      return bar;
    }

    if (type === 'spacer' || type === 'spacer_0' || type === 'spacer_1') {
      const sp = document.createElement('div');
      sp.className = 'sds-dcl-spacer';
      return sp;
    }

    return null;
  }

  const content = renderNode(dialogSpec.definition);
  if (content) body.appendChild(content);

  box.append(header, body);
  overlay.appendChild(box);
  document.body.appendChild(overlay);

  // Keyboard support (Escape cancels, Enter submits default)
  overlay._keyHandler = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeDclModal();
      onAction({ cancelled: true });
    }
  };
  window.addEventListener('keydown', overlay._keyHandler);

  // Focus first interactive element
  const firstFocus = box.querySelector('select, input, button:not(.sds-dcl-close)');
  if (firstFocus) firstFocus.focus();
}

export function closeDclModal() {
  const existing = document.getElementById('sdsDclModal');
  if (existing) {
    if (existing._keyHandler) window.removeEventListener('keydown', existing._keyHandler);
    existing.remove();
  }
}
