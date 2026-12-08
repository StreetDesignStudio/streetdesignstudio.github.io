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
      const wantDxf=data.format==='dxf';
      let outBytes=bytes;
      if(!wantDxf){
        progress('Writing native DWG…');
        outBytes=await convertDrawing(bytes,true);
        if(outBytes.byteLength>CAD_LIMITS.maxOutputBytes)throw Error('The DWG exceeds 25 MiB. Choose fewer layers or a smaller area.');
      }
      const report={schema:'sds.map-cad-export.v1',exportedAt:new Date().toISOString(),
        format:wantDxf?'AutoCAD 2000 DXF':'AutoCAD 2000 native DWG',
        crs:drawing.crs,bounds:drawing.bounds,areaSqMi:drawing.selection.areaSqMi,limits:CAD_LIMITS,sourceLimits:SOURCE_LIMITS,
        stats:drawing.stats,dwgBytes:outBytes.byteLength,transfer:input.transfer,
        geometryTreatment:drawing.geometryTreatment,
        note:'Reference geometry from the highest published map tile zoom. Aerial curb_recon layers preserve native LINE and ARC primitives in EPSG:2229 US survey feet with ROMANS 3.25 text style. Not a survey or a replacement for field survey.',
        layers:drawing.layers.map(l=>({id:l.id,mapLayer:l.sourceName,cadLayer:l.name,features:l.features.length})),sources:input.sources,writer:summary};
      self.postMessage({type:'complete',format:wantDxf?'dxf':'dwg',bytes:outBytes,report},[outBytes.buffer]);
    }finally{clearTimeout(timer);}
  }catch(error){self.postMessage({type:'error',message:error?.message||'CAD export failed. Try a smaller area.'});}
};
