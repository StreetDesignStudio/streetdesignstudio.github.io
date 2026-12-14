/* Query ownership: updates keep every unrelated parameter and camera hash. */
export function setQuery(values,{push=false}={}) {
  const url=new URL(location.href);
  for(const [key,value] of Object.entries(values))value===null||value===undefined||value===''?url.searchParams.delete(key):url.searchParams.set(key,String(value));
  if(url.href!==location.href)history[push?'pushState':'replaceState'](history.state,'',url);
  return url;
}
export function hasCameraHash(hash=location.hash){return /^#(?:[0-9]+(?:\.[0-9]+)?)\/-?[0-9]+(?:\.[0-9]+)?\/-?[0-9]+(?:\.[0-9]+)?(?:\/|$)/.test(hash);}
export function resetMapURL(href) {
  const url=new URL(href);
  for(const key of ['q','reach','review','city','county','issuer','topic','lat','lon','z','l','r','since','b','stops','highways','boundaries','inspect'])url.searchParams.delete(key);
  if(hasCameraHash(url.hash))url.hash='';
  return url;
}
export function contextState(params) {
  return {
    basemap:['local','street','aerial'].includes(params.get('b'))?params.get('b'):'local',
    stops:params.get('stops')==='atlas'&&!(params.get('l')||'').split(',').some(k=>k==='transit_stops'||k==='socal_transit_stops'),
    highways:params.get('highways')==='1', boundaries:params.get('boundaries')!=='0', inspect:params.get('inspect')==='1'
  };
}
export function referenceState(params,defaults=[]) {
  if(!params.has('r'))return [...new Set(defaults.filter(id=>typeof id==='string'&&id&&id!=='none'))];
  const value=(params.get('r')||'').trim();
  return value.toLowerCase()==='none'?[]:[...new Set(value.split(',').map(id=>id.trim()).filter(Boolean))];
}
export function createURLs(root) {
  const siteBase=new URL(root.dataset.siteBase.replace(/\/?$/,'/'),location.origin).href;
  const dataBase=new URL(root.dataset.inventoryBase.replace(/\/?$/,'/'),location.origin).href;
  const iconBase=new URL(root.dataset.iconBase||'signs/map-icons/2026-11-30/',siteBase).href;
  return {siteBase,atlasApiBase:new URL('api/v2/',siteBase).href,standardsBase:siteBase,
    dataURL:path=>new URL(path,dataBase).href,iconURL:path=>new URL(path,iconBase).href,
    siteURL:path=>new URL(path,siteBase).href,
    catalogURL:id=>new URL('map/data/'+(id?'#'+encodeURIComponent(id):''),siteBase).href};
}
