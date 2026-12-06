/**
 * Shared Engineering Representation Rule Registry Consumer for /map/, /poc/, and BlockLab.
 *
 * Loads the persistent centralized rule registry (/data/representation-rules.json) so that
 * map views, CAD workspaces, and drawing exports enforce the exact same 8-level precedence
 * hierarchy, 90-degree standardized driveway rule, finite 10-family LA BOE/Caltrans ADA curb
 * ramp library, endpoint-based crosswalk rules, tangential curb return curves, and 100%
 * Polyline-only (LWPOLYLINE) CAD rules (LINE command permanently removed).
 */

let _rulesPromise = null;

export async function loadRepresentationRules(siteURL) {
  if (!_rulesPromise) {
    const url = typeof siteURL === 'function'
      ? siteURL('data/representation-rules.json')
      : '/data/representation-rules.json';
    _rulesPromise = fetch(url, {cache: 'no-cache'})
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null);
  }
  return _rulesPromise;
}

export function formatRuleSummaryLine(rules) {
  if (!rules) return 'Representation Rules v2.0 · 90° Driveways · 10-Family Ramps · Polyline-Only CAD';
  const precCount = Array.isArray(rules.precedence_hierarchy) ? rules.precedence_hierarchy.length : 8;
  const ramps = rules.curb_ramp_typology || rules.curb_ramp_families;
  const rampCount = ramps ? Object.keys(ramps).length : 10;
  const libCount = Array.isArray(rules.representation_library)
    ? rules.representation_library.length
    : (rules.representation_library ? Object.keys(rules.representation_library).length : 28);
  return `Rules v${rules.schema_version || rules.version || '2.0.0'} · ${precCount}-Level Precedence · 90° Driveways · ${rampCount} Ramp Families · ${libCount} Assets · Polyline-Only (No LINE)`;
}

export function describeRampFamily(rules, familyId) {
  const ramps = rules?.curb_ramp_typology || rules?.curb_ramp_families;
  const f = ramps?.[familyId];
  if (!f) return familyId || 'unclassified';
  return `${f.name || f.label} (${f.standard_ref})`;
}

export function describeCrossingClass(cls) {
  const map = {
    observed_marked_crosswalk: 'Observed Marked Crosswalk',
    inferred_pedestrian_connection: 'Inferred Ped Connection',
    unmarked_crossing: 'Unmarked Legal Crossing',
    unresolved_crossing: 'Unresolved Crossing (Review)',
  };
  return map[cls] || cls || 'unknown';
}
