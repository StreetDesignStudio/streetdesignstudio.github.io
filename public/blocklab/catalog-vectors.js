// Local CAD coordinates are in feet, with Y up. Canvas and PDF replay the same
// paths. The caller supplies only the viewport or paper transformation.
const arity = {M: 3, L: 3, C: 7, Z: 1};
const hexColor = /^#[0-9a-f]{6}$/i;

export function validatePaths(paths) {
  if (!Array.isArray(paths) || !paths.length) throw Error('The source drawing has no visible vector geometry.');
  for (const path of paths) {
    if (!path || !['fill','stroke'].includes(path.paint) ||
        !(path.color === null || path.color === 'background' || hexColor.test(path.color)) ||
        !Number.isFinite(path.width ?? 0) || (path.width ?? 0) < 0 ||
        !Number.isFinite(path.weight ?? 0) || (path.weight ?? 0) < 0 ||
        (path.rule != null && !['nonzero','evenodd'].includes(path.rule)) ||
        !Array.isArray(path.commands) || path.commands[0]?.[0] !== 'M') {
      throw Error('Invalid path in the catalog drawing.');
    }
    for (const cmd of path.commands) {
      if (!Array.isArray(cmd) || cmd.length !== arity[cmd[0]] || !cmd.slice(1).every(Number.isFinite)) {
        throw Error('Invalid vector coordinates in the catalog drawing.');
      }
    }
  }
  return paths;
}

function cubicAt(a, b, c, d, t) {
  const u = 1 - t;
  return u*u*u*a + 3*u*u*t*b + 3*u*t*t*c + t*t*t*d;
}

// The extrema of a cubic are its endpoints and the roots of its derivative.
// Using the bounding box of control points would inflate the editor's Zoom Extents.
function cubicExtrema(a, b, c, d) {
  const q = d - 3*c + 3*b - a, r = 2*(a - 2*b + c), s = b - a;
  let roots;
  if (Math.abs(q) < Number.EPSILON * Math.max(1, Math.abs(r), Math.abs(s))) {
    roots = r ? [-s/r] : [];
  } else {
    const discriminant = r*r - 4*q*s;
    if (discriminant < 0) return [];
    const h = Math.sqrt(discriminant);
    roots = [(-r + h)/(2*q), (-r - h)/(2*q)];
  }
  return roots.filter(t => t > 0 && t < 1).map(t => cubicAt(a,b,c,d,t));
}

export function boundsOf(paths) {
  const total = [Infinity, Infinity, -Infinity, -Infinity];
  for (const path of paths) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    let x, y;
    const include = (axis, v) => {
      box[axis] = Math.min(box[axis], v);
      box[axis + 2] = Math.max(box[axis + 2], v);
    };
    for (const cmd of path.commands) {
      if (cmd[0] === 'Z') continue;
      if (cmd[0] === 'C') {
        for (const value of cubicExtrema(x,cmd[1],cmd[3],cmd[5])) include(0,value);
        for (const value of cubicExtrema(y,cmd[2],cmd[4],cmd[6])) include(1,value);
      }
      x = cmd[cmd.length - 2]; y = cmd[cmd.length - 1];
      include(0,x); include(1,y);
    }
    const w = path.paint === 'stroke' ? (path.width || 0)/2 : 0;
    for (let axis = 0; axis < 2; axis++) {
      total[axis] = Math.min(total[axis],box[axis] - w);
      total[axis+2] = Math.max(total[axis+2],box[axis+2] + w);
    }
  }
  return total;
}

function chordDistance(p, a, b) {
  const x = b[0] - a[0], y = b[1] - a[1], square = x*x + y*y;
  const t = square ? Math.max(0, Math.min(1, ((p[0]-a[0])*x + (p[1]-a[1])*y)/square)) : 0;
  return Math.hypot(p[0] - a[0] - t*x, p[1] - a[1] - t*y);
}

const midpoint = (a, b) => [(a[0] + b[0])/2, (a[1] + b[1])/2];

function curveSnapPoints(points, a, b, c, d, tolerance, depth = 0) {
  if (depth >= 12 || Math.max(chordDistance(b,a,d), chordDistance(c,a,d)) <= tolerance) {
    points.push(d);
    return;
  }
  const ab = midpoint(a,b), bc = midpoint(b,c), cd = midpoint(c,d);
  const left = midpoint(ab,bc), right = midpoint(bc,cd), middle = midpoint(left,right);
  curveSnapPoints(points, a, ab, left, middle, tolerance, depth+1);
  curveSnapPoints(points, middle, right, cd, d, tolerance, depth+1);
}

// Picking and snapping use bounded-error samples of the plotted world geometry.
// Canvas and PDF retain the original cubic commands. Native design centers and
// radii are emitted separately by the DWG plotter after evaluating visibility.
export function interactionEntities(paths, bounds, anchors = []) {
  const entities = [];
  const tolerance = Math.max(1e-8, Math.min(0.001, Math.max(bounds[2]-bounds[0], bounds[3]-bounds[1])*1e-4));
  for (const path of paths) {
    const rings = [];
    let current;
    for (const cmd of path.commands) {
      if (cmd[0] === 'M') {
        current = {points:[[cmd[1],cmd[2]]], closed:false};
        rings.push(current);
      } else if (cmd[0] === 'L') {
        current.points.push([cmd[1],cmd[2]]);
      } else if (cmd[0] === 'C') {
        const points = current.points;
        curveSnapPoints(points, points[points.length-1], [cmd[1],cmd[2]], [cmd[3],cmd[4]], [cmd[5],cmd[6]], tolerance);
      } else if (cmd[0] === 'Z') {
        current.closed = true;
        const points = current.points;
        if (points.length > 1 && closeTo(points[0],points[points.length-1])) points.pop();
      }
    }
    const style = {aci:7, hex:path.color && path.color !== 'background' ? path.color : '#FFFFFF'};
    if (path.paint === 'fill') {
      const loops = rings.map(ring => ring.points).filter(p => p.length >= 3);
      if (loops.length) entities.push({...style, type:'HATCH', pattern:'SOLID', boundary:loops[0], holes:loops.slice(1)});
    } else {
      for (const {points,closed} of rings) {
        if (!closed && points.length === 2) entities.push({...style, type:'LINE', start:points[0], end:points[1]});
        else if (points.length > 1) entities.push({...style, type:'LWPOLYLINE', points, closed, width:path.width || 0});
      }
    }
  }
  for (const item of anchors) {
    if (!['CIRCLE','ARC'].includes(item.type) || !Array.isArray(item.center) || item.center.length !== 2 ||
        !item.center.every(Number.isFinite) || !Number.isFinite(item.radius) || item.radius <= 0 ||
        (item.type === 'ARC' && ![item.start_angle,item.end_angle].every(Number.isFinite))) {
      throw Error('Invalid native CAD feature center.');
    }
    entities.push(item);
  }
  if (!entities.length) throw Error('This drawing has no visible native geometry to select.');
  return entities;
}

function ink(path, options) {
  if (path.color === 'background') return options.background || '#ffffff';
  return path.color || options.foreground || '#000000';
}

function pen(path, options) {
  // Polyline geometry widths are model units. Pen weights are plotted in mm;
  // a standard 0.25-mm pen is one display pixel or the supplied paper hairline.
  return path.width || (options.unitsPerPixel || 1) * ((path.weight || 0.25) / 0.25);
}

export function paint(ctx, drawing, options = {}) {
  ctx.save();
  try {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([]);
    for (const path of drawing.paths) {
      ctx.beginPath();
      for (const cmd of path.commands) {
        switch (cmd[0]) {
          case 'M': ctx.moveTo(cmd[1], cmd[2]); break;
          case 'L': ctx.lineTo(cmd[1], cmd[2]); break;
          case 'C': ctx.bezierCurveTo(cmd[1], cmd[2], cmd[3], cmd[4], cmd[5], cmd[6]); break;
          case 'Z': ctx.closePath(); break;
        }
      }
      if (path.paint === 'fill') {
        ctx.fillStyle = ink(path, options);
        ctx.fill(path.rule || 'evenodd');
      } else {
        ctx.strokeStyle = ink(path, options);
        ctx.lineWidth = pen(path, options);
        ctx.stroke();
      }
    }
  } finally {
    ctx.restore();
  }
}

const pdfOperator = {M:'m', L:'l', C:'c', Z:'h'};
// PDF numbers cannot use scientific notation. Keep sub-inch features in small electrical symbols.
const pdfNumber = n => n.toFixed(9).replace(/\.?0+$/, '') || '0';

export function pdf(drawing, options = {}) {
  const out = ['q 1 J 1 j [] 0 d'];
  for (const path of drawing.paths) {
    const hex = ink(path, options);
    if (!hexColor.test(hex)) throw Error('Invalid CAD plot color.');
    const rgb = [1,3,5].map(i => pdfNumber(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');
    const fill = path.paint === 'fill';
    out.push(fill ? rgb + ' rg' : rgb + ' RG ' + pdfNumber(pen(path, options)) + ' w');
    for (const cmd of path.commands) {
      const values = cmd.slice(1).map(pdfNumber);
      values.push(pdfOperator[cmd[0]]);
      out.push(values.join(' '));
    }
    out.push(fill ? (path.rule === 'nonzero' ? 'f' : 'f*') : 'S');
  }
  out.push('Q');
  return out.join('\n');
}

function numeric(value) {
  const n = Number(value);
  if (value == null || value === '' || !Number.isFinite(n)) throw Error('Invalid coordinate in native sign geometry.');
  return n;
}

function tagsByEntity(fragment) {
  const lines = fragment.trimEnd().split(/\r?\n/), records = [];
  if (lines.length % 2) throw Error('Incomplete native sign geometry.');
  let record;
  for (let i = 0; i < lines.length; i += 2) {
    const code = numeric(lines[i]), value = lines[i + 1].trim();
    if (code === 0) {
      record = {type:value, tags:[]};
      records.push(record);
    } else {
      if (!record || !Number.isInteger(code)) throw Error('Invalid native sign DXF record.');
      record.tags.push([code, value]);
    }
  }
  return records;
}

const first = (tags, code) => tags.find(t => t[0] === code)?.[1];
const number = (tags, code, fallback) => numeric(first(tags, code) ?? fallback);
const point = (tags, x) => [number(tags, x), number(tags, x + 10)];
const vertex = (cmd) => cmd.slice(-2);
const closeTo = (p, q) => Math.abs(p[0] - q[0]) < 1e-7 && Math.abs(p[1] - q[1]) < 1e-7;

function requireCubic(degree, knots, controls, rational = false) {
  if (degree !== 3 || rational || controls.length < 4 || knots.length !== controls.length + 4 ||
      knots.some((k, i) => !Number.isFinite(k) || (i && k < knots[i - 1]))) {
    throw Error('Unsupported spline in the native sign drawing.');
  }
}

// Restrict a non-rational cubic B-spline to each non-empty knot span. It is
// exactly a cubic on that interval, so four evaluations determine its Bézier
// controls. This also handles internal knot multiplicities and nonuniform knots.
function spline(degree, knots, controls, rational) {
  requireCubic(degree, knots, controls, rational);
  const out = [];
  for (let i = degree; i < controls.length; i++) {
    const a = knots[i], b = knots[i + 1];
    if (a === b) continue;
    const evaluate = t => {
      const d = controls.slice(i - degree, i + 1).map(p => p.slice());
      for (let r = 1; r <= degree; r++) {
        for (let j = degree; j >= r; j--) {
          const left = knots[i - degree + j], right = knots[i + j - r + 1];
          const w = right === left ? 0 : (t - left) / (right - left);
          for (let axis = 0; axis < 2; axis++) d[j][axis] = (1-w)*d[j-1][axis] + w*d[j][axis];
        }
      }
      return d[degree];
    };
    const p = evaluate(a), q = evaluate(b);
    if (!out.length || !closeTo(vertex(out[out.length - 1]), p)) out.push(['M', ...p]);
    const u = evaluate(a + (b-a)/3), v = evaluate(a + 2*(b-a)/3);
    const c1 = [], c2 = [];
    for (let k = 0; k < 2; k++) {
      const h = 27*u[k] - 8*p[k] - q[k], j = 27*v[k] - p[k] - 8*q[k];
      c1.push((2*h - j) / 18);
      c2.push((2*j - h) / 18);
    }
    out.push(['C', ...c1, ...c2, ...q]);
  }
  if (!out.length) throw Error('Native sign spline has no knot span.');
  return out;
}

function arc(center, radius, start, sweep, last) {
  const steps = Math.ceil(Math.abs(sweep) / (Math.PI / 4));
  const out = [];
  const at = a => [center[0] + radius*Math.cos(a), center[1] + radius*Math.sin(a)];
  for (let i = 0; i < steps; i++) {
    const a = start + sweep*i/steps, b = start + sweep*(i+1)/steps;
    const c = (4/3)*Math.tan((b-a)/4)*radius, p = at(a), q = at(b);
    out.push(['C', p[0] - c*Math.sin(a), p[1] + c*Math.cos(a),
      q[0] + c*Math.sin(b), q[1] - c*Math.cos(b), ...(i + 1 === steps ? last : q)]);
  }
  return out;
}

function polyline(vertices, closed) {
  if (!vertices.length) return [];
  const out = [['M',vertices[0][0],vertices[0][1]]];
  for (let i = 0; i < vertices.length - (closed ? 0 : 1); i++) {
    const [x,y,bulge] = vertices[i], next = vertices[(i+1)%vertices.length];
    const dx = next[0]-x, dy = next[1]-y;
    if (!bulge || (dx === 0 && dy === 0)) {
      out.push(['L',next[0],next[1]]);
    } else {
      const offset = (1/bulge-bulge)/4;
      const center = [(x+next[0])/2-dy*offset, (y+next[1])/2+dx*offset];
      const parts = arc(center, Math.hypot(x-center[0],y-center[1]),
        Math.atan2(y-center[1],x-center[0]), 4*Math.atan(bulge), next.slice(0,2));
      for (const cmd of parts) out.push(cmd);
    }
  }
  if (closed) out.push(['Z']);
  return out;
}

function reverse(commands) {
  const result = [['M', ...vertex(commands[commands.length-1])]];
  for (let i=commands.length-1; i>0; i--) {
    const cmd = commands[i], to = vertex(commands[i-1]);
    if (cmd[0] === 'C') result.push(['C',cmd[3],cmd[4],cmd[1],cmd[2],...to]);
    else if (cmd[0] === 'L') result.push(['L',...to]);
    else throw Error('Disconnected spline in a hatch edge.');
  }
  return result;
}

// Edge directions in a DXF HATCH may oppose the loop traversal. Join by
// endpoints, including a reversed first edge, before applying the filling rule.
function closeEdges(edges) {
  const result = [];
  let loop;
  const append = (left, right) => {
    for (let i=1; i<right.length; i++) left.push(right[i]);
    return left;
  };
  const finish = () => {
    for (const cmd of loop) result.push(cmd);
    result.push(['Z']);
  };
  for (const edge of edges) {
    if (edge.length < 2) continue;
    if (!loop) { loop=edge; continue; }
    const start=vertex(loop[0]), end=vertex(loop[loop.length-1]);
    const from=vertex(edge[0]), to=vertex(edge[edge.length-1]);
    if (closeTo(end,from)) append(loop,edge);
    else if (closeTo(end,to)) append(loop,reverse(edge));
    else if (closeTo(start,to)) loop=append(edge,loop);
    else if (closeTo(start,from)) loop=append(reverse(loop),edge);
    else if (closeTo(start,end)) { finish(); loop=edge; }
    else throw Error('Disconnected boundary in a native sign hatch.');
  }
  if (loop) finish();
  return result;
}

function hatch(tags) {
  if (first(tags, 2)?.toUpperCase() !== 'SOLID' || number(tags,75,0) !== 0) {
    throw Error('Unsupported hatch pattern in the native sign drawing.');
  }
  const paths = [], count = number(tags,91);
  const readPath = section => {
    let i=0;
    const peek = () => section[i]?.[0];
    const read = k => {
      if (peek() !== k) throw Error('Incomplete native hatch boundary (DXF '+k+').');
      return numeric(section[i++][1]);
    };
    const readPoint = () => [read(10),read(20)];
    const flags=read(92);
    if (flags & 2) {
      const bulged=read(72);
      read(73);
      const n=read(93), vertices=[];
      for (let j=0; j<n; j++) {
        const p=readPoint();
        vertices.push([...p, bulged && peek() === 42 ? read(42) : 0]);
      }
      return polyline(vertices,true);
    }
    const n=read(93), edges=[];
    for (let j=0; j<n; j++) {
      const kind=read(72);
      if (kind === 1) {
        edges.push([['M', ...readPoint()], ['L',read(11),read(21)]]);
      } else if (kind === 4) {
        const degree=read(94), rational=read(73);
        read(74);
        const nk=read(95), nc=read(96), knots=[], controls=[];
        for (let k=0; k<nk; k++) knots.push(read(40));
        for (let k=0; k<nc; k++) {
          controls.push(readPoint());
          if (peek() === 42) read(42);
        }
        edges.push(spline(degree,knots,controls,rational));
        // Some DXF revisions carry optional fit-point metadata in addition to
        // the spline's controlling knots and points.
        while (i<section.length && peek() !== 72) i++;
      } else {
        throw Error('Unsupported native sign hatch edge: ' + kind);
      }
    }
    return closeEdges(edges);
  };
  for (let i=tags.findIndex(t=>t[0]===91)+1; i<tags.length && tags[i][0]===92;) {
    let end=i+1;
    while (end<tags.length && tags[end][0]!==92 && tags[end][0]!==75) end++;
    paths.push(readPath(tags.slice(i,end)));
    i=end;
  }
  if (paths.length!==count) throw Error('Incomplete hatch loops in the native sign drawing.');
  return paths.flat();
}

function signPath({type,tags}) {
  let commands;
  if (type === 'HATCH') commands=hatch(tags);
  else if (type === 'LINE') commands=[['M',...point(tags,10)],['L',...point(tags,11)]];
  else if (type === 'LWPOLYLINE' || type === 'SPLINE') {
    const vertices=[], knots=[];
    for (const [code,value] of tags) {
      if (code===10) vertices.push([numeric(value),0,0]);
      if (code===20) vertices[vertices.length-1][1]=numeric(value);
      if (code===42 && type==='LWPOLYLINE') vertices[vertices.length-1][2]=numeric(value);
      if (code===40 && type==='SPLINE') knots.push(numeric(value));
    }
    if (type==='LWPOLYLINE') {
      if (number(tags,43,0) || tags.some(([k,v])=>(k===40||k===41) && numeric(v)!==0)) {
        throw Error('Unexpected geometric width in native sign polyline.');
      }
      // Individual DWGs use the same repeated-vertex cleanup in sign_cells.py.
      const kept=vertices.filter((p,i)=>!i || Math.abs(p[0]-vertices[i-1][0])>1e-9 ||
        Math.abs(p[1]-vertices[i-1][1])>1e-9);
      commands=kept.length<2?[]:polyline(kept,Boolean(number(tags,70,0)&1));
    } else {
      commands=spline(number(tags,71),knots,vertices.map(v=>v.slice(0,2)),Boolean(number(tags,70,0)&4));
      if (number(tags,70,0)&1) commands.push(['Z']);
    }
  } else throw Error('Unsupported entity in native sign drawing: '+type);
  // HATCH and LWPOLYLINE vertices use object coordinates. LINE endpoints and
  // SPLINE control points are world coordinates even if the extrusion is -Z.
  let xSign=1;
  if (type==='HATCH' || type==='LWPOLYLINE') {
    const z=number(tags,230,1);
    if (Math.abs(number(tags,210,0))+Math.abs(number(tags,220,0))>1e-9 || Math.abs(Math.abs(z)-1)>1e-9) {
      throw Error('Non-planar native sign extrusion.');
    }
    xSign=Math.sign(z);
  }
  return {commands,xSign,paint:type==='HATCH'?'fill':'stroke'};
}

export function compileSign(fragment, units, cellScale) {
  if (!Number.isFinite(cellScale) || cellScale<=0) throw Error('Invalid native sign-cell scale.');
  const unit=units==='in'?1/12:1, paths=[];
  for (const record of tagsByEntity(fragment)) {
    if (number(record.tags,60,0)) continue;
    // ByBlock (0) inherits the same foreground as ACI 7 in a legend cell.
    if (![0,7].includes(number(record.tags,62,7)) || first(record.tags,420)!=null) {
      throw Error('Unexpected color in a monochrome catalog sign.');
    }
    const {commands,xSign,paint}=signPath(record);
    if (commands.length<2) continue;
    if (record.type==='LINE' && Math.hypot(commands[1][1]-commands[0][1],
        commands[1][2]-commands[0][2])*cellScale<0.000001) continue;
    for (const cmd of commands) {
      for (let i=1; i<cmd.length; i+=2) { cmd[i]*=unit*xSign; cmd[i+1]*=unit; }
    }
    paths.push({paint,color:null,commands});
  }
  return {paths:validatePaths(paths)};
}
