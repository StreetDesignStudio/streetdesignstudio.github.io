/**
 * Centralized Free Public Imagery Registry Client (Standalone — Zero AI Dependency).
 *
 * Consumes /data/imagery-registry.json across /map/, /poc/, and any future SDS mapping
 * interface. Automatically identifies available public aerial and historical imagery for
 * any viewport location across all 6 Southern California counties + Federal archives,
 * tracks acquisition dates vs. publication dates, native GSD, max meaningful zoom, and
 * automatic fallback chains.
 */

const REGISTRY_URL = "/data/imagery-registry.json";

let _cachedRegistry = null;
let _loadPromise = null;

export async function loadImageryRegistry() {
  if (_cachedRegistry) return _cachedRegistry;
  if (_loadPromise) return _loadPromise;
  _loadPromise = fetch(REGISTRY_URL, { cache: "no-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status} loading imagery-registry.json`);
      return r.json();
    })
    .then((data) => {
      _cachedRegistry = data;
      return data;
    })
    .catch((err) => {
      _loadPromise = null;
      throw err;
    });
  return _loadPromise;
}

export function getCachedImageryRegistry() {
  return _cachedRegistry;
}

export function bboxContains(bbox, lon, lat) {
  return (
    Array.isArray(bbox) &&
    bbox.length === 4 &&
    lon >= bbox[0] &&
    lon <= bbox[2] &&
    lat >= bbox[1] &&
    lat <= bbox[3]
  );
}

/**
 * Return all active browser-compatible imagery sources covering (lon, lat),
 * ranked by task suitability ("striping" | "curbs" | "overview" | "historical").
 */
export function sourcesForPoint(registry, lon, lat, opts = {}) {
  if (!registry || !Array.isArray(registry.sources)) return [];
  const task = opts.task || "striping";
  const includeHistorical = opts.includeHistorical !== false;
  const browserOnly = opts.browserOnly !== false;
  const hits = registry.sources.filter((src) => {
    if (src.status !== "active") return false;
    if (browserOnly && !src.browser_compatible) return false;
    if (!includeHistorical && src.historical && (src.category === "historical_local" || src.category === "historical_archive")) {
      return false;
    }
    return bboxContains(src.bbox, lon, lat);
  });
  hits.sort((a, b) => {
    const pa = (a.task_priority && a.task_priority[task]) || 0;
    const pb = (b.task_priority && b.task_priority[task]) || 0;
    if (pb !== pa) return pb - pa;
    const ga = typeof a.native_gsd_ft === "number" ? a.native_gsd_ft : 99;
    const gb = typeof b.native_gsd_ft === "number" ? b.native_gsd_ft : 99;
    if (ga !== gb) return ga - gb;
    return (b.acquisition_year || 0) - (a.acquisition_year || 0);
  });
  return hits;
}

export function historicalSourcesForPoint(registry, lon, lat) {
  return sourcesForPoint(registry, lon, lat, { task: "historical", includeHistorical: true, browserOnly: true }).filter(
    (s) => s.historical
  );
}

export function bestSourceForPoint(registry, lon, lat, task = "striping") {
  const list = sourcesForPoint(registry, lon, lat, { task, includeHistorical: task === "historical", browserOnly: true });
  return list[0] || null;
}

export function getSourceById(registry, sourceId) {
  if (!registry || !Array.isArray(registry.sources)) return null;
  return registry.sources.find((s) => s.id === sourceId) || null;
}

export function formatSourceMeta(src) {
  if (!src) return "No aerial source selected";
  const gsd = typeof src.native_gsd_ft === "number" ? `${src.native_gsd_ft.toFixed(2)} ft GSD` : "GSD varies";
  const acq = src.acquisition_date || String(src.acquisition_year || "date unknown");
  const z = src.max_meaningful_zoom ? `Z${src.max_meaningful_zoom}` : "";
  return `${src.short_name || src.name} · ${acq} · ${gsd} · ${z}`;
}

export function maplibreTileTemplate(src) {
  if (!src || !src.tile_url) return null;
  return src.tile_url;
}
