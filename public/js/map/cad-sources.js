/** Read an entire bounded selection, independent of the viewport's loaded tiles. */
import {PMTiles, SharedPromiseCache, TileType, VectorTile, Pbf} from '../../vendor/map-cad/readers.js';
import {CAD_LIMITS, validateBounds, clipGeometry} from './cad-geometry.js?v=20261214b';
import {resolveExportArchive} from './cad-source-snapshots.js';

export const SOURCE_LIMITS = Object.freeze({maxLayers:24, maxInputs:96, maxTiles:1024, maxRangeBytes:8*1024*1024,
  maxDecodedBytes:96*1024*1024, requestTimeoutMs:15000, jobTimeoutMs:120000});
const assert=(condition,message)=>{if(!condition)throw Error(message);};
const intersects=(a,b)=>a[0]<=b[2]&&a[2]>=b[0]&&a[1]<=b[3]&&a[3]>=b[1];
const intersection=(a,b)=>[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.min(a[2],b[2]),Math.min(a[3],b[3])];
export const matchesYear=(properties,since)=>{const value=Number(properties?.year||0);return since===undefined||(Number.isFinite(value)?value:0)>=since;};
/* Compile the MapLibre subset used by the map before reading any tiles. An unknown
 * expression, even inside a negation or an unused branch, must stop the export. */
function expression(node) {
  if (!Array.isArray(node)) return () => node;
  const [op, ...args] = node;
  if (op === 'literal') return () => args[0];
  if (op === 'get' || op === 'has') {
    assert(args.length === 1 && typeof args[0] === 'string', 'Unsupported map property lookup. Export stopped.');
    const key = args[0], has = p => Object.hasOwn(p, key);
    return op === 'has' ? has : p => has(p) ? p[key] ?? null : null;
  }
  const parts = args.map(expression), [a, b, c] = parts;
  switch (op) {
    case 'all': return p => parts.every(part => part(p));
    case 'any': return p => parts.some(part => part(p));
    case '!': return p => !a(p);
    case '==': return p => a(p) === b(p);
    case '!=': return p => a(p) !== b(p);
    case '>=': return p => a(p) >= b(p);
    case '<': return p => a(p) < b(p);
    case 'in': return p => { const list = b(p); return Array.isArray(list) && list.includes(a(p)); };
    case 'to-string': return p => String(a(p) ?? '');
    case 'upcase': return p => a(p).toUpperCase();
    case 'slice': return p => a(p).slice(b(p), c?.(p));
    case 'coalesce': return p => {
      for (const part of parts) { const v = part(p); if (v != null) return v; }
      return null;
    };
    case 'number': case 'to-number': return p => {
      for (const part of parts) {
        const value = op === 'number' ? part(p) : Number(part(p));
        if (Number.isFinite(value)) return value;
      }
      throw Error('Invalid number in a map filter. Export stopped.');
    };
    default: throw Error('Unsupported map filter. Export stopped to avoid exporting hidden records.');
  }
}
export function compileFilter(filter) {
  if (filter == null) return () => true;
  const evaluate = expression(filter);
  return properties => {
    const result = evaluate(properties || {});
    assert(typeof result === 'boolean', 'Invalid map filter. Export stopped.');
    return result;
  };
}
export const matchesFilter = (properties, filter) => compileFilter(filter)(properties);

/* One archive can have many styles (plain post, directed sign, code label).
 * Read each source layer once per output layer and take the union of its visible
 * styles. Distinct records at the same point, including stacked signs, survive. */
function groupedTiles(specs) {
  const groups = new Map();
  for (const tile of specs) {
    const key = JSON.stringify([tile.url, tile.sha256, tile.bytes, tile.bounds, tile.sourceLayer]);
    if (!groups.has(key)) groups.set(key, {tile, filters: []});
    groups.get(key).filters.push(compileFilter(tile.filter));
  }
  return groups.values();
}
const latitude=y=>Math.atan(Math.sinh(Math.PI*(1-2*y)))*180/Math.PI;
export const tileBounds=(z,x,y)=>{const n=2**z;return [x/n*360-180,latitude((y+1)/n),(x+1)/n*360-180,latitude(y/n)];};

export function tilesForBounds(bounds,zoom){
  assert(Number.isInteger(zoom)&&zoom>=0&&zoom<=22,'The source has an unsupported tile resolution.');
  const n=2**zoom, lon=x=>(x+180)/360*n, lat=y=>(1-Math.asinh(Math.tan(y*Math.PI/180))/Math.PI)/2*n;
  const x0=Math.max(0,Math.floor(lon(bounds[0]))), x1=Math.min(n-1,Math.ceil(lon(bounds[2]))-1);
  const y0=Math.max(0,Math.floor(lat(bounds[3]))), y1=Math.min(n-1,Math.ceil(lat(bounds[1]))-1);
  const count=(x1-x0+1)*(y1-y0+1);
  assert(count<=SOURCE_LIMITS.maxTiles,'This area needs too many detailed tiles. Choose a smaller area.');
  const tiles=[];for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)tiles.push({z:zoom,x,y});
  return tiles;
}

/** Own only tile interiors. Never export polygon closure runs created by tile clipping. */
export function tileFeature(feature,{z,x,y},bounds){
  const core=intersection(tileBounds(z,x,y),bounds);
  if(core[0]>=core[2]||core[1]>=core[3])return null;
  const geo=feature.toGeoJSON(x,y,z);
  if(feature.type===1){
    // Test integer tile coordinates before projection. The tile to the east or
    // south owns a shared edge, independent of floating-point latitude rounding.
    const extent=feature.extent, n=2**z;
    const points=feature.loadGeometry().flat().filter(p=>p.x>=0&&p.x<extent&&p.y>=0&&p.y<extent)
      .map(p=>[(x+p.x/extent)/n*360-180,latitude((y+p.y/extent)/n)]);
    if(!points.length)return null;
    geo.geometry={type:'MultiPoint',coordinates:points};
  }
  if(feature.type===3){
    const paths=[],extent=feature.extent,n=2**z;
    const toLonLat=p=>[(x+p.x/extent)/n*360-180,latitude((y+p.y/extent)/n)];
    for(const ring of feature.loadGeometry()){
      let run=[];
      for(let i=1;i<ring.length;i++){
        const a=ring[i-1],b=ring[i];
        // Published producers retain a tile buffer. A real edge exactly on a
        // core border must survive; artificial closure runs are outside it.
        const seam=(a.x<0&&b.x<0)||(a.x>extent&&b.x>extent)||
          (a.y<0&&b.y<0)||(a.y>extent&&b.y>extent);
        if(seam){if(run.length>1)paths.push(run);run=[];continue;}
        if(!run.length)run.push(toLonLat(a));run.push(toLonLat(b));
      }
      if(run.length>1)paths.push(run);
    }
    geo.geometry={type:'MultiLineString',coordinates:paths};
  }
  geo.geometry=clipGeometry(geo.geometry,core);
  return geo.geometry?geo:null;
}

/** A streaming, Range-only source rejects unbounded full-file responses before buffering. */
export function boundedSource(url,budget,{signal,fetcher=fetch}={}){
  const target=new URL(url);assert(['https:','http:'].includes(target.protocol),'Unsupported map source URL.');
  // Match PMTiles' HTTP semantics: a weak validator cannot establish byte-for-byte identity.
  // Pin the first exposed strong validator, even when the initial header request had none.
  const strongEtag=value=>{const tag=typeof value==='string'?value.trim():'';return tag&&!tag.startsWith('W/')?tag:undefined;};
  let pinnedEtag;
  return {getKey:()=>target.href,async getBytes(offset,length,requestSignal,etag){
    signal?.throwIfAborted();requestSignal?.throwIfAborted();
    assert(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(length)&&length>0&&length<=SOURCE_LIMITS.maxRangeBytes,
      'A source needs an oversized data request. Choose fewer layers or a smaller area.');
    assert(budget.reserved+length<=CAD_LIMITS.maxSourceBytes,'The export exceeds its 64 MiB source-data limit. Choose fewer layers or a smaller area.');
    budget.reserved+=length;budget.requests++;
    const aborts=[signal,requestSignal,AbortSignal.timeout(SOURCE_LIMITS.requestTimeoutMs)].filter(Boolean);
    const active=AbortSignal.any(aborts);
    const response=await fetcher(target.href,{headers:{Range:`bytes=${offset}-${offset+length-1}`},signal:active,cache:'no-store',credentials:'omit'});
    assert(response.ok,`Map data could not be read (HTTP ${response.status}). Retry the export.`);
    const size=Number(response.headers.get('content-length'));let rangeSize=null;
    if(response.status===206){
      const contentRange=response.headers.get('content-range');
      if(!contentRange&&response.type==='cors'){
        // Content-Range is not a CORS-safelisted response header; GitHub Pages hides it.
        // HTTP 206 still establishes a partial response. Require its exposed byte length,
        // exact streamed size, and a full requested span except for a small initial header.
        assert(Number.isSafeInteger(size)&&size>0&&size<=length,
          'The source did not expose a bounded data length. Export stopped without a partial drawing.');
        assert(offset===0||size===length,'The source returned an incomplete byte range. Retry the export.');
        rangeSize=size;
      }else{
        const match=/^bytes (\d+)-(\d+)\/(?:\d+|\*)$/i.exec(contentRange||'');
        assert(match&&Number(match[1])===offset&&Number(match[2])>=offset&&Number(match[2])<offset+length,'The source returned an invalid byte range. Retry the export.');
        rangeSize=Number(match[2])-Number(match[1])+1;
        const fileLength=(contentRange||'').split('/')[1];
        assert(fileLength==='*'||Number(match[2])<Number(fileLength),'The source returned an invalid file length.');
        const expectedEnd=fileLength==='*'?offset+length-1:Math.min(offset+length-1,Number(fileLength)-1);
        assert(Number(match[2])===expectedEnd,'The source returned an incomplete byte range. Retry the export.');
      }
    }else{
      assert(response.status===200&&offset===0&&size>0&&size<=length,
        'The source server did not support a bounded download. Export stopped without a partial drawing.');
    }
    assert(!size||size<=length,'The source response exceeded the requested byte range.');
    const reader=response.body?.getReader();assert(reader,'The browser could not stream the map data.');
    const chunks=[];let total=0;
    try{
      while(true){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;
        if(total>length){await reader.cancel();throw Error('The source sent more data than requested. Export stopped.');}
        budget.bytes+=value.byteLength;chunks.push(value);
      }
    }finally{reader.releaseLock();}
    assert(total>0,'The source returned an empty data range.');
    assert((rangeSize===null||total===rangeSize)&&(!size||total===size),'The source download was incomplete. Retry the export.');
    const bytes=new Uint8Array(total);let cursor=0;for(const chunk of chunks){bytes.set(chunk,cursor);cursor+=chunk.byteLength;}
    const currentEtag=strongEtag(response.headers.get('etag')),expectedEtag=strongEtag(etag);
    assert((!expectedEtag||!currentEtag||expectedEtag===currentEtag)&&(!pinnedEtag||!currentEtag||pinnedEtag===currentEtag),
      'Map data changed during export. Retry to use one consistent edition.');
    if(currentEtag)pinnedEtag=currentEtag;
    return {data:bytes.buffer,etag:currentEtag,cacheControl:response.headers.get('cache-control')||undefined,expires:response.headers.get('expires')||undefined};
  }};
}

export async function collectCADLayers(specs,bounds,{signal,onProgress=()=>{},fetcher=fetch,contextBytes=0,contextDecodedBytes=0}={}){
  validateBounds(bounds);
  assert(Array.isArray(specs)&&specs.length>0,'Turn on a vector map layer before exporting.');
  assert(specs.length<=SOURCE_LIMITS.maxLayers,'Export up to 24 layers at a time. Turn off some layers.');
  assert(Number.isFinite(contextBytes)&&contextBytes>=0&&contextBytes<=CAD_LIMITS.maxSourceBytes,'Context data exceeded the source-data limit.');
  assert(Number.isFinite(contextDecodedBytes)&&contextDecodedBytes>=0&&contextDecodedBytes<=SOURCE_LIMITS.maxDecodedBytes,'Context data exceeded the decoded-data limit.');
  const budget={reserved:contextBytes,bytes:contextBytes,requests:0,tiles:0,tilesRead:0,decodedBytes:contextDecodedBytes,features:0},archives=new Map(),output=[],receipt=[];
  // Enforce the user-facing layer limit once. Each underlying feed still
  // consumes the same shared request, tile, decoded-byte and feature budgets.
  const inputCount=specs.reduce((sum,layer)=>sum+(layer.members?.length??1),0);
  assert(inputCount<=SOURCE_LIMITS.maxInputs,'The selection exceeds the map source limit. Choose fewer layers.');
  async function readMember(spec){
    signal?.throwIfAborted();
    const features=[],sourceTiles=[];
    if(Array.isArray(spec.features)){
      for(const feature of spec.features){
        if(!matchesYear(feature.properties,spec.since))continue;
        const geometry=feature.geometry&&clipGeometry(feature.geometry,bounds);
        if(geometry)features.push({...feature,geometry});
      }
    }else{
      assert(Array.isArray(spec.tiles)&&spec.tiles.length,`${spec.name} has no readable map geometry.`);
      for(const {tile:tileSpec,filters} of groupedTiles(spec.tiles)){
        signal?.throwIfAborted();
        if(tileSpec.bounds&&!intersects(bounds,tileSpec.bounds))continue;
        const location=resolveExportArchive(tileSpec);
        let archive=archives.get(location.url);
        if(!archive){archive=new PMTiles(boundedSource(location.url,budget,{signal,fetcher}),new SharedPromiseCache(64));archives.set(location.url,archive);}
        const header=await archive.getHeader();
        assert(header.tileType===TileType.Mvt,`${spec.name} is not a vector dataset.`);
        const availableBounds=[header.minLon,header.minLat,header.maxLon,header.maxLat];
        if(!intersects(bounds,availableBounds))continue;
        const nativeZoom=header.maxZoom,meta=await archive.getMetadata();
        const names=[].concat(tileSpec.sourceLayer),published=new Set((meta.vector_layers||[]).map(l=>l.id));
        assert(names.length&&names.every(name=>published.has(name)),`${spec.name}: the map source layer does not match its catalog.`);
        const tiles=tilesForBounds(intersection(bounds,availableBounds),nativeZoom);
        budget.tiles+=tiles.length;assert(budget.tiles<=SOURCE_LIMITS.maxTiles,'The export exceeds 1,024 source tiles. Choose fewer layers or a smaller area.');
        sourceTiles.push({url:location.url,mapUrl:location.originalUrl||tileSpec.url,snapshot:location.snapshot||null,sourceLayers:names,zoom:nativeZoom,tiles:tiles.length});
        let next=0;
        const results=new Array(tiles.length);
        await Promise.all(Array.from({length:Math.min(4,tiles.length)},async()=>{
          while(next<tiles.length){
            signal?.throwIfAborted();const index=next++,tile=tiles[index];
            const data=await archive.getZxy(tile.z,tile.x,tile.y,signal);budget.tilesRead++;
            if(!data){results[index]=[];continue;}
            budget.decodedBytes+=data.data.byteLength;
            assert(budget.decodedBytes<=SOURCE_LIMITS.maxDecodedBytes,'The decoded map data is too large. Choose fewer layers or a smaller area.');
            const vector=new VectorTile(new Pbf(new Uint8Array(data.data))),found=[];
            for(const name of names){
              const layer=vector.layers[name];if(!layer)continue;
              assert(layer.length<=CAD_LIMITS.maxInputFeatures,'A map tile contains too many records. Choose another area.');
              for(let i=0;i<layer.length;i++){
                const raw=layer.feature(i);
                if(!matchesYear(raw.properties,spec.since))continue;
                if(!filters.some(matches=>matches(raw.properties)))continue;
                const feature=tileFeature(raw,tile,bounds);if(!feature)continue;
                budget.features++;assert(budget.features<=CAD_LIMITS.maxInputFeatures,'The selected layers contain too many map features. Choose fewer layers or a smaller area.');
                found.push(feature);
              }
            }
            results[index]=found;
          }
        }));
        for(const result of results)for(const feature of result)features.push(feature);
      }
    }
    return {features,sourceTiles};
  }
  for(const layer of specs){
    const members=layer.members??[layer],features=[];
    assert(Array.isArray(members)&&members.length,'No readable source for '+layer.name+'.');
    onProgress(`Reading ${layer.name}…`);
    for(const spec of members){
      const {features:rows,sourceTiles}=await readMember(spec);
      for(const feature of rows){
        if(layer.members){
          // Never replace a source's own fields. The drawing writer uses
          // this additional ID to link an entity to its source receipt.
          feature.sdsSourceLayer=spec.id;
        }
        features.push(feature);
      }
      receipt.push({id:spec.id,layerId:layer.id,mapLayer:layer.name,publishedName:spec.publishedName||spec.name,
        source:spec.source||null,sourceDate:spec.sourceDate||null,features:rows.length,
        earliestYear:spec.since??null,tiles:sourceTiles,geometryRole:spec.geometryRole||'Published map geometry'});
    }
    output.push({id:layer.id,name:layer.name,color:layer.color,features});
  }
  return {layers:output,sources:receipt,transfer:{bytes:budget.bytes,requests:budget.requests,tiles:budget.tilesRead,decodedBytes:budget.decodedBytes}};
}
