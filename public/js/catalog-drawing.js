// The catalog and BlockLab share one model loader, digest check and CAD plotter.
const sources = 'img[src^="/signs/extra/"][src$="-cad.webp"],img[src^="/figs/cad-blocks/"],img[src^="/block-previews/"]';
const paper = '#f6f5f0';
let catalog;
const thumbnails = new WeakMap();
const queued = new Set();
let active = 0;

function records() {
  if (!catalog) {
    catalog = Promise.all([
      self.fflate || import('/vendor/atlas/fflate.js'),
      self.BlockLabCatalog?.drawing || import('/blocklab/catalog-runtime.js?v=native-vectors-2'),
    ]).then(() => BlockLabCatalog.load()).then(({blocks}) => {
      const byId = new Map(), byPreview = new Map();
      for (const row of blocks) {
        byId.set(row.id, row);
        byPreview.set(row.preview, row);
        // The published speed-series figures use the same nine standardized native faces.
        const speed = row.kind === 'sign' && /^R2-1\((15|20|25|30|35|40|45|50|55)\)$/.exec(row.blockName);
        if (speed) byPreview.set('/figs/cad-blocks/speed-' + speed[1] + '.webp', row);
      }
      return {byId, byPreview};
    }).catch(error => { catalog = undefined; throw error; });
  }
  return catalog;
}

export function identity(image) {
  if (!image?.matches(sources)) return null;
  const path = new URL(image.getAttribute('src'), location.href).pathname;
  const row = image.closest('.cad-preview')?.parentElement;
  const card = image.closest('.block-card');
  const selected = card?.querySelector('[data-catalog-hand]')?.value;
  if (selected) return {id: selected};
  const control = row?.querySelector(':scope > .cad-file-action [data-cart-select]');
  const cell = image.closest('[data-legend-cell][data-record-id]');
  return {path, id: control?.dataset.cartSelect || card?.querySelector('[data-block-add]')?.dataset.blockAdd || cell?.dataset.recordId};
}

// The buffer covers the viewport. Zoom and pan replot the paths at the requested scale.
export function plot(host, source, caption, editorLink) {
  const canvas = document.createElement('canvas'), status = document.createElement('span');
  canvas.setAttribute('role','img');
  status.className = 'catalog-plot-status';
  status.textContent = 'Loading…';
  host.classList.add('catalog-plot');
  if (editorLink) editorLink.hidden = true;
  host.append(canvas, status);
  let model, disposed = false, zoom = 1, dx = 0, dy = 0;
  const redraw = () => {
    if (!model || disposed) return;
    const width = canvas.clientWidth, height = canvas.clientHeight;
    if (!width || !height) return;
    const pixelRatio = devicePixelRatio || 1;
    const w = Math.round(width * pixelRatio), h = Math.round(height * pixelRatio);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; }
    const ctx = canvas.getContext('2d');
    const [x0,y0,x1,y1] = model.bounds;
    const padding = Math.min(16, Math.min(width, height) * .07);
    const scale = zoom * Math.min((width - 2 * padding) / Math.max(1e-12,x1-x0),
      (height - 2 * padding) / Math.max(1e-12,y1-y0));
    ctx.setTransform(w / width, 0, 0, h / height, 0, 0);
    ctx.fillStyle = paper;
    ctx.fillRect(0,0,width,height);
    ctx.translate(width / 2 + dx, height / 2 + dy);
    ctx.scale(scale, -scale);
    ctx.translate(-(x0+x1)/2, -(y0+y1)/2);
    BlockLabCatalog.paint(ctx, model, {foreground:'#000000',background:paper,unitsPerPixel:1/scale});
    canvas.dataset.catalogDrawing = model.id;
  };
  const observer = new ResizeObserver(redraw);
  observer.observe(canvas);
  async function load() {
    status.hidden = false;
    status.textContent = 'Loading…';
    try {
      const {byId, byPreview} = await records();
      if (disposed) return;
      const row = source.id ? byId.get(source.id) : byPreview.get(source.path);
      if (!row || (source.path && byPreview.get(source.path) !== row)) throw Error('No matching published CAD block.');
      const drawing = await BlockLabCatalog.drawing(row);
      if (disposed) return;
      model = drawing;
      const label = 'CAD block · ' + row.blockName;
      canvas.setAttribute('aria-label',label);
      if (caption) caption.textContent = label;
      if (editorLink) {
        editorLink.href = '/blocklab/#catalog/' + encodeURIComponent(row.id);
        editorLink.hidden = false;
      }
      redraw();
      status.hidden = true;
    } catch (error) {
      if (disposed) return;
      canvas.removeAttribute('data-catalog-drawing');
      if (!caption) {
        // A thumbnail keeps its published picture when the drawing cannot load.
        disposed = true; observer.disconnect(); canvas.remove(); status.remove();
        host.classList.remove('catalog-plot');
        return;
      }
      status.textContent = 'Could not load this drawing. ';
      status.title = error.message;
      caption.textContent = '';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Try again';
      retry.addEventListener('click', load, {once:true});
      status.append(retry);
    }
  }
  const ready = load();
  return {
    ready,
    transform(scale, x, y) { zoom = scale; dx = x; dy = y; redraw(); },
    remove() { disposed = true; observer.disconnect(); canvas.remove(); status.remove(); host.classList.remove('catalog-plot'); },
  };
}

function drain() {
  while (active < 4 && queued.size) {
    const slot = queued.values().next().value;
    queued.delete(slot);
    const entry = thumbnails.get(slot);
    if (!entry || !entry.visible) continue;
    entry.plot = plot(slot, identity(entry.image));
    active++;
    entry.plot.ready.finally(() => { active--; drain(); });
  }
}

const onScreen = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    const entry = thumbnails.get(target);
    if (!entry) continue;
    entry.visible = isIntersecting;
    if (isIntersecting) queued.add(target);
    else {
      queued.delete(target);
      entry.plot?.remove();
      entry.plot = null;
    }
  }
  drain();
}, {rootMargin:'100px'});

function forget(slot) {
  onScreen.unobserve(slot);
  queued.delete(slot);
  thumbnails.get(slot)?.plot?.remove();
  thumbnails.delete(slot);
}

function refresh(image) {
  let slot = image.parentElement;
  if (slot?.classList.contains('catalog-thumb')) {
    forget(slot);
    slot.replaceWith(image);
  }
  if (!identity(image)) return;
  slot = document.createElement('span');
  slot.className = 'catalog-thumb';
  image.replaceWith(slot);
  slot.append(image);
  thumbnails.set(slot, {image, path:image.getAttribute('src')});
  onScreen.observe(slot);
}

let stylesheet;
function stylePlots() {
  if (stylesheet) return;
  stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = '/js/catalog-drawing.css';
  document.head.append(stylesheet);
}

const watched = new WeakSet();
// Hover previews and carts replace their contents. Observe only those small regions.
export function watch(region) {
  if (!region || watched.has(region)) return;
  watched.add(region);
  stylePlots();
  const sync = image => {
    const entry = thumbnails.get(image.parentElement);
    if (entry?.path === image.getAttribute('src')) return;
    if (entry || image.matches(sources)) refresh(image);
  };
  function matches(element, selector, visit) {
    if (element.nodeType !== Node.ELEMENT_NODE) return;
    if (element.matches(selector)) visit(element);
    element.querySelectorAll(selector).forEach(visit);
  }
  new MutationObserver(changes => {
    for (const change of changes) {
      if (change.type === 'attributes') { sync(change.target); continue; }
      for (const node of change.removedNodes) matches(node, '.catalog-thumb', slot => {
        if (!slot.isConnected) forget(slot);
      });
      for (const node of change.addedNodes) matches(node, sources, image => {
        if (region.contains(image)) sync(image);
      });
    }
  }).observe(region, {subtree:true, childList:true, attributes:true, attributeFilter:['src']});
  region.querySelectorAll(sources).forEach(sync);
}

export function enhance() {
  stylePlots();
  const carts = () => document.querySelectorAll('[data-legend-grid],.bc-items').forEach(watch);
  carts();
  document.addEventListener('DOMContentLoaded', carts, {once:true});
  for (const card of document.querySelectorAll('.block-card:has(.block-actions.handed)')) {
    const hand = document.createElement('select');
    hand.dataset.catalogHand = '';
    hand.setAttribute('aria-label','Preview arrow direction');
    for (const button of card.querySelectorAll('[data-block-add]')) {
      const link = button.nextElementSibling;
      hand.add(new Option(link.textContent.replace(/\s+DWG$/i,''), button.dataset.blockAdd));
    }
    const hashHand = () => {
      const option = [...hand.options].find(item => '#' + item.value.toLowerCase() === location.hash.toLowerCase());
      if (option) { hand.value = option.value; refresh(card.querySelector('.block-zoom img')); }
    };
    card.querySelector('figcaption strong').after(hand);
    hand.addEventListener('change', () => refresh(card.querySelector('.block-zoom img')));
    window.addEventListener('hashchange', hashHand);
    hashHand();
  }
  document.querySelectorAll(sources).forEach(refresh);
  // Sign-chart filters change the existing <img> between agency art and CAD variants.
  for (const grid of document.querySelectorAll('.sgrid')) {
    new MutationObserver(changes => {
      for (const image of new Set(changes.map(change => change.target))) {
        if (image.matches('img')) refresh(image);
      }
    }).observe(grid, {subtree:true,attributes:true,attributeFilter:['src']});
  }
  for (const image of document.querySelectorAll('.sdetail-img img[src^="/signs/"]:not(.sheet)')) {
    const label = document.createElement('small');
    label.className = 'sign-art-caption';
    label.textContent = 'Sign face artwork';
    image.after(label);
  }
}
