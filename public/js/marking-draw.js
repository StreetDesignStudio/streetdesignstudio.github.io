// Evaluated BlockLab geometry is in feet, Y up. Keep widths and hatch origins
// in those coordinates so adjoining panels share one pattern at any zoom.
const radians = degrees => degrees * Math.PI / 180;
const ringsOf = e => e.rings?.length ? e.rings : [e.boundary, ...(e.holes || [])];
function extent(items) {
  let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
  for (const e of items) {
    const pts = e.type === 'HATCH' ? ringsOf(e).flat()
      : e.center ? [e.center] : e.points || [e.start, e.end];
    const pad = (e.radius || 0) + (e.width || 0) / 2;
    for (const [x,y] of pts) {
      left = Math.min(left, x-pad); right = Math.max(right, x+pad);
      bottom = Math.min(bottom, y-pad); top = Math.max(top, y+pad);
    }
  }
  return { x: (left+right)/2, y: (bottom+top)/2, w: right-left, h: top-bottom };
}

function trace(ctx, points, closed) {
  ctx.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) ctx.lineTo(...points[i]);
  if (closed) ctx.closePath();
}

// Native DWG pattern definitions, with the hatch angle relative to each pattern.
// Clip in model coordinates before rotating into the individual pattern axes.
function hatch(ctx, e, pixel) {
  const name = e.pattern || 'SOLID';
  if (name === 'NONE') return;
  const rings = ringsOf(e);
  for (const ring of rings) trace(ctx, ring, true);
  if (name === 'SOLID') { ctx.fill('evenodd'); return; }
  ctx.clip('evenodd');
  const scale = e.scale || 1, rotation = e.angle ?? 0;
  function stripes(degrees, pitch, offset = 0) {
    const angle = radians(rotation + degrees);
    const c = Math.cos(angle), s = Math.sin(angle);
    let left = Infinity, right = -Infinity, bottom = Infinity, top = -Infinity;
    for (const ring of rings) for (const [x,y] of ring) {
      const u = x*c + y*s, v = y*c - x*s;
      left = Math.min(left, u); right = Math.max(right, u);
      bottom = Math.min(bottom, v); top = Math.max(top, v);
    }
    const step = pitch*scale;
    ctx.save(); ctx.rotate(angle); ctx.beginPath();
    ctx.lineWidth = Math.min(pixel, step/2);
    const first = Math.ceil((bottom - offset*scale)/step);
    const last = Math.floor((top - offset*scale)/step);
    for (let j = first; j <= last; j++) {
      const y = j*step + offset*scale;
      ctx.moveTo(left,y); ctx.lineTo(right,y);
    }
    ctx.stroke(); ctx.restore();
  }
  if (name === 'DOTS') {
    // A two-row tile avoids a loop per dot on long crossings at small scales.
    const step = scale/16;
    const tile = document.createElement('canvas');
    tile.width = 16; tile.height = 32;
    const ink = tile.getContext('2d');
    ink.fillStyle = ctx.fillStyle;
    const radius = Math.min(4, 14*pixel/step);
    for (const [x,y] of [[0,0],[16,0],[8,16],[0,32],[16,32]]) {
      ink.beginPath(); ink.arc(x,y,radius,0,Math.PI*2); ink.fill();
    }
    const pattern = ctx.createPattern(tile, 'repeat');
    pattern.setTransform(new DOMMatrix().rotate(rotation).scale(step/16));
    ctx.fillStyle = pattern;
    ctx.fill('evenodd');
  } else if (name === 'ANSI32') {
    stripes(45,3/8); stripes(45,3/8,-1/8);
  } else if (name === 'ANSI37') {
    stripes(45,1/8); stripes(135,1/8);
  } else {
    stripes(name === 'LINE' ? 0 : 45,1/8);
  }
}

export function drawMarking(canvas, items) {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  canvas.width = Math.round(w*dpr); canvas.height = Math.round(h*dpr);
  if (!items.length) return;
  const ctx = canvas.getContext('2d');
  const b = extent(items);
  const fit = .86 * Math.min(w/Math.max(b.w,1e-6), h/Math.max(b.h,1e-6));
  ctx.scale(dpr,dpr); ctx.translate(w/2,h/2); ctx.scale(fit,-fit); ctx.translate(-b.x,-b.y);
  ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
  for (const e of items) {
    ctx.save(); ctx.beginPath();
    ctx.fillStyle = ctx.strokeStyle = e.hex || '#fff';
    ctx.lineWidth = e.width > 0 ? e.width : 1.2/fit;
    if (e.linetype === 'DASHED') ctx.setLineDash([7/fit,5/fit]);
    switch (e.type) {
      case 'HATCH': hatch(ctx,e,1/fit); break;
      case 'LWPOLYLINE': trace(ctx,e.points,e.closed); ctx.stroke(); break;
      case 'LINE': trace(ctx,[e.start,e.end],false); ctx.stroke(); break;
      case 'CIRCLE': ctx.arc(...e.center,e.radius,0,2*Math.PI); ctx.stroke(); break;
    }
    ctx.restore();
  }
}
