/* BlockLab as an SDS application: keep the CAD engine untouched. */
(() => {
  "use strict";
  const root = document.getElementById("appRoot");
  const header = root?.querySelector(":scope > .app-main > header");
  if (!root || !header || document.getElementById("sdsFullscreen")) return;
  const brand = document.createElement("a");
  brand.href = "/";
  brand.className = "sds-site-brand";
  brand.setAttribute("aria-label", "Street Design Studio — home");
  brand.title = "Street Design Studio — home";
  brand.innerHTML = '<img src="/brand/wordmark.svg" alt="Street Design Studio" />';
  header.prepend(brand);

  const group = document.createElement("div");
  group.className = "sds-app-controls";
  group.setAttribute("role", "group");
  group.setAttribute("aria-label", "Workspace display controls");
  const make = (id, label, tip) => {
    const b = document.createElement("button");
    b.type = "button";
    b.id = id;
    b.className = "btn sds-view-btn";
    b.textContent = label;
    b.title = tip;
    return b;
  };
  const paletteBtn = make("sdsLibraryToggle", "Hide library", "Collapse the block palette to use more canvas width");
  paletteBtn.setAttribute("aria-pressed", "false");
  const fullscreenBtn = make("sdsFullscreen", "Full screen", "Use the entire display for BlockLab; press Escape to exit");
  fullscreenBtn.setAttribute("aria-pressed", "false");
  group.append(paletteBtn, fullscreenBtn);
  const exportBtn = document.getElementById("btnHdrDwg");
  header.insertBefore(group, exportBtn || null);

  const note = document.createElement("span");
  note.className = "sds-app-notice";
  note.setAttribute("role", "status");
  note.setAttribute("aria-live", "polite");
  note.hidden = true;
  header.append(note);

  const sync = () => {
    const full = document.fullscreenElement === root || root.classList.contains("sds-maximized");
    fullscreenBtn.textContent = full ? "Exit full screen" : "Full screen";
    fullscreenBtn.setAttribute("aria-pressed", String(full));
    fullscreenBtn.title = full ? "Exit full-screen workspace" : "Use the entire display for BlockLab";
  };
  const notify = message => {
    note.textContent = message;
    note.hidden = !message;
  };
  const resizeCanvas = () => requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));

  paletteBtn.addEventListener("click", () => {
    const hidden = root.classList.toggle("sds-library-hidden");
    paletteBtn.textContent = hidden ? "Show library" : "Hide library";
    paletteBtn.setAttribute("aria-pressed", String(hidden));
    paletteBtn.title = hidden ? "Restore block palette" : "Collapse block palette";
    resizeCanvas();
  });

  fullscreenBtn.addEventListener("click", async () => {
    if (document.fullscreenElement === root) {
      try { await document.exitFullscreen(); } catch (_) { /* browser exit fallback below */ }
      sync();
      resizeCanvas();
      return;
    }
    if (root.classList.contains("sds-maximized")) {
      root.classList.remove("sds-maximized");
      notify("");
      sync();
      resizeCanvas();
      return;
    }
    if (typeof root.requestFullscreen === "function") {
      try {
        await root.requestFullscreen({ navigationUI: "hide" });
        notify("");
        sync();
        resizeCanvas();
        return;
      } catch (_) { /* iOS and embedded browsers may reject Fullscreen API */ }
    }
    root.classList.add("sds-maximized");
    notify("Expanded view active. Browser full screen is unavailable on this device.");
    sync();
    resizeCanvas();
  });
  document.addEventListener("fullscreenchange", () => { sync(); resizeCanvas(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && root.classList.contains("sds-maximized")) {
      root.classList.remove("sds-maximized");
      notify("");
      sync();
      resizeCanvas();
    }
  });

  // Preserve the existing BlockLab hash-based view switching and data engine.
  const path = window.location.hash;
  if (path === "#workspace" || path === "#blocks") {
    // BlockLab's own router owns this state. The shell adds no competing router.
    root.dataset.sdsEntry = path.slice(1);
  }
  sync();
})();
