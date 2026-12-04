/* Search the two published layer catalogs without changing selected layers. */
export function setupLayerFilter(root) {
  const field = root.querySelector('#map-layer-filter');
  const status = root.querySelector('#map-layer-filter-status');
  const clear = root.querySelector('#map-layer-filter-clear');
  if (!field || !status) return () => {};
  const savedOpen = new Map();
  const normalize = value => String(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  function filter() {
    const term = normalize(field.value).trim();
    if (clear) clear.disabled = !field.value;
    const sections = [...root.querySelectorAll('[data-layer-family]')];
    const details = sections.flatMap(section => [section, ...section.querySelectorAll('details')]);
    if (term && !savedOpen.size) for (const detail of details) savedOpen.set(detail, detail.open);
    let matches = 0;
    for (const section of sections) {
      let sectionMatches = 0;
      for (const row of section.querySelectorAll('.um-reference-row, [data-dl]')) {
        const label = row.querySelector('label')?.textContent || row.textContent;
        row.hidden = !!term && !normalize(label).includes(term);
        if (!row.hidden) sectionMatches++;
      }
      for (const group of section.querySelectorAll('details[data-g]')) {
        group.hidden = !!term && ![...group.querySelectorAll('[data-dl]')].some(row => !row.hidden);
        if (term && !group.hidden) group.open = true;
      }
      section.hidden = !!term && sectionMatches === 0;
      if (term && sectionMatches) section.open = true;
      matches += sectionMatches;
    }
    if (!term) {
      for (const [detail, wasOpen] of savedOpen) detail.open = wasOpen;
      savedOpen.clear();
    }
    status.hidden = !term;
    status.textContent = term ? (matches ? `${matches} ${matches === 1 ? 'layer matches' : 'layers match'}` : 'No matching layers. Try curb, sidewalk, transit or traffic.') : '';
  }
  field.addEventListener('input', filter);
  field.addEventListener('search', filter);
  const reset = () => { field.value = ''; filter(); field.focus(); };
  clear?.addEventListener('click', reset);
  filter();
  return () => { field.removeEventListener('input', filter); field.removeEventListener('search', filter); clear?.removeEventListener('click', reset); };
}
