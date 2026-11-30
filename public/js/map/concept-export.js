import { validateSketch, summarizeSketch, geoJSONText, projectJSONText } from './concept-geometry.js';

const panel = document.querySelector('[data-concept-export]');
if (panel) {
  const find = key => panel.querySelector(`[data-concept-${key}]`);
  const message = find('status'), rows = find('rows'), name = find('name');
  const geoButton = find('geojson'), projectButton = find('project');
  let current = null, generation = 0;
  const clearButton=document.createElement('button');clearButton.type='button';clearButton.className='ai-btn ghost';clearButton.dataset.conceptClear='';clearButton.textContent='Clear selection';
  find('load').after(clearButton);
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const featureWord = count => count === 1 ? 'feature' : 'features';

  function status(text, error = false) {
    message.textContent = text;
    message.dataset.error = String(error);
  }
  function display(input, source) {
    const collection = validateSketch(input), summary = summarizeSketch(collection);
    current = collection;
    find('count').textContent = summary.featureCount.toLocaleString();
    find('count-label').textContent = featureWord(summary.featureCount);
    find('vertices').textContent = summary.coordinatePositions.toLocaleString();
    find('length').textContent = number.format(summary.horizontalLengthFeet);
    find('bounds').textContent = summary.boundingBox ? summary.boundingBox.map(n => n.toFixed(6)).join(', ') : 'No geometry';
    rows.replaceChildren();
    summary.features.slice(0, 100).forEach(feature => {
      const row = document.createElement('tr');
      for (const value of [feature.id ?? `Feature ${feature.index + 1}`, feature.geometryType,
        feature.coordinatePositions, number.format(feature.horizontalLengthFeet)]) {
        const cell = document.createElement('td'); cell.textContent = String(value); row.append(cell);
      }
      rows.append(row);
    });
    geoButton.disabled = projectButton.disabled = summary.featureCount === 0;
    status(summary.featureCount ? `${source}: ${summary.featureCount.toLocaleString()} ${featureWord(summary.featureCount)} ready to export${summary.featureCount > 100 ? ' (first 100 shown)' : ''}.`
      : 'The saved sketch is empty. Draw geometry on the map, then load it here.');
  }
  function loadSketch() {
    generation++;
    try {
      const live = window.SSSMap?.getSketch?.();
      const input = live || JSON.parse(localStorage.getItem('sss-map-sketch-v1') || 'null');
      if (!input) throw new Error('No saved map sketch found. Draw geometry on the map first, or import a GeoJSON file.');
      display(input, 'Saved map sketch');
    } catch (error) { status(error.message, true); }
  }
  function download(kind) {
    if (!current || !current.features.length) return;
    try {
      const exportedAt = new Date().toISOString();
      const title = name.value.trim() || 'Street concept sketch';
      const content = kind === 'geojson' ? geoJSONText(current) : projectJSONText(current, { name: title, exportedAt });
      const stem = title.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'street-concept';
      const stamp = exportedAt.replace(/[-:.]/g, '');
      const url = URL.createObjectURL(new Blob([content], { type: kind === 'geojson' ? 'application/geo+json' : 'application/json' }));
      const link = document.createElement('a'); link.href = url; link.download = `${stem}--${stamp}.${kind === 'geojson' ? 'geojson' : 'json'}`;
      document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status(`Prepared ${kind === 'geojson' ? 'GeoJSON' : 'concept JSON'} download with ${current.features.length.toLocaleString()} ${featureWord(current.features.length)}.`);
    } catch (error) { status(error.message, true); }
  }
  find('load').addEventListener('click', loadSketch);
  clearButton.addEventListener('click',()=>{
    generation++;display({type:'FeatureCollection',features:[]},'Export selection');name.value='Street concept sketch';find('file').value='';
    status('Selection cleared. Load your saved map sketch or import a file.');
  });
  find('file').addEventListener('change', async event => {
    const file = event.target.files?.[0]; if (!file) return;
    const ticket=++generation;
    try {
      if (file.size > 25 * 1024 * 1024) throw new Error('Choose a sketch file smaller than 25 MiB.');
      const input = JSON.parse(await file.text());
      if(ticket!==generation)return;
      display(input.geometry?.type === 'FeatureCollection' && input.schema === 'sss.street-concept.sketch.v1' ? input.geometry : input, file.name);
      name.value = input.schema === 'sss.street-concept.sketch.v1' && typeof input.name === 'string' ? input.name : file.name.replace(/\.(?:geojson|json)$/i, '');
    } catch (error) { if(ticket===generation)status(error.message, true); }
  });
  geoButton.addEventListener('click', () => download('geojson'));
  projectButton.addEventListener('click', () => download('project'));
  window.addEventListener('sss:map-sketch', event => { try { display(event.detail, 'Current map sketch'); } catch (error) { status(error.message, true); } });
  window.addEventListener('storage', event => { if (event.key === 'sss-map-sketch-v1') loadSketch(); });
  loadSketch();
}
