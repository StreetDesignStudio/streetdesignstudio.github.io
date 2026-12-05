/* Real Survey & Traffic Signal CAD Block Icons for MapLibre (SDS 16-asset symbol badges). */
export const CAD_SYMBOL_CATALOG = [
  { key: 'cad-ped-sig',  svg: 'block-previews/signals/cad/SG-PED-HEAD-DYN.svg',        accent: '#7C3AED', match: /ped.?sig|push.?button|pedestrian/i },
  { key: 'cad-mast-arm', svg: 'block-previews/signals/cad/CT-ES1B-E-STANDARD-WITH-SIGNAL-MAST-ARM.svg', accent: '#B45309', match: /mast.?arm/i },
  { key: 'cad-signal',   svg: 'block-previews/signals/cad/SV-TRAFFIC-SIGNAL-BASE.svg', accent: '#00574A', match: /signal|intersec|controller|its/i },
  { key: 'cad-cabinet',  svg: 'block-previews/signals/cad/CT-ES1B-NCNTRLCAB.svg',      accent: '#C2410C', match: /cabinet|meter|box/i },
  { key: 'cad-light',    svg: 'block-previews/signals/cad/SV-STREET-LIGHT-DYN.svg',    accent: '#D97706', match: /light|lamp|lumin/i },
  { key: 'cad-hydrant',  svg: 'block-previews/signals/cad/SV-FIRE-HYDRANT-DYN.svg',    accent: '#DC2626', match: /hydrant|fire/i },
  { key: 'cad-storm',    svg: 'block-previews/signals/cad/SV-MANHOLE-STORM-DRAIN.svg', accent: '#0284C7', match: /storm|catch|drain|inlet/i },
  { key: 'cad-sewer',    svg: 'block-previews/signals/cad/SV-MANHOLE-SEWER.svg',       accent: '#7C3AED', match: /sewer|sanitary/i },
  { key: 'cad-water',    svg: 'block-previews/signals/cad/SV-MANHOLE-WATER.svg',       accent: '#2563EB', match: /water|valve/i },
  { key: 'cad-signpost', svg: 'block-previews/signals/cad/SN-SIGN-POST-DYN.svg',       accent: '#0F766E', match: /signpost|sign.?post/i },
  { key: 'cad-pole',     svg: 'block-previews/signals/cad/SV-UTILITY-POLE-DYN.svg',    accent: '#475569', match: /pole|power|electric|util/i },
  { key: 'cad-sign',     svg: 'block-previews/signals/cad/SV-SIGN-DYN.svg',            accent: '#00574A', match: /sign|speed|limit|count|tmc|adt|volume/i },
  { key: 'cad-tree',     svg: 'block-previews/signals/cad/SV-TREE-DYN.svg',            accent: '#15803D', match: /tree|canopy|park/i },
  { key: 'cad-manhole',  svg: 'block-previews/signals/cad/SV-MANHOLE-DYN.svg',         accent: '#334155', match: /manhole|ramp|curb|ada|transit|stop/i },
];

export function matchCadSymbol(spec, group) {
  const hay = `${spec?.id || ''} ${spec?.title || ''} ${spec?.name || ''} ${spec?.group || ''} ${group?.id || ''} ${group?.title || ''}`;
  for (const entry of CAD_SYMBOL_CATALOG) {
    if (entry.match.test(hay)) return entry;
  }
  return null;
}

function rasterizeCadBadge(svgUrl, accent) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const S = 52;
      const cv = document.createElement('canvas');
      cv.width = S; cv.height = S;
      const ctx = cv.getContext('2d');
      // Crisp SDS survey symbol badge
      ctx.save();
      ctx.beginPath();
      ctx.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = accent || '#00574A';
      ctx.stroke();
      ctx.restore();
      const pad = 10, box = S - pad * 2;
      const ar = (img.naturalWidth || 1) / Math.max(1, img.naturalHeight || 1);
      const dw = ar >= 1 ? box : box * ar;
      const dh = ar >= 1 ? box / ar : box;
      ctx.drawImage(img, (S - dw) / 2, (S - dh) / 2, dw, dh);
      resolve(ctx.getImageData(0, 0, S, S));
    };
    img.onerror = () => reject(new Error(`Failed to load ${svgUrl}`));
    img.src = svgUrl;
  });
}

export async function preloadCadSymbols(map, siteURL) {
  if (!map || typeof map.addImage !== 'function') return new Set();
  const loaded = new Set();
  await Promise.allSettled(CAD_SYMBOL_CATALOG.map(async entry => {
    if (map.hasImage(entry.key)) { loaded.add(entry.key); return; }
    try {
      const data = await rasterizeCadBadge(siteURL(entry.svg), entry.accent);
      if (!map.hasImage(entry.key)) map.addImage(entry.key, data, { pixelRatio: 2 });
      loaded.add(entry.key);
    } catch { /* fallback circle still renders cleanly */ }
  }));
  return loaded;
}
