import {collectCADLayers, SOURCE_LIMITS} from './cad-sources.js?v=20261214b';
import {prepareDrawing,CAD_LIMITS} from './cad-geometry.js?v=20261214b';
import {createMapDxf} from './cad-writer.js?v=20261214b';
import {convertDrawing} from '../../cad-codec/engine.js';
import {createSheetDxf} from './sheet-dxf.js?v=20261214b';
import {layoutSheets,projectedBounds,buildSheetSet,crsLabel,sheetReadme} from './sheet-layout.js?v=20261214b';
import {zipStore} from './zip-store.js';

self.onmessage=async({data})=>{
  const progress=message=>self.postMessage({type:'progress',message});
  try{
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(Error('The export timed out. Choose fewer layers or a smaller area.')),SOURCE_LIMITS.jobTimeoutMs);
    try{
      const input=await collectCADLayers(data.layers,data.bounds,{signal:controller.signal,onProgress:progress,contextBytes:data.contextBytes||0,contextDecodedBytes:data.contextDecodedBytes||0});
      controller.signal.throwIfAborted();progress('Clipping geometry and creating CAD layers…');
      const drawing=prepareDrawing(input.layers,data.bounds,{crs:data.crs});
      if(data.sheets){await exportSheets(data,drawing,input,progress);return;}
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

/* Base map plus plan sheets: basemap.dwg and sheets.dwg (base map attached as an external
 * reference) in one ZIP, or one sheets.dwg that holds the linework itself. */
async function exportSheets(data,drawing,input,progress){
  const limit=CAD_LIMITS.maxOutputBytes,encode=text=>new TextEncoder().encode(text),stamp=new Date(),date=stamp.toISOString().slice(0,10);
  const check=(bytes,what)=>{if(bytes.byteLength>limit)throw Error(`The ${what} exceeds 25 MiB. Choose fewer layers or a smaller area.`);return bytes;};
  const layout=layoutSheets(projectedBounds(data.bounds,data.crs),data.sheets.size,data.sheets.scale,drawing.units);
  const xref=data.sheets.xref!==false,options={title:'Street Design Studio base map',crsLabel:crsLabel(data.crs),date};
  progress(`Laying out ${layout.sheets.length} ${layout.sheets.length===1?'sheet':'sheets'} at 1 in = ${layout.scale} ft…`);
  const sheetSet=createSheetDxf(buildSheetSet(layout,xref?options:{...options,drawing}));
  progress('Writing native DWG…');
  const sheetsDwg=check(await convertDrawing(check(encode(sheetSet.dxf),'sheet drawing'),true),'sheet DWG');
  let bytes=sheetsDwg,file='sheets.dwg',type='application/acad',base=null;
  if(xref){
    base=createMapDxf({...drawing,title:'Street Design Studio map reference'});
    const baseDwg=check(await convertDrawing(check(encode(base.dxf),'drawing'),true),'DWG');
    bytes=zipStore([{name:'basemap.dwg',bytes:baseDwg},{name:'sheets.dwg',bytes:sheetsDwg},
      {name:'README.txt',bytes:encode(sheetReadme({layout,crs:data.crs,xref,date}))}],stamp);
    file='sheets.zip';type='application/zip';
  }
  const report={schema:'sds.map-cad-export.v1',exportedAt:stamp.toISOString(),format:'AutoCAD 2000 native DWG',kind:'sheets',
    crs:drawing.crs,bounds:drawing.bounds,areaSqMi:drawing.selection.areaSqMi,limits:CAD_LIMITS,sourceLimits:SOURCE_LIMITS,
    stats:drawing.stats,dwgBytes:bytes.byteLength,transfer:input.transfer,geometryTreatment:drawing.geometryTreatment,
    sheets:{count:layout.sheets.length,columns:layout.cols,rows:layout.rows,size:layout.size.label,scale:`1 in = ${layout.scale} ft`,
      baseMap:xref?'external reference basemap.dwg (relative path)':'model space of sheets.dwg',
      names:layout.sheets.map(s=>s.name),viewports:'north up, edge to edge at match lines'},
    note:'Reference geometry from the highest published map tile zoom. Web tiles can be generalized. Not a survey or a replacement for source CAD. Raster imagery, symbols, labels and Z elevations are not exported.',
    layers:drawing.layers.map(l=>({id:l.id,mapLayer:l.sourceName,cadLayer:l.name,features:l.features.length})),sources:input.sources,
    writer:{sheets:sheetSet.summary,...(base?{basemap:base.summary}:{})}};
  self.postMessage({type:'complete',kind:'sheets',file,mime:type,bytes,report},[bytes.buffer]);
}
