// The title owns page navigation. Authored headings stay open; catalog filters,
// sheet controls and deliberate disclosures retain their own controls.
(() => {
  const article = document.querySelector('.sl-markdown-content');
  if (!article) return;
  function revealHash() {
    let id;
    try { id = decodeURIComponent(location.hash.slice(1)); } catch { return; }
    const target = id && document.getElementById(id);
    if (!target || !article.contains(target)) return;
    for (let detail = target.closest('details'); detail; detail = detail.parentElement?.closest('details')) detail.open = true;
    const gallery = target.closest('.slide-wrap');
    if (gallery) {
      gallery.classList.add('open');
      const button = gallery.querySelector('.slide-all');
      if (button) { button.setAttribute('aria-expanded', 'true'); button.textContent = 'Show one row'; }
    }
    requestAnimationFrame(() => target.scrollIntoView({block: 'start'}));
  }
  if (location.hash) revealHash();
  addEventListener('hashchange', revealHash);
})();
