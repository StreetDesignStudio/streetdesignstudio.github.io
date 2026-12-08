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
    /* One list: rows match on their own name, on their group name, or on a part inside them. */
    const groups = [...root.querySelectorAll('#layer-rows .um-group')];
    if (term && !savedOpen.size) for (const group of groups) savedOpen.set(group, group.open);
    let matches = 0;
    for (const group of groups) {
      const inGroup = normalize(group.querySelector('.um-group-name')?.textContent || '').includes(term);
      let shown = 0;
      for (const row of group.querySelectorAll('.um-row')) {
        row.hidden = !!term && !inGroup && !normalize(row.textContent).includes(term);
        if (!row.hidden) shown++;
      }
      group.hidden = !!term && shown === 0;
      if (term && shown) group.open = true;
      matches += shown;
    }
    if (!term) {
      for (const [detail, wasOpen] of savedOpen) detail.open = wasOpen;
      savedOpen.clear();
    }
    status.hidden = !term;
    status.textContent = term ? (matches ? `${matches} ${matches === 1 ? 'layer matches' : 'layers match'}` : 'No matching layers. Try curb, signs, parking or counts.') : '';
  }
  field.addEventListener('input', filter);
  field.addEventListener('search', filter);
  const reset = () => { field.value = ''; filter(); field.focus(); };
  clear?.addEventListener('click', reset);
  filter();
  return () => { field.removeEventListener('input', filter); field.removeEventListener('search', filter); clear?.removeEventListener('click', reset); };
}
