// Client-side filter for static West Coast state and agency directory pages.
(() => {
  const norm = s => (s || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();

  function initAgencyList() {
    const input = document.getElementById('state-agency-filter');
    const grid = document.querySelector('.state-agency-grid');
    if (!input || !grid) return;
    const status = document.getElementById('state-agency-status');
    const reset = document.getElementById('state-agency-reset');
    const cards = [...grid.querySelectorAll('.state-agency-card')];
    const total = cards.length;
    const params = new URLSearchParams(location.search);
    if (params.get('q')) input.value = params.get('q');

    function apply() {
      const q = norm(input.value);
      const terms = q ? q.split(' ') : [];
      let shown = 0;
      for (const card of cards) {
        const hay = norm(card.dataset.search || card.textContent);
        const ok = !terms.length || terms.every(t => hay.includes(t));
        card.hidden = !ok;
        if (ok) shown++;
      }
      if (status) status.textContent = shown === total ? `${total} agencies` : `${shown} of ${total} agencies`;
      if (reset) reset.hidden = !q;
    }

    input.addEventListener('input', apply);
    if (reset) {
      reset.addEventListener('click', () => {
        input.value = '';
        apply();
        input.focus();
      });
    }
    apply();
  }

  function initRecordTable() {
    const input = document.getElementById('state-record-filter');
    const sections = [...document.querySelectorAll('.state-category-section')];
    if (!input || !sections.length) return;
    const filesSelect = document.getElementById('state-file-filter');
    const status = document.getElementById('state-record-status');
    const reset = document.getElementById('state-record-reset');
    const rows = sections.flatMap(sec => [...sec.querySelectorAll('tbody tr')].map(tr => ({ sec, tr })));
    const total = rows.length;
    const params = new URLSearchParams(location.search);
    if (params.get('q')) input.value = params.get('q');
    if (filesSelect && params.get('files')) {
      const val = params.get('files').toLowerCase();
      if ([...filesSelect.options].some(o => o.value === val)) filesSelect.value = val;
    }

    function apply() {
      const q = norm(input.value);
      const terms = q ? q.split(' ') : [];
      const fileMode = filesSelect ? filesSelect.value : '';
      let shown = 0;
      const secCounts = new Map(sections.map(s => [s, 0]));
      for (const { sec, tr } of rows) {
        const hay = norm(tr.dataset.search || tr.textContent);
        const formats = (tr.dataset.formats || '').split(' ');
        const matchText = !terms.length || terms.every(t => hay.includes(t));
        const matchFile = !fileMode || formats.includes(fileMode);
        const ok = matchText && matchFile;
        tr.hidden = !ok;
        if (ok) {
          shown++;
          secCounts.set(sec, (secCounts.get(sec) || 0) + 1);
        }
      }
      for (const sec of sections) {
        sec.hidden = (secCounts.get(sec) || 0) === 0;
      }
      if (status) {
        status.textContent = shown === total
          ? `${total.toLocaleString('en-US')} records`
          : `${shown.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} records`;
      }
      if (reset) reset.hidden = !q && !fileMode;
    }

    input.addEventListener('input', apply);
    if (filesSelect) filesSelect.addEventListener('change', apply);
    if (reset) {
      reset.addEventListener('click', () => {
        input.value = '';
        if (filesSelect) filesSelect.value = '';
        apply();
        input.focus();
      });
    }
    apply();
  }

  document.addEventListener('DOMContentLoaded', () => {
    initAgencyList();
    initRecordTable();
  });
})();
