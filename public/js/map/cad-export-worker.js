import {collectCADLayers, SOURCE_LIMITS} from './cad-sources.js';
import {prepareDrawing,CAD_LIMITS} from './cad-geometry.js';
import {createMapDxf} from './cad-writer.js';
import {convertDrawing} from '../../cad-codec/engine.js';

self.onmessage=async({data})=>{
  const progress=message=>self.postMessage({type:'progress',message});
  try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('The export timed out. Choose fewer layers or a smaller area.')),SOURCE_LIMITS.jobTimeoutMs);
    try{
      const input=await collectCADLayers(data.layers,data.bounds,{signal:controller.signal,onProgress:progress,contextBytes:data.contextBytes||0,contextDecodedBytes:data.contextDecodedBytes||0});
      controller.signal.throwIfAborted();progress('Clipping geometry and creating CAD layers…');
      const drawing=prepareDrawing(input.layers,data.bounds,{crs:data.crs});
      const {dxf,summary}=createMapDxf({...drawing,title:'Street Design Studio map reference'});
      const bytes=new TextEncoder().encode(dxf);
      if(bytes.length>CAD_LIMITS.maxOutputBytes)throw Error('The drawing exceeds 25 MiB. Choose fewer layers or a smaller area.');
      progress('Writing native DWG…');
      const native=await convertDrawing(bytes,true);
      if(native.byteLength>CAD_LIMITS.maxOutputBytes)throw Error('The DWG exceeds 25 MiB. Choose fewer layers or a smaller area.');
      const report={schema:'sds.map-cad-export.v1',exportedAt:new Date().toISOString(),format:'AutoCAD 2000 native DWG',
        crs:drawing.crs,bounds:drawing.bounds,areaSqMi:drawing.selection.areaSqMi,limits:CAD_LIMITS,sourceLimits:SOURCE_LIMITS,
        stats:drawing.stats,dwgBytes:native.byteLength,transfer:input.transfer,
        geometryTreatment:drawing.geometryTreatment,
        note:'Reference geometry from the highest published map tile zoom. Web tiles can be generalized. Not a survey or a replacement for source CAD. Raster imagery, symbols, labels and Z elevations are not exported.',
        layers:drawing.layers.map(l=>({id:l.id,mapLayer:l.sourceName,cadLayer:l.name,features:l.features.length})),sources:input.sources,writer:summary};
      self.postMessage({type:'complete',bytes:native,report},[native.buffer]);
    }finally{clearTimeout(timer);}
  }catch(error){self.postMessage({type:'error',message:error?.message||'DWG export failed. Try a smaller area.'});}
};
