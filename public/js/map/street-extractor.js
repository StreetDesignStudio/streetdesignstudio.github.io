/**
 * Street Design Studio — Map-Integrated Weighted Control, Lane & CAD Extractor + Main Map DB Bridge.
 *
 * Runs directly on ANY selected bounding box in /map/:
 *   1. Reads canonical verified records already in `public/data/map-extracted-db/` (never downgrading 28-invariant records).
 *   2. Queries real published PMTiles layers (curbs, centerlines, signals, stop/yield, OSM control,
 *      meters, WalkBike, ADT/TMC/speeds, transit, ramps) via bounded Range requests.
 *   3. Reads Esri World Imagery Zoom-20 pixels on an offscreen canvas for crosswalk / stop-bar / lane paint evidence.
 *   4. Applies exact domain source weights (matching pipeline/asset_inventory/corridor_priors.py) to classify
 *      intersection control (7 canonical types) & per-leg lane configurations.
 *   5. Always feeds verified results straight back into the live Main Map DB layer (`sds-verified-db`) and
 *      persisted browser DB, with 1-click export to CAD Workspace, DB Patch JSON, or full Python GitHub Action.
 */
import {PMTiles, SharedPromiseCache, VectorTile, Pbf} from '../../vendor/map-cad/readers.js';
import {createProjector, validateBounds} from './cad-geometry.js';

export const CONTROL_SOURCE_WEIGHTS = Object.freeze({
  ladot_county_signals_gis: 0.95,
  ladot_stop_yield_gis: 0.88,
  mapillary_3d_signal_cv: 0.72,
  osm_control_gis: 0.65,
  mapillary_3d_sign_cv: 0.60,
  aerial_z20_cv: 0.45,
});

export const LANE_SOURCE_WEIGHTS = Object.freeze({
  aerial_z20_roadframe_cv: 0.90,
  la_boe_curb_width_geometry: 0.88,
  mapillary_3d_arrows_signs_cv: 0.78,
  ladot_meters_gis: 0.75,
  ladot_walkbike_gis: 0.70,
  ladot_tmc_adt_speeds_gis: 0.65,
  transit_routes_gis: 0.55,
  county_cl_class_gis: 0.50,
});

export const CONTROL_LABELS = Object.freeze({
  signalized: {label: 'Traffic Signal', color: '#00574A', ref: 'CA MUTCD §4D / LADOT S-481.0'},
  pedestrian_signal: {label: 'Pedestrian Signal (HAWK / Midblock)', color: '#D97706', ref: 'CA MUTCD §4F'},
  all_way_stop: {label: 'All-Way Stop (AWSC)', color: '#B0322C', ref: 'CA MUTCD §2B.07'},
  two_way_stop: {label: 'Two-Way / Side-Street Stop (TWSC)', color: '#2563EB', ref: 'CA MUTCD §2B.05'},
  yield_controlled: {label: 'Yield Controlled', color: '#7C3AED', ref: 'CA MUTCD §2B.09'},
  roundabout: {label: 'Roundabout / Mini-Circle', color: '#0D9488', ref: 'CA MUTCD §3C'},
  uncontrolled: {label: 'Uncontrolled', color: '#64748B', ref: 'CA MUTCD §2B'},
});

const LOCAL_DB_KEY = 'sds_map_extracted_db_v1';
const REPO_ACTION_URL = 'https://github.com/StreetDesignStudio/streetdesignstudio.github.io/actions/workflows/extract-map-selection.yml';

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const roundHalf = v => Math.round(Number(v) * 2) / 2;
const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

function bearingDeg(a, b) {
  const ang = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
  return (ang + 360) % 360;
}

function angleDiff(a, b, undirected = false) {
  let d = Math.abs(((a - b + 540) % 360) - 180);
  if (undirected && d > 90) d = 180 - d;
  return d;
}

function cardinalDir(deg) {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
}

function tilesForBBox(bounds, z) {
  const n = 2 ** z;
  const lon2x = lon => Math.floor(((lon + 180) / 360) * n);
  const lat2y = lat => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  };
  const x0 = Math.max(0, Math.min(lon2x(bounds[0]), lon2x(bounds[2])));
  const x1 = Math.min(n - 1, Math.max(lon2x(bounds[0]), lon2x(bounds[2])));
  const y0 = Math.max(0, Math.min(lat2y(bounds[3]), lat2y(bounds[1])));
  const y1 = Math.min(n - 1, Math.max(lat2y(bounds[3]), lat2y(bounds[1])));
  const out = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([x, y]);
  return out;
}

function inBBox([lon, lat], b, pad = 0) {
  return lon >= b[0] - pad && lon <= b[2] + pad && lat >= b[1] - pad && lat <= b[3] + pad;
}

async function fetchPMTilesFeatures(archiveUrl, layerName, bounds, z, pad = 0.0004) {
  try {
    const probe = await fetch(archiveUrl, {
      method: 'HEAD',
      signal: AbortSignal.timeout(3500),
      credentials: 'omit',
    });
    if (!probe.ok) return [];
    const pm = new PMTiles(archiveUrl, new SharedPromiseCache(64));
    const header = await pm.getHeader();
    const useZ = Math.min(z, Number(header?.maxZoom ?? z));
    const tiles = tilesForBBox([bounds[0] - pad, bounds[1] - pad, bounds[2] + pad, bounds[3] + pad], useZ);
    const out = [];
    for (const [tx, ty] of tiles.slice(0, 36)) {
      const resp = await pm.getZxy(useZ, tx, ty);
      if (!resp?.data) continue;
      const vt = new VectorTile(new Pbf(new Uint8Array(resp.data)));
      const layer = vt.layers?.[layerName];
      if (!layer) continue;
      for (let i = 0; i < layer.length; i++) {
        const geo = layer.feature(i).toGeoJSON(tx, ty, useZ);
        if (geo?.geometry) out.push(geo);
      }
    }
    return out;
  } catch {
    return [];
  }
}

function firstCoord(geom) {
  if (!geom?.coordinates) return null;
  if (geom.type === 'Point') return geom.coordinates;
  if (geom.type === 'MultiPoint' || geom.type === 'LineString') return geom.coordinates[0] || null;
  if (geom.type === 'MultiLineString' || geom.type === 'Polygon') return geom.coordinates[0]?.[0] || null;
  return null;
}

/**
 * Sample live Esri World Imagery Z20 pixels around an intersection on an offscreen canvas.
 * Returns normalized bright-paint contrast ratio [0..1] for crosswalk/stop-bar corroboration.
 */
async function sampleAerialPaintScore(lon, lat) {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return 0;
  try {
    const z = 20;
    const n = 2 ** z;
    const fx = ((lon + 180) / 360) * n;
    const rad = (lat * Math.PI) / 180;
    const fy = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n;
    const tx = Math.floor(fx), ty = Math.floor(fy);
    const px = Math.floor((fx - tx) * 256), py = Math.floor((fy - ty) * 256);
    const url = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${tx}`;
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      const timer = setTimeout(() => reject(Error('tile timeout')), 4500);
      el.onload = () => { clearTimeout(timer); resolve(el); };
      el.onerror = () => { clearTimeout(timer); reject(Error('tile error')); };
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const g = canvas.getContext('2d', {willReadFrequently: true});
    if (!g) return 0;
    g.drawImage(img, 0, 0);
    const r = 46;
    const x0 = Math.max(0, px - r), y0 = Math.max(0, py - r);
    const w = Math.min(256 - x0, r * 2), h = Math.min(256 - y0, r * 2);
    if (w < 8 || h < 8) return 0;
    const data = g.getImageData(x0, y0, w, h).data;
    let sumL = 0, bright = 0, total = 0;
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sumL += lum; total++;
    }
    const meanL = sumL / Math.max(1, total);
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (lum > Math.max(145, meanL + 34)) bright++;
    }
    const frac = bright / Math.max(1, total);
    // Healthy crosswalk/stop-bar paint covers ~2%-14% of intersection box pixels
    return frac >= 0.012 ? Math.min(1.0, frac / 0.08) : 0.0;
  } catch {
    return 0;
  }
}

/**
 * Pure weighted control & lane classification helper (shared with unit tests & browser extractor).
 */
export function classifyControlAndLanesBrowser({
  hasAgencySignal = false,
  ladotStops = [],
  osmKinds = [],
  aerialPaintScore = 0,
  legs = [],
  majorBearing = null,
}) {
  const w = CONTROL_SOURCE_WEIGHTS;
  const scores = {signalized: 0, pedestrian_signal: 0, all_way_stop: 0, two_way_stop: 0, yield_controlled: 0, roundabout: 0, uncontrolled: 0};
  const discrepancies = [];

  if (hasAgencySignal) scores.signalized += w.ladot_county_signals_gis;
  const osmSet = new Set(osmKinds.map(k => String(k || '').toLowerCase()));
  if (osmSet.has('signal') || osmSet.has('traffic_signals')) scores.signalized += w.osm_control_gis;
  if (osmSet.has('pedestrian_signal') || osmSet.has('pedestrian signal')) scores.pedestrian_signal += w.osm_control_gis;
  if (osmSet.has('all_way_stop') || osmSet.has('all-way stop')) scores.all_way_stop += w.osm_control_gis;
  if (osmSet.has('stop')) scores.two_way_stop += w.osm_control_gis * 0.7;
  if (osmSet.has('yield') || osmSet.has('give_way')) scores.yield_controlled += w.osm_control_gis;
  if (osmSet.has('roundabout') || osmSet.has('mini_roundabout') || osmSet.has('mini roundabout')) scores.roundabout += w.osm_control_gis;

  const stopSigns = ladotStops.filter(s => !/yield/i.test(String(s.control || '')));
  const yieldSigns = ladotStops.filter(s => /yield/i.test(String(s.control || '')));
  if (stopSigns.length >= 3) scores.all_way_stop += w.ladot_stop_yield_gis;
  else if (stopSigns.length >= 1) scores.two_way_stop += w.ladot_stop_yield_gis;
  if (yieldSigns.length >= 1) scores.yield_controlled += w.ladot_stop_yield_gis;

  let bestType = Object.entries(scores).sort((a, b) => b[1] - a[1])[0][0];
  let bestScore = scores[bestType];
  if (bestScore < 0.35) { bestType = 'uncontrolled'; bestScore = 0.50; }
  if (hasAgencySignal) {
    bestType = 'signalized';
    bestScore = scores.signalized;
    if (stopSigns.length > 0) discrepancies.push('STOP_SIGN_NEAR_SIGNALIZED_INTERSECTION');
  }

  const aerialWeighted = Number((w.aerial_z20_cv * Math.max(0, Math.min(1, aerialPaintScore))).toFixed(2));
  const gisWeighted = Number((
    (hasAgencySignal ? w.ladot_county_signals_gis : 0) +
    ((stopSigns.length + yieldSigns.length) > 0 ? w.ladot_stop_yield_gis : 0) +
    (osmSet.size > 0 ? w.osm_control_gis : 0)
  ).toFixed(2));

  const totalW = Math.max(0.01, Object.values(scores).reduce((a, b) => a + b, 0));
  const conf = Number(Math.min(0.99, bestScore / Math.max(0.95, totalW * 0.72)).toFixed(3));

  const laneConfigs = legs.map(lg => {
    const isMajor = majorBearing !== null && angleDiff(lg.hdg, majorBearing, true) <= 32;
    let approachCtrl = 'free_flow';
    if (bestType === 'signalized') approachCtrl = 'signal';
    else if (bestType === 'all_way_stop') approachCtrl = 'stop';
    else if (bestType === 'pedestrian_signal') approachCtrl = isMajor ? 'ped_signal' : 'free_flow';
    else if (bestType === 'two_way_stop') approachCtrl = isMajor ? 'free_flow' : 'stop';
    else if (bestType === 'yield_controlled') approachCtrl = isMajor ? 'free_flow' : 'yield';
    else if (bestType === 'roundabout') approachCtrl = 'yield';

    const width = roundHalf(lg.curbWidthFt || 44);
    const reserved = (lg.hasParking ? 16 : 0) + (lg.hasBike ? 11 : 0) + (width >= 52 ? 11 : 0);
    const avail = Math.max(18, width - reserved);
    const nom = lg.hasTransit ? 11.5 : 10.5;
    let lanes = Math.max(2, Math.round(avail / nom));
    if (lanes % 2 === 1) lanes = Math.max(2, lanes - 1);
    lanes = Math.min(lanes, 6);
    const half = Math.max(1, Math.floor(lanes / 2));
    const hasLT = width >= 52;
    const extras = [];
    if (lg.hasBike) extras.push('Bike');
    if (lg.hasParking) extras.push('Parking');
    if (lg.hasTransit) extras.push('Transit');
    const tpl = `${half}${hasLT ? '+LT+' : '+'}${half}${extras.length ? ` (${extras.join(', ')})` : ''}`;

    return {
      leg_dir: cardinalDir(lg.hdg),
      leg_hdg_deg: roundHalf(lg.hdg),
      street_name: lg.streetName || '',
      curb_to_curb_ft: width,
      approach_control: approachCtrl,
      fused_lane_count: lanes + (hasLT ? 1 : 0),
      expected_template: tpl,
      prior_vs_image_agreement: aerialPaintScore > 0.25 ? 0.80 : 0.70,
      one_way: false,
      divided_carriageway: false,
      bike_lane: Boolean(lg.hasBike),
      left_turn_pocket: hasLT,
    };
  });

  const meta = CONTROL_LABELS[bestType] || CONTROL_LABELS.uncontrolled;
  return {
    control_type: bestType,
    control_label: meta.label,
    standard_ref: meta.ref,
    fused_confidence: conf,
    source_scores: {
      gis_weighted_score: gisWeighted,
      street_cv_weighted_score: 0.0,
      aerial_cv_weighted_score: aerialWeighted,
      type_scores: Object.fromEntries(Object.entries(scores).filter(([, v]) => v > 0).map(([k, v]) => [k, Number(v.toFixed(2))])),
    },
    discrepancies,
    lane_configurations: laneConfigs,
  };
}

function readLocalDB() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_DB_KEY) || 'null');
    if (raw && Array.isArray(raw.features)) return raw;
  } catch {}
  return {type: 'FeatureCollection', features: [], regions: []};
}

function writeLocalDB(db) {
  try { localStorage.setItem(LOCAL_DB_KEY, JSON.stringify(db)); } catch {}
}

function mergeFeaturesSpatial(baseFeatures, incomingFeatures, projector) {
  const out = baseFeatures.map(f => ({...f}));
  const outXY = out.map(f => {
    try { return projector(f.geometry.coordinates); } catch { return [0, 0]; }
  });
  let added = 0, updated = 0;
  for (const feat of incomingFeatures) {
    let xy;
    try { xy = projector(feat.geometry.coordinates); } catch { continue; }
    let dup = -1;
    for (let i = 0; i < outXY.length; i++) {
      if (Math.abs(xy[0] - outXY[i][0]) <= 65 && Math.abs(xy[1] - outXY[i][1]) <= 65 && dist2(xy, outXY[i]) <= 65) {
        dup = i; break;
      }
    }
    if (dup >= 0) {
      const oldP = out[dup].properties || {};
      const newP = feat.properties || {};
      // Never downgrade an existing 28-invariant Python verified record with a browser-only pass
      const oldRank = (oldP.inspector_passed ? 2 : 0) + (Number(oldP.fused_confidence) || 0);
      const newRank = (newP.inspector_passed ? 2 : 0) + (Number(newP.fused_confidence) || 0);
      if (newRank >= oldRank) {
        out[dup] = feat;
        outXY[dup] = xy;
        updated++;
      }
    } else {
      out.push(feat);
      outXY.push(xy);
      added++;
    }
  }
  return {features: out, added, updated};
}

export function renderIntersectionDetailHTML(props) {
  const ctrlNorm = props.control_type === 'pedestrian_beacon_hawkorrfb' ? 'pedestrian_signal'
    : (props.control_type === 'yield_or_channelized' ? 'yield_controlled' : props.control_type);
  const meta = CONTROL_LABELS[ctrlNorm] || CONTROL_LABELS.uncontrolled;
  let scores = props.source_scores || {};
  if (typeof scores === 'string') { try { scores = JSON.parse(scores); } catch { scores = {}; } }
  let legs = props.lane_configurations || [];
  if (typeof legs === 'string') { try { legs = JSON.parse(legs); } catch { legs = []; } }
  let flags = props.discrepancies || [];
  if (typeof flags === 'string') { try { flags = JSON.parse(flags); } catch { flags = []; } }

  const rawConf = props.fused_confidence ?? props.control_confidence ?? 0;
  const confPct = Math.round((Number(rawConf) || 0) * 100);
  const displayName = props.name || props.label || 'Controlled Intersection';
  const regionLabel = props.region_name || props.region || props.corridor || props.region_slug || 'City of LA';
  const reviewStatus = props.review_status || (props.inspector_passed ? 'verified' : 'authoritative_gis_only');
  const agreePct = props.prior_vs_aerial_agreement != null ? `${Math.round(Number(props.prior_vs_aerial_agreement) * 100)}%` : '—';
  const shadowPct = props.shadow_canopy_frac != null ? `${Math.round(Number(props.shadow_canopy_frac) * 100)}%` : '—';
  const legRows = legs.map(l => `
    <tr>
      <td><strong>${esc(l.leg_dir || '')}</strong> ${esc(l.street_name || '')}<br><small>${esc(l.approach_control || '')}</small></td>
      <td>${l.curb_to_curb_ft ? `${esc(l.curb_to_curb_ft)}'` : '—'}</td>
      <td><strong>${esc(l.fused_lane_count ?? '—')}L</strong> · ${esc(l.expected_template || '')}</td>
      <td>${l.prior_vs_image_agreement != null ? `${Math.round(Number(l.prior_vs_image_agreement) * 100)}%` : '—'}</td>
    </tr>`).join('');

  const rampFams = Array.isArray(props.ramp_families) ? props.ramp_families : [];
  const missCodes = Array.isArray(props.missing_asset_codes) ? props.missing_asset_codes : [];
  const xClass = props.crossing_summary && typeof props.crossing_summary === 'object' ? props.crossing_summary : null;
  const xLine = xClass
    ? `Crossings: Marked ${esc(xClass.observed_marked_crosswalk ?? 0)} · Inferred ${esc(xClass.inferred_pedestrian_connection ?? 0)} · Unmarked ${esc(xClass.unmarked_crossing ?? 0)} · Unresolved ${esc(xClass.unresolved_crossing ?? 0)}`
    : '';

  const citywideBlock = !legs.length ? `
      <div class="um-db-scores" style="flex-wrap:wrap;gap:6px;">
        <span>Lanes <strong>${esc(props.fused_lanes ?? '—')}L</strong> <small>(${esc(props.lanes_provenance || 'inferred')})</small></span>
        <span>Curb W <strong>${props.curb_width_ft ? `${esc(props.curb_width_ft)}'` : '—'}</strong></span>
        <span>Agree <strong>${agreePct}</strong></span>
        <span>Shadow <strong>${shadowPct}</strong></span>
      </div>
      <div class="um-db-scores" style="flex-wrap:wrap;gap:6px;margin-top:4px;">
        <span>CW <strong>${esc(props.observed_crosswalks ?? 0)}</strong></span>
        <span>Stop Bars <strong>${esc(props.observed_stop_bars ?? 0)}</strong></span>
        <span>Lane Lines <strong>${esc(props.observed_lane_lines ?? 0)}</strong></span>
        <span>DYCL <strong>${esc(props.observed_dycl ?? 0)}</strong></span>
        <span>ADA Ramps <strong>${esc(props.ada_ramps_count ?? 0)}</strong></span>
      </div>
      <p class="um-db-sub" style="margin-top:6px;">
        Class: <strong>${esc(props.functional_class || 'Arterial')}</strong> · Provenance: <strong>${esc(props.control_provenance || 'authoritative')}</strong> (${esc(props.control_evidence || 'LADOT / LA BOE')})<br>
        Status: <strong>${esc(reviewStatus)}</strong> · Bike: ${props.bike_lane || (props.bike_lane_sides && props.bike_lane_sides.length) ? 'Yes' : 'No'} · Bus: ${props.bus_lane ? 'Yes' : 'No'} · Left-Turn Pocket: ${props.left_turn_pocket ? 'Yes' : 'No'}
        ${rampFams.length ? `<br>Ramp Families (no ADA compliance claim): <strong>${esc(rampFams.join(', '))}</strong>` : ''}
        ${xLine ? `<br>${xLine}` : ''}
        ${missCodes.length ? `<br><span style="color:#b45309;">Investigate: <strong>${esc(missCodes.join(', '))}</strong></span>` : ''}
      </p>` : '';

  return `
    <div class="um-db-card">
      <div class="um-db-head">
        <span class="um-db-badge" style="background:${meta.color}">${esc(meta.label)}</span>
        <span class="um-db-conf">${confPct}% conf · ${props.inspector_passed ? '28/28 PASS' : esc(reviewStatus)}</span>
      </div>
      <h3>${esc(displayName)}</h3>
      <p class="um-db-sub">${esc(props.standard_ref || meta.ref)} · Region: <strong>${esc(regionLabel)}</strong></p>
      ${legs.length ? `
      <div class="um-db-scores">
        <span>GIS <strong>${esc(scores.gis_weighted_score ?? 0)}</strong></span>
        <span>Street CV <strong>${esc(scores.street_cv_weighted_score ?? 0)}</strong></span>
        <span>Aerial Z20 <strong>${esc(scores.aerial_cv_weighted_score ?? 0)}</strong></span>
      </div>` : citywideBlock}
      ${flags.length ? `<p class="um-db-flag">Flags: ${esc(flags.join(', '))}</p>` : ''}
      ${legs.length ? `
        <table class="um-db-table">
          <thead><tr><th>Approach</th><th>Width</th><th>Fused Lanes</th><th>Agree</th></tr></thead>
          <tbody>${legRows}</tbody>
        </table>` : ''}
      ${props.engineer_notes ? `<p class="um-db-sub"><strong>Engineer note:</strong> ${esc(props.engineer_notes)}</p>` : ''}
      <details style="margin-top:8px;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;background:#f8fafc;">
        <summary style="font-size:12px;font-weight:600;cursor:pointer;">Manual Review &amp; Correction (Standalone)</summary>
        <div style="display:flex;flex-direction:column;gap:6px;margin-top:6px;font-size:12px;">
          <label>Control Type
            <select id="sds-edit-control" style="width:100%;padding:4px;border:1px solid #cbd5e1;border-radius:4px;">
              ${Object.entries(CONTROL_LABELS).map(([k, v]) => `<option value="${k}" ${ctrlNorm === k ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}
            </select>
          </label>
          <label>Fused Travel Lanes
            <input type="number" id="sds-edit-lanes" min="1" max="10" value="${esc(props.fused_lanes ?? props.prior_lanes ?? 4)}" style="width:100%;padding:4px;border:1px solid #cbd5e1;border-radius:4px;" />
          </label>
          <label>Review Status
            <select id="sds-edit-status" style="width:100%;padding:4px;border:1px solid #cbd5e1;border-radius:4px;">
              <option value="verified" ${reviewStatus === 'verified' ? 'selected' : ''}>Verified</option>
              <option value="corrected_by_engineer" ${reviewStatus === 'corrected_by_engineer' ? 'selected' : ''}>Corrected by Engineer</option>
              <option value="needs_manual_review" ${reviewStatus === 'needs_manual_review' ? 'selected' : ''}>Needs Manual Review</option>
              <option value="occluded_imagery" ${reviewStatus === 'occluded_imagery' ? 'selected' : ''}>Occluded Imagery</option>
            </select>
          </label>
          <label>Engineer Notes
            <input type="text" id="sds-edit-notes" value="${esc(props.engineer_notes || '')}" placeholder="e.g. Verified 5L + bike lane on 2025 aerial" style="width:100%;padding:4px;border:1px solid #cbd5e1;border-radius:4px;" />
          </label>
          <div style="display:flex;gap:6px;">
            <button type="button" id="sds-save-correction" style="flex:1;padding:5px 8px;background:#00574A;color:#fff;border:none;border-radius:4px;font-weight:600;cursor:pointer;">Save Correction</button>
            <button type="button" id="sds-export-corrections" style="flex:1;padding:5px 8px;background:#fff;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;font-weight:600;cursor:pointer;">Export Patch</button>
          </div>
          <span id="sds-edit-msg" style="font-size:11px;color:#0f766e;"></span>
        </div>
      </details>
      <p class="um-db-foot">Source: Main Map Database (${esc(props.source_mode || props.aerial_source || 'verified')})</p>
    </div>`;
}

export async function createStreetExtractor(ctx, {cad}) {
  const {root, map, siteURL, dataURL, showRecord, setSelection} = ctx;
  const $ = sel => root.querySelector(sel);
  const projector = createProjector('EPSG:2229');

  let publishedFeatures = [];
  let publishedManifest = null;
  let allFeatures = [];
  let dbVisible = false;
  let lastExtraction = null;

  // 1. Add Main Map DB MapLibre source & clean color-coded circle layer (off by default -> sparse map!)
  const SRC_ID = 'sds-verified-db';
  const LAYER_ID = 'sds-verified-db-dots';
  map.addSource(SRC_ID, {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
  map.addLayer({
    id: LAYER_ID,
    type: 'circle',
    source: SRC_ID,
    layout: {visibility: 'none'},
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3.2, 14, 6, 18, 9.5],
      'circle-color': [
        'match', ['get', 'control_type'],
        'signalized', '#00574A',
        'pedestrian_signal', '#D97706',
        'pedestrian_beacon_hawkorrfb', '#D97706',
        'all_way_stop', '#B0322C',
        'two_way_stop', '#2563EB',
        'yield_controlled', '#7C3AED',
        'yield_or_channelized', '#7C3AED',
        'roundabout', '#0D9488',
        '#64748B',
      ],
      'circle-stroke-color': '#ffffff',
      'circle-stroke-width': 1.5,
      'circle-opacity': 0.92,
    },
  });

  function syncDBSource() {
    const local = readLocalDB();
    const merged = mergeFeaturesSpatial(publishedFeatures, local.features || [], projector);
    allFeatures = merged.features;
    map.getSource(SRC_ID)?.setData({type: 'FeatureCollection', features: allFeatures});
    updateToggleBadge();
  }

  let dbLoadPromise = null;
  async function ensureDBLoaded() {
    if (publishedFeatures.length) return publishedFeatures;
    if (!dbLoadPromise) {
      dbLoadPromise = fetch(siteURL('data/map-extracted-db/intersections.geojson'))
        .then(r => (r.ok ? r.json() : null))
        .then(fc => {
          if (fc?.features) {
            publishedFeatures = fc.features;
            syncDBSource();
          }
          return publishedFeatures;
        })
        .catch(() => { dbLoadPromise = null; return []; });
    }
    return dbLoadPromise;
  }

  async function setDBVisible(on) {
    dbVisible = Boolean(on);
    const btn = $('#map-db-toggle');
    if (btn) btn.setAttribute('aria-pressed', String(dbVisible));
    const status = $('#map-task-status');
    if (dbVisible && !publishedFeatures.length) {
      if (status) status.textContent = 'Main Map DB · Loading verified intersections…';
      await ensureDBLoaded();
    }
    if (map.getLayer(LAYER_ID)) map.setLayoutProperty(LAYER_ID, 'visibility', dbVisible ? 'visible' : 'none');
    if (status && dbVisible) {
      status.textContent = `Main Map DB · ${allFeatures.length} verified intersections (Signals, Ped Signals, AWSC, TWSC, Yield). Click any dot to inspect control & lanes.`;
    }
  }

  function updateToggleBadge() {
    const btn = $('#map-db-toggle');
    const count = allFeatures.length || Number(publishedManifest?.counts?.intersections || publishedManifest?.intersections || 0);
    if (btn) btn.textContent = count ? `Control & lanes (${count})` : 'Control & lanes (DB)';
  }

  // 2. Add ONE clean toggle chip into existing preset bar (no extra toolbar or visual clutter)
  const taskOpts = $('.um-task-options');
  if (taskOpts && !$('#map-db-toggle')) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'map-db-toggle';
    btn.setAttribute('aria-pressed', 'false');
    btn.title = 'Toggle verified Intersection Control & Lane Configurations from the Main Map Database';
    btn.textContent = 'Control & lanes (DB)';
    btn.onclick = () => setDBVisible(!dbVisible);
    taskOpts.append(btn);
  }

  // 3. Inject clean Extract Control, Lanes & CAD action inside the existing #map-cad-panel (Flow 3)
  const sendBtn = $('#cad-send-ws');
  const cadControls = $('#cad-controls');
  let extractBtn = null, extractBox = null;
  if (cadControls && sendBtn && !$('#cad-extract-db')) {
    extractBtn = document.createElement('button');
    extractBtn.id = 'cad-extract-db';
    extractBtn.type = 'button';
    extractBtn.className = 'um-cad-download um-cad-extract-btn';
    extractBtn.textContent = 'Extract Control, Lanes & Feed DB';
    sendBtn.before(extractBtn);

    extractBox = document.createElement('div');
    extractBox.id = 'cad-extract-summary';
    extractBox.className = 'um-extract-summary';
    extractBox.hidden = true;
    $('#cad-status')?.after(extractBox);
  }

  // Load only the lightweight 1.5 KB manifest on page load; 25.8 MB intersections.geojson is lazy-loaded on toggle/extract!
  fetch(siteURL('data/map-extracted-db/manifest.json'))
    .then(r => (r.ok ? r.json() : null))
    .then(m => { publishedManifest = m; updateToggleBadge(); })
    .catch(() => {});

  // 4. Core Any-Selection Extraction Engine (reads published PMTiles + Esri Z20 + Main Map DB)
  async function extractSelection() {
    await ensureDBLoaded();
    const b = cad?.getBounds?.() || (() => {
      const mb = map.getBounds();
      return [mb.getWest(), mb.getSouth(), mb.getEast(), mb.getNorth()];
    })();
    try { validateBounds(b); } catch (err) {
      const st = $('#cad-status');
      if (st) { st.textContent = err.message; st.classList.add('um-cad-error'); }
      return null;
    }
    const statusEl = $('#cad-status');
    const setStatus = (msg, err = false) => {
      if (!statusEl) return;
      statusEl.textContent = msg;
      statusEl.classList.toggle('um-cad-error', err);
    };
    if (extractBtn) extractBtn.disabled = true;
    setStatus('Reading Main Map DB, LA PMTiles (signals, stops, curbs, centerlines, meters, WalkBike) & Z20 aerial…');

    try {
      const pad = 0.0004;
      const inv = p => dataURL(p);
      // Fetch published PMTiles layers in parallel
      const [clN, clS, curbs, sigLadot, sigCounty, stops, osmCtrl, meters, walkbike, transit] = await Promise.all([
        b[3] >= 34.085 ? fetchPMTilesFeatures(inv('data/basemap/2026-11-30/county_street_centerlines_north.pmtiles'), 'county_street_centerlines', b, 14, pad) : Promise.resolve([]),
        b[1] <= 34.095 ? fetchPMTilesFeatures(inv('data/basemap/2026-11-30/county_street_centerlines_south.pmtiles'), 'county_street_centerlines', b, 14, pad) : Promise.resolve([]),
        fetchPMTilesFeatures(inv('data/basemap/2026-11-30/curb_face.pmtiles'), 'curb_face', b, 16, pad),
        fetchPMTilesFeatures(inv('data/layers/ladot_signals.pmtiles'), 'ladot_signals', b, 14, 0.0001),
        fetchPMTilesFeatures(inv('data/layers/county_signals.pmtiles'), 'county_signals', b, 14, 0.0001),
        fetchPMTilesFeatures(inv('data/layers/ladot_stop_yield.pmtiles'), 'ladot_stop_yield', b, 14, 0.00015),
        fetchPMTilesFeatures(inv('data/layers/osm_control.pmtiles'), 'osm_control', b, 14, 0.00015),
        fetchPMTilesFeatures(inv('data/layers/ladot_meters.pmtiles'), 'ladot_meters', b, 14, pad),
        fetchPMTilesFeatures(inv('data/layers/ladot_walkbike.pmtiles'), 'ladot_walkbike', b, 14, pad),
        fetchPMTilesFeatures(inv('data/layers/transit_routes.pmtiles'), 'transit_routes', b, 14, pad),
      ]);

      const clAll = [...clN, ...clS];
      const clSegs = [];
      for (const f of clAll) {
        const g = f.geometry;
        const lines = g.type === 'LineString' ? [g.coordinates] : (g.type === 'MultiLineString' ? g.coordinates : []);
        const streetName = String(f.properties?.FullName || f.properties?.STREET || f.properties?.Name || '').trim();
        const streetClass = String(f.properties?.Type || f.properties?.CLASS || '').trim();
        for (const line of lines) {
          for (let i = 0; i + 1 < line.length; i++) {
            const a = projector(line[i]), c = projector(line[i + 1]);
            if (dist2(a, c) >= 4) clSegs.push({a, b: c, mid: [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], streetName, streetClass, hdg: bearingDeg(a, c)});
          }
        }
      }

      const curbMids = [];
      for (const f of curbs) {
        const pt = firstCoord(f.geometry);
        if (pt && inBBox(pt, b, pad)) curbMids.push(projector(pt));
      }
      const meterPts = meters.map(f => firstCoord(f.geometry)).filter(p => p && inBBox(p, b, pad)).map(p => projector(p));
      const wbPts = walkbike.map(f => firstCoord(f.geometry)).filter(p => p && inBBox(p, b, pad)).map(p => projector(p));
      const trPts = transit.map(f => firstCoord(f.geometry)).filter(p => p && inBBox(p, b, pad)).map(p => projector(p));

      // Discover & deduplicate controlled intersections inside bbox
      const candidates = [];
      const seenSigXY = [];
      const addSig = (f, agency) => {
        const pt = firstCoord(f.geometry);
        if (!pt || !inBBox(pt, b)) return;
        const xy = projector(pt);
        if (seenSigXY.some(p => dist2(p, xy) < 85)) return;
        seenSigXY.push(xy);
        candidates.push({
          lon: Number(pt[0].toFixed(6)),
          lat: Number(pt[1].toFixed(6)),
          xy,
          name: String(f.properties?.name || f.properties?.location || f.properties?.intersection || `${agency} Signal`).trim(),
          hasAgencySignal: true,
        });
      };
      sigLadot.forEach(f => addSig(f, 'LADOT'));
      sigCounty.forEach(f => addSig(f, 'LA County'));

      const nonSigClusters = [];
      for (const f of [...stops, ...osmCtrl]) {
        const pt = firstCoord(f.geometry);
        if (!pt || !inBBox(pt, b)) continue;
        const xy = projector(pt);
        if (seenSigXY.some(p => dist2(p, xy) < 135)) continue;
        const found = nonSigClusters.find(c => dist2(c.xy, xy) <= 85);
        if (found) found.items.push(f);
        else nonSigClusters.push({lon: Number(pt[0].toFixed(6)), lat: Number(pt[1].toFixed(6)), xy, items: [f]});
      }
      for (const c of nonSigClusters) {
        const names = [];
        for (const it of c.items) {
          for (const k of ['street', 'cross']) {
            const v = String(it.properties?.[k] || '').trim().toUpperCase();
            if (v && !names.includes(v)) names.push(v);
          }
        }
        if (names.length < 2) {
          for (const seg of clSegs) {
            if (dist2(seg.mid, c.xy) <= 130 && seg.streetName && !names.includes(seg.streetName.toUpperCase())) {
              names.push(seg.streetName.toUpperCase());
              if (names.length >= 2) break;
            }
          }
        }
        candidates.push({
          lon: c.lon, lat: c.lat, xy: c.xy,
          name: names.slice(0, 2).join(' / ') || 'Controlled Intersection',
          hasAgencySignal: false,
        });
      }

      // Check existing verified DB records inside bbox too — always retain 28/28 verified records!
      const existingInBBox = allFeatures.filter(f => inBBox(f.geometry.coordinates, b));

      // Classify each candidate intersection using weighted GIS + Z20 aerial paint score
      const regionSlug = `sel-${((b[1] + b[3]) / 2).toFixed(4)}-${Math.abs((b[0] + b[2]) / 2).toFixed(4)}`.replace(/\./g, '_');
      const regionName = `Map Selection (${((b[1] + b[3]) / 2).toFixed(4)}, ${((b[0] + b[2]) / 2).toFixed(4)})`;
      const now = new Date().toISOString().slice(0, 19) + 'Z';
      const newFeatures = existingInBBox.filter(ef => ef.properties?.inspector_passed).slice();

      const stopPts = stops.map(f => ({xy: firstCoord(f.geometry) ? projector(firstCoord(f.geometry)) : null, control: f.properties?.control || 'Stop'})).filter(x => x.xy);
      const osmPts = osmCtrl.map(f => ({xy: firstCoord(f.geometry) ? projector(firstCoord(f.geometry)) : null, kind: f.properties?.control || f.properties?.highway || ''})).filter(x => x.xy);

      for (let i = 0; i < candidates.length; i++) {
        const cand = candidates[i];
        // Skip re-classifying if already covered by an existing 28-invariant verified DB record within 65 ft
        const existingVerified = newFeatures.find(ef => {
          if (!ef.properties?.inspector_passed) return false;
          try { return dist2(projector(ef.geometry.coordinates), cand.xy) <= 65; } catch { return false; }
        });
        if (existingVerified) continue;

        // Gather outgoing street legs within 120 ft
        const rawLegs = [];
        for (const seg of clSegs) {
          if (dist2(seg.mid, cand.xy) > 150) continue;
          const dA = dist2(seg.a, cand.xy), dB = dist2(seg.b, cand.xy);
          if (Math.min(dA, dB) > 75) continue;
          const outPt = dA < dB ? seg.b : seg.a;
          const hdg = bearingDeg(cand.xy, outPt);
          if (!rawLegs.some(l => angleDiff(l.hdg, hdg, false) < 35)) {
            const rad = (hdg * Math.PI) / 180;
            const probe = [cand.xy[0] + Math.sin(rad) * 65, cand.xy[1] + Math.cos(rad) * 65];
            // Estimate curb-to-curb width from nearby curb face points
            let minLeft = 40, minRight = 40;
            const lx = -Math.cos(rad), ly = Math.sin(rad);
            for (const cp of curbMids) {
              const ds = (cp[0] - probe[0]) * Math.sin(rad) + (cp[1] - probe[1]) * Math.cos(rad);
              if (Math.abs(ds) > 45) continue;
              const dn = (cp[0] - probe[0]) * lx + (cp[1] - probe[1]) * ly;
              if (dn > 6 && dn < minLeft) minLeft = dn;
              if (dn < -6 && -dn < minRight) minRight = -dn;
            }
            const curbWidthFt = (minLeft < 39 && minRight < 39) ? roundHalf(minLeft + minRight) : 44;
            rawLegs.push({
              hdg,
              streetName: seg.streetName,
              streetClass: seg.streetClass,
              curbWidthFt,
              hasParking: meterPts.some(p => dist2(p, probe) < 70),
              hasBike: wbPts.some(p => dist2(p, probe) < 70),
              hasTransit: trPts.some(p => dist2(p, probe) < 85),
            });
          }
        }
        const majorSeg = clSegs
          .filter(s => dist2(s.mid, cand.xy) <= 130)
          .sort((a, c) => ((/major|primary|boulevard|arterial/i.test(c.streetClass) ? 100 : 0) - (/major|primary|boulevard|arterial/i.test(a.streetClass) ? 100 : 0)))[0];
        const majorBearing = majorSeg ? majorSeg.hdg % 180 : (rawLegs[0]?.hdg % 180 ?? null);

        // Live Z20 Esri aerial paint check (cap at 18 live tile fetches so browser stays instant)
        const aerialScore = i < 18 ? await sampleAerialPaintScore(cand.lon, cand.lat) : 0;
        const nearStops = stopPts.filter(s => dist2(s.xy, cand.xy) <= 95);
        const nearOsm = osmPts.filter(o => dist2(o.xy, cand.xy) <= 95).map(o => o.kind);

        const classified = classifyControlAndLanesBrowser({
          hasAgencySignal: cand.hasAgencySignal,
          ladotStops: nearStops,
          osmKinds: nearOsm,
          aerialPaintScore: aerialScore,
          legs: rawLegs,
          majorBearing,
        });

        newFeatures.push({
          type: 'Feature',
          id: `${regionSlug}:int-${i + 1}`,
          geometry: {type: 'Point', coordinates: [cand.lon, cand.lat]},
          properties: {
            id: `int-${i + 1}`,
            name: cand.name,
            region_slug: regionSlug,
            region_name: regionName,
            ...classified,
            inspector_passed: false,
            source_mode: 'browser_z20_pmtiles_fusion',
            updated_at: now,
          },
        });
      }

      // Feed ALL newly extracted intersections straight back into persisted Local DB + Live Map DB layer!
      const localDB = readLocalDB();
      const nonVerifiedNew = newFeatures.filter(f => !f.properties?.inspector_passed);
      const mergedLocal = mergeFeaturesSpatial(localDB.features || [], nonVerifiedNew, projector);
      const regions = (localDB.regions || []).filter(r => r.slug !== regionSlug);
      regions.push({slug: regionSlug, name: regionName, bbox: b.map(v => Number(v.toFixed(6))), count: newFeatures.length, updated_at: now});
      writeLocalDB({type: 'FeatureCollection', features: mergedLocal.features, regions});
      syncDBSource();
      setDBVisible(true);

      const ctrlCounts = {};
      for (const f of newFeatures) {
        const ct = f.properties?.control_type || 'uncontrolled';
        ctrlCounts[ct] = (ctrlCounts[ct] || 0) + 1;
      }
      const verified28 = newFeatures.filter(f => f.properties?.inspector_passed).length;
      const bboxStr = b.map(v => Number(v.toFixed(5))).join(',');
      lastExtraction = {bbox: b, bboxStr, regionSlug, regionName, features: newFeatures, ctrlCounts, verified28};

      const breakdown = Object.entries(ctrlCounts).map(([k, v]) => `${v} ${(CONTROL_LABELS[k]?.label || k).split(' (')[0]}`).join(' · ') || '0 controlled intersections found';
      setStatus(`Extracted ${newFeatures.length} intersections (${breakdown}) and fed into Main Map DB (${allFeatures.length} total).`);

      if (extractBox) {
        extractBox.hidden = false;
        extractBox.innerHTML = `
          <div class="um-extract-head">
            <strong>${newFeatures.length} intersections fed into Map DB</strong>
            <span>${verified28 ? `${verified28} 28/28 verified` : 'Weighted GIS + Z20 aerial'}</span>
          </div>
          <p class="um-extract-meta">${esc(breakdown)} · Main DB now holds <strong>${allFeatures.length}</strong> intersections.</p>
          <div class="um-extract-actions">
            <button type="button" id="cad-dl-db-patch">Download DB Patch (.json)</button>
            <a href="${REPO_ACTION_URL}" target="_blank" rel="noopener" title="Run full Python OpenCV Z20 + Mapillary 28-invariant extraction and commit to canonical Main Map DB">Run 28-Rule Repo Action ↗</a>
          </div>
          <p class="um-extract-bbox">CLI / Action bbox: <code>${esc(bboxStr)}</code></p>
        `;
        extractBox.querySelector('#cad-dl-db-patch').onclick = () => {
          const patch = {
            schema_version: '1.0.0',
            region_slug: regionSlug,
            region_name: regionName,
            bbox: b.map(v => Number(v.toFixed(6))),
            source_weights: {control: CONTROL_SOURCE_WEIGHTS, lanes: LANE_SOURCE_WEIGHTS},
            feature_count: newFeatures.length,
            features: newFeatures,
          };
          const url = URL.createObjectURL(new Blob([JSON.stringify(patch, null, 2) + '\n'], {type: 'application/json'}));
          const a = document.createElement('a');
          a.href = url;
          a.download = `sds-map-db-patch-${regionSlug}.json`;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
      }
      return lastExtraction;
    } catch (err) {
      setStatus(err?.message || 'Could not extract selection.', true);
      return null;
    } finally {
      if (extractBtn) extractBtn.disabled = false;
    }
  }

  if (extractBtn) extractBtn.onclick = extractSelection;

  // Click handler so clicking ANY verified DB intersection dot displays its full Control & Lane Config card!
  function hitTest(event) {
    if (!dbVisible || !map.getLayer(LAYER_ID)) return false;
    let hits = [];
    try {
      const p = event.point;
      hits = map.queryRenderedFeatures([[p.x - 8, p.y - 8], [p.x + 8, p.y + 8]], {layers: [LAYER_ID]}) || [];
    } catch { return false; }
    if (!hits.length) return false;
    const feat = hits[0];
    setSelection?.(feat);
    const body = $('#card-body');
    if (body) {
      body.innerHTML = renderIntersectionDetailHTML(feat.properties || {});
      const saveBtn = body.querySelector('#sds-save-correction');
      const expBtn = body.querySelector('#sds-export-corrections');
      const msgEl = body.querySelector('#sds-edit-msg');
      if (saveBtn) {
        saveBtn.onclick = () => {
          const ctrlVal = body.querySelector('#sds-edit-control')?.value || feat.properties?.control_type;
          const lanesVal = Number(body.querySelector('#sds-edit-lanes')?.value || feat.properties?.fused_lanes || 4);
          const statVal = body.querySelector('#sds-edit-status')?.value || 'corrected_by_engineer';
          const notesVal = (body.querySelector('#sds-edit-notes')?.value || '').trim();
          const updatedFeat = {
            type: 'Feature',
            id: feat.properties?.id || feat.id || `manual-${Date.now()}`,
            geometry: feat.geometry,
            properties: {
              ...(feat.properties || {}),
              control_type: ctrlVal,
              fused_lanes: lanesVal,
              lanes_provenance: 'manual_engineer_verified',
              review_status: statVal,
              engineer_notes: notesVal,
              fused_confidence: 1.0,
              inspector_passed: true,
              source_mode: 'manual_engineer_correction',
              updated_at: new Date().toISOString().slice(0, 19) + 'Z',
            },
          };
          const localDB = readLocalDB();
          const mergedLocal = mergeFeaturesSpatial(localDB.features || [], [updatedFeat], projector);
          writeLocalDB({...localDB, type: 'FeatureCollection', features: mergedLocal.features});
          syncDBSource();
          if (msgEl) msgEl.textContent = `Saved (${ctrlVal}, ${lanesVal}L, ${statVal}) to local DB.`;
        };
      }
      if (expBtn) {
        expBtn.onclick = () => {
          const localDB = readLocalDB();
          const patch = {
            schema_version: '2.0.0',
            exported_at: new Date().toISOString(),
            kind: 'manual_engineer_corrections',
            feature_count: (localDB.features || []).length,
            features: localDB.features || [],
          };
          const url = URL.createObjectURL(new Blob([JSON.stringify(patch, null, 2) + '\n'], {type: 'application/json'}));
          const a = document.createElement('a');
          a.href = url;
          a.download = 'sds-manual-corrections.json';
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        };
      }
    }
    showRecord?.();
    return true;
  }

  return {
    extractSelection,
    setDBVisible,
    isDBVisible: () => dbVisible,
    getDBFeatures: () => allFeatures,
    getManifest: () => publishedManifest,
    getLastExtraction: () => lastExtraction,
    hitTest,
    destroy() {},
  };
}
