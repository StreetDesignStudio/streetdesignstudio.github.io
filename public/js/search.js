/* Shared title, identifier, and full-text retrieval for the site and reference drawer. */
(() => {
  const base = '';
  const clean = s => s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const compact = s => clean(s).replace(/ /g, '');
  // Natural task questions share vocabulary without changing literal drawing/sign IDs.
  const filler = new Set(['a','an','and','are','be','can','do','does','for','how','i','is','of','should','the','to','what']);
  const terms = {
    bike:'bicycle',bikes:'bicycle',bicycles:'bicycle',
    lanes:'lane',wide:'width',widths:'width',dimension:'width',dimensions:'width',
    paths:'path',buffers:'buffer',markings:'marking',striping:'marking',
    crosswalks:'crosswalk',signals:'signal',poles:'pole',ramps:'ramp',
    curbs:'curb',kerbs:'curb',kerb:'curb',lines:'line',
    signs:'sign',trucks:'truck',blocks:'block',drawings:'drawing',plans:'plan',standards:'standard',
    curves:'curve',dwg:'cad',dwgs:'cad',lisp:'autolisp'
  };
  function taskWords(value) {
    return clean(value).replace(/\bcycle tracks?\b/g,'separated bicycle lane')
      .replace(/\bprotected (?:bike|bicycle) lanes?\b/g,'separated bicycle lane')
      .replace(/\bhigh[- ]visibility crosswalks?\b/g,'continental crosswalk')
      .replace(/\bada (?:curb )?ramps?\b/g,'curb ramp')
      .replace(/\bstandard drawings?\b/g,'standard plan')
      .split(' ').filter(word=>word && !filler.has(word)).map(word=>terms[word]||word);
  }
  // Normalize command spelling and natural palette requests only in task routing.
  // Leave literal sign IDs and exact-identifier matching untouched.
  function taskKey(value) {
    if (/\b(?:tool[ -]?)?palettes?\b/i.test(value)) {
      value = clean(value).replace(/\b(?:tool ?)?palettes?\b/g,'palette')
        .replace(/\b(?:where|find|get|in|my|sds|autocad|cad|civil 3d)\b/g,' ');
    }
    return [...new Set(taskWords(value))].sort().join(' ');
  }
  // Verified SDS cross-tool destinations for common engineering task queries that span map, CAD, and standards.
  const curatedTasks = [
    {url:'/signs/', label:'Sign library', tag:'Signs', score:150,
     triggers:['sign','sign library','traffic sign','sign catalog','sign chart','browse signs']},
    {url:'/signs/?legend=1', label:'Build a sign legend · DWG or PDF', tag:'Signs', score:150,
     triggers:['sign legend','legend maker','sign legend maker','build sign legend','create sign legend',
       'sign legend creator','sign legend builder','sign builder','sign cart','DWG sign legend','PDF sign legend']},
    {url:'/signs/?import=1', label:'Import signs from a plan sheet', tag:'Signs', score:150,
     triggers:['import signs','import sign codes','sign import','sign legend from PDF','PDF sign import','sign OCR']},
    {url:'/signs/?cat=ttc', label:'Temporary traffic control and work zone signs', tag:'Signs', score:150,
     triggers:['temporary traffic control sign','temporary traffic control','work zone sign','work zone','construction signs','TTC signs']},
    {url:'/signs/?origin=dwg', label:'Sign library · DWG blocks', tag:'Signs', score:150,
     triggers:['sign DWG','sign CAD block','sign blocks','DWG sign library','sign block library','sign downloads']},
    {url:'/cad/tool-palettes/', label:'Tool Palettes · Preview and download AutoCAD libraries', tag:'Guides and references', score:150,
     triggers:['palette','sign palette','block palette','sign block palette','traffic sign palette','pavement marking palette',
       'marking palette','signal palette','survey palette','palette library','palette pack','ready made palette',
       'download palette','download sign palette','download palette pack','ctrl 3','ctrl3','xpg','atc','xpg atc']},
    {url:'/signs/cad/?palette=1', label:'Build a custom palette · Select sign blocks', tag:'Signs', score:145,
     triggers:['palette','sign palette','custom palette','custom sign palette','palette builder','palette creator',
       'build palette','build custom palette','build sign palette','build custom sign palette','create palette',
       'create custom palette','create sign palette','create custom sign palette','make palette','make custom palette',
       'make own palette','palette from selected blocks','select blocks for palette']},
    {url:'/cad/tool-palettes/#setup', label:'Tool Palettes · Set up in AutoCAD', tag:'Guides and references', score:150,
     triggers:['palette setup','set up palette','add palette','load palette','install palette','import palette','import xpg']},
    {url:'/cad/tool-palettes/#folder', label:'Tool Palettes · Change the library folder', tag:'Guides and references', score:150,
     triggers:['palette folder','palette path','palette library folder','palette file locations','change palette folder',
       'custom palette folder','palette shared drive']},
    {url:'/cad/?dynamic=signs',label:'BlockLab · Dynamic sign blocks by series',tag:'CAD',triggers:['blocklab','dynamic blocks','dynamic block','sign series','dynamic signs','visibility states']},
    {url:'/cad/?dynamic=markings',label:'BlockLab · Dynamic pavement markings and curbs',tag:'CAD',triggers:['blocklab','dynamic blocks','dynamic markings','dynamic crosswalk','dynamic arrows']},
    {url:'/poc/', label:'LA Street Inventory Proof of Concept (Sunset Blvd, Westwood Blvd, Cesar Chavez Ave · LADOT CAD)', tag:'Map',
     triggers:['existing conditions poc','asset collection','asset normalization','proof of concept','sunset blvd','westwood blvd','cesar chavez','la street inventory']},
    {url:'/map/?r=county_street_centerlines,curbs,back_sidewalk,driveways', label:'Existing curb lines & street basemap (Map + DWG export)', tag:'Map',
     triggers:['existing curb line','curb line','existing condition geometry','existing condition','street basemap','curb face geometry']},
    {url:'/signals/cad/', label:'Traffic signal, mast arm, cabinet & survey CAD blocks (DWG library)', tag:'CAD',
     triggers:['traffic signal cad block','signal cad block','signal block','traffic signal dwg','mast arm','signal cabinet','fire hydrant']},
    {url:'/ladot/curb-paint/', label:'LADOT Curb Paint & Curb Color Standards (Red, Yellow, White, Green, Blue)', tag:'LADOT',
     triggers:['curb color','curb paint','red curb']},
    {url:'/cad/autolisp/', label:'AutoLISP commands & CAD automation toolkit', tag:'CAD',
     triggers:['autolisp','autolisp command','cad lisp']},
    {url:'/blocklab/', label:'BlockLab · Dynamic block configurator & CAD Workspace', tag:'CAD',
     triggers:['blocklab','cad workspace','dynamic block','make a cad block']},
    {url:'/cad/linelab/', label:'LineLab · Custom AutoCAD linetype (.LIN) builder', tag:'CAD',
     triggers:['linelab','linetype builder','custom linetype']},
    {url:'/cad/ctb/', label:'CTB Studio · Plot style table inspector & editor', tag:'CAD',
     triggers:['ctb studio','plot style','ctb editor']},
    {url:'/bulletins/lane-widths/', label:'Parking lane & travel lane width comparison (DIB 94, MPP 531, BOE)', tag:'Guides and references',
     triggers:['parking lane width','on street parking width']},
    {url:'/ada/curb-ramps/', label:'ADA Standards Ch. 4: Curb Ramp Dimensions & Slopes', tag:'Accessibility',
     triggers:['curb ramp width','curb ramp slope','ada curb ramp']},
    {url:'/details/ladot/mpp-531-s-481-1/', label:'LADOT S-481.1 Continental Crosswalks on Controlled Approaches', tag:'LADOT',
     triggers:['continental crosswalk','ladder crosswalk']},
    {url:'/ladot/mpp-531/', label:'LADOT MPP 531: Application and Design for Striping & Pavement Markings', tag:'LADOT',
     triggers:['pavement marking','ladot pavement marking','striping','ladot striping']},
    {url:'/caltrans/standard-plans-2026/', label:'Caltrans Standard Plans 2026 (ES-7 Signal Poles & Electrical)', tag:'Caltrans',
     triggers:['signal pole','caltrans signal pole','traffic signal pole']},
    {url:'/ca-mutcd/3b/', label:'CA MUTCD Chapter 3B · Pavement and Curb Markings (Figures 3B)', tag:'CA MUTCD',
     triggers:['figure 3b','chapter 3b','3b']},
    {url:'/wa-mutcd/', label:'Washington MUTCD (Chapter 468-95 WAC)', tag:'WA MUTCD', score:150,
     triggers:['washington mutcd','wa mutcd','wac 468 95','chapter 468 95 wac','wsdot mutcd']},
    {url:'/or-mutcd/', label:'Oregon MUTCD Supplement (11th Edition with Revision 1)', tag:'OR MUTCD', score:150,
     triggers:['oregon mutcd','or mutcd','oregon supplement','oregon mutcd supplement','oar 734 020 0005','odot mutcd','ottch','oregon temporary traffic control handbook']},
    {url:'/details/pasadena/', label:'City of Pasadena Standard Plans & Drawings', tag:'Municipal',
     triggers:['pasadena standard plan','pasadena standard drawing']},
    {url:'/signs/w1-4/', label:'Sign W1-4 · Horizontal Alignment — Reverse Curve warning sign', tag:'Signs',
     score:134, triggers:['reverse curve','reverse curve sign','reverse curve warning sign']}
  ];
  // Keep numeric designations intact. Normalize only ordinary search language,
  // including plurals, common compounds and questions around a design task.
  const mppDrawing = '/details/ladot/mpp-531-';
  const drawingTerms = {chevrons:'chevron',bends:'bend',turns:'turn',arrows:'arrow',
    pockets:'pocket',islands:'island',bars:'bar',stalls:'stall',spaces:'space',
    signs:'sign',signing:'sign',signage:'sign',humps:'hump',bulbs:'bulb',posts:'post',
    parties:'party',stripes:'stripe',circles:'circle',crossings:'crossing',barriers:'barrier',
    intersections:'intersection',extensions:'extension',setbacks:'setback',long:'length',lengths:'length',put:'placement',place:'placement',around:'on'};
  const drawingFiller=new Set(['where','when','find','need','needed','use','on','at','in','my','you','ladot','detail','details']);
  function drawingWords(value) {
    return taskWords(value.replace(/\b(?:bulb|bump)outs?\b/gi, t=>t.slice(0,4)+' out')
      .replace(/\bstop(bar|line)s?\b/gi,'stop $1').replace(/\bW1[ -]?(\d+)\b/gi,'W1-$1'))
      .map(w=>drawingTerms[w] || w).filter(w=>!drawingFiller.has(w));
  }
  function drawingIndex(label, keys) {
    const exact=new Set(keys.map(clean));
    const phrases=[label,...keys].map(k=>drawingWords(k).sort().join(' '));
    const words=new Set(phrases.join(' ').split(' '));
    return query=>{
      if(exact.has(clean(query)))return 4;
      const tokens=drawingWords(query);
      if(!tokens.length)return 0;
      if(phrases.includes(tokens.sort().join(' ')))return 3;
      if(tokens.every(w=>words.has(w)))return 2;
      return tokens.every(w=>words.has(w)||(w.length>=3 && [...words].some(t=>t.startsWith(w))))?1:0;
    };
  }
  const taskTriggers = new Map();
  for (const item of curatedTasks) for (const trigger of item.triggers) {
    for (const key of [taskKey(trigger), taskKey('figure ' + trigger)]) {
      if (!taskTriggers.has(key)) taskTriggers.set(key, new Set());
      taskTriggers.get(key).add(item);
    }
  }
  // Hyphens distinguish California designations, e.g. G1-4(CA) and G14(CA).
  function designation(raw) {
    let id=raw.trim().toUpperCase().replace(/[–—−]/g,'-').replace(/\(([^()]*)\)/g,(_,part)=>{
      const word=part.trim().replace(/\s+/g,'-');
      return word==='CA'?'CA':'-'+word;
    }).replace(/[\s-]*\bMOD(?:IFIED)?\b[\s-]*/g,'-MOD-').replace(/([0-9A-Z])MOD(?=$|[ -])/g,'$1-MOD')
      .replace(/-(LT|RT)(?=-|$)/g,(_,side)=>side==='LT'?'-LEFT':'-RIGHT');
    if(/^(?:[A-Z]\.)+[A-Z]\.?$/.test(id))id=id.replaceAll('.','');
    return id.replace(/\s/g,'').replace(/^-+|-+$/g,'');
  }
  const urlFor = (q, source = '') => {
    const url = new URL(base + '/search/', location.origin);
    if (q.trim()) url.searchParams.set('q', q.trim());
    if (source) url.searchParams.set('source', source);
    return url.pathname + url.search;
  };
  let catalogPromise, fullPromise, sheetPromise;
  async function json(name) {
    const response = await fetch(base + '/data/' + name + '.json');
    if (!response.ok) throw Error('Search index unavailable');
    return response.json();
  }
  function catalog() {
    return catalogPromise ||= Promise.all([json(window.SSSAgency?.active ? 'collections/'+window.SSSAgency.active : 'search-catalog'), json('retired'), json('glossary')]).then(([rows, retired, glossary]) => {
      // Keep the common exact-code path independent of full title tokenization.
      const records = rows.map(([path, label, tag, keys]) => ({
        url:base+path, label, tag, rawKeys:keys, exact:keys.map(designation)
      }));
      const signIds=new Map();
      for(const row of records)if(row.tag==='Signs')for(const code of row.exact){
        if((/^[A-Z]{1,5}-?\d/.test(code)||row.url.includes('/signs/plan-')||row.url.includes('/signs/cad/#block-')||row.url.includes('#plan-'))&&!signIds.has(code))signIds.set(code,[]);
      }
      for(const row of records)for(const code of new Set(row.exact)){
        const found=signIds.get(code);
        // A related sign on an MPP sheet is not another sign face or CAD block.
        if(found && !row.url.startsWith(base+mppDrawing) && !row.url.startsWith(base+'/ladot/mpp-531/#p'))found.push(row);
      }
      const withdrawn = new Map(Object.entries(retired.codes).map(([code, name]) =>
        [designation(code), {label: code + ' · ' + name + ' · Caltrans deletion notice', url: retired.source, tag: 'Retired', cls: 'sup'}]));
      const synonyms = new Map();
      for (const row of glossary) {
        for (const alias of row.aka) synonyms.set(clean(alias), clean(row.term));
      }
      return {records, withdrawn, synonyms, signIds};
    }).catch(error => { catalogPromise = null; throw error; });
  }
  function indexTitle(row) {
    if (row.hay !== undefined) return;
    const {label, tag, url, rawKeys} = row;
    row.hay = clean(label + ' ' + tag + ' ' + url + ' ' + rawKeys.join(' '));
    row.names = clean(label);
    row.words = row.hay.split(' ');
    row.keys = rawKeys.map(compact);
    row.taskWords = [...new Set(taskWords(row.hay))];
    row.taskKeys = rawKeys.map(taskKey);
    if (url.startsWith(base+mppDrawing)) row.drawing = drawingIndex(label,rawKeys);
    if (tag === 'Signs') {
      const face = url.includes('/signs/cad/#block-') ? label.split(' · ')[2] : label.match(/^Sign \S+ (.+)$/i)?.[1];
      if (face) row.face = taskWords(face.replace(/(?:regulatory|warning|guide|school|work zone)?\s*sign$/i,'')).join(' ');
    }
  }

  // Parse the request separately from the sign identity. Only expand shorthand
  // onto indexed aliases; never discard a hand, posted speed or MOD suffix.
  function signRequest(raw, query, signIds, match = 'all') {
    const request = raw.trim().match(/^(?:download\s+)?(?:dwg|cad)(?:\s+block)?\s+(.+)$|^(?:download\s+)?(.+?)(?:\.dwg|\s+(?:dwg|cad)(?:\s+block)?|\s+block)$/i);
    const body = (request?.[1] || request?.[2] || query).trim();
    const id = designation(body);
    const has = code => signIds.has(code) || signIds.has('CAD' + code);
    let code = has(id) ? id : '';
    if (match !== 'exact' && /^r2-1\s+\d{2}$/i.test(body)) {
      const posted = 'R2-1-' + body.slice(-2);
      if (has(posted)) code = posted;
    }
    if (!request && raw.trim() !== query && signIds.has(designation(raw))) code = designation(raw);
    if (!code && match !== 'exact') {
      const term = body.replace(/^sign\s+|\s+sign$/ig,'');
      const california = term.match(/^(?:CA\s+)?C[ -]?(\d+[a-z]?)(?:[ -]?\(?CA\)?)?$/i);
      const speed = term.match(/^(?:r2-1\s+|speed limit\s+)(\d{2})(?:\s*mph)?$|^(\d{2})\s*mph(?:\s+speed limit)?$/i);
      const hand = term.match(/^([a-z]+\d+-?\d*[a-z]*)\s+(left|right|lt|rt|l|r)(.*)$/i);
      const candidates = [designation(term)];
      if (california) candidates.push('C' + california[1].toUpperCase() + 'CA');
      if (speed) candidates.push('R2-1-' + (speed[1] || speed[2]));
      if (hand) {
        const side = hand[2][0].toUpperCase();
        for (const suffix of [side, '(' + side + 'T)', '(' + side + ')']) {
          candidates.push(designation(hand[1] + suffix + hand[3]));
        }
      }
      if (/^[A-Z]{1,5}\d+(?:-\d+)?[A-Z]?$/.test(candidates[0])) candidates.push(candidates[0] + 'CA');
      code = candidates.find(has) || '';
    }
    if (!code) return null;
    const dwg = 'CAD' + code;
    if (request && !signIds.has(dwg) && match === 'exact') return {missing:true};
    if ((request || !signIds.has(code)) && signIds.has(dwg)) return {id:dwg, drawing:true, typed:body.toUpperCase(), withdrawalKey:request ? dwg : code};
    return {id:code, typed:body.toUpperCase(), companion:!request && signIds.has(dwg) ? dwg : ''};
  }
  const sources = [
    [/^sign\s+(?=[a-z]{1,4}-?\d)/i,'Signs'],
    [/^(?:california|ca)\s+mutcd\s+/i, 'CA MUTCD'], [/^(?:washington|wa)\s+mutcd\s+/i, 'WA MUTCD'],
    [/^(?:oregon|or)\s+mutcd\s+/i, 'OR MUTCD'], [/^(?:federal|fhwa)\s+mutcd\s+/i, 'Federal MUTCD'],
    [/^(?:la\s+)?boe\s+/i, 'LA BOE'], [/^ladot\s+/i, 'LADOT'], [/^caltrans\s+/i, 'Caltrans']
  ];
  function parse(raw, facet) {
    let query = raw.trim(), scope = facet;
    for (const [pattern, source] of sources) {
      if (pattern.test(query) && (!facet || facet === source)) {
        scope = source; query = query.replace(pattern, ''); break;
      }
    }
    query=query.replace(/^fig\.?\s+/i,'Figure ');
    query = query.replace(/^(?:section|sec\.?|drawing|dwg\.?)\s+(?=\w*\d)/i, '');
    return {query, scope};
  }
  const sheetQualifier = /^(.+?)[\s,;]+(sheet|page|p\.)\s*#?\s*(\d+)$/i;
  async function findSheet(query, scope) {
    const request = query.match(sheetQualifier);
    if (!request) return [];
    sheetPromise ||= json('search-sheets').catch(error => { sheetPromise = null; throw error; });
    const key = compact(request[1]), bySheet = request[2].toLowerCase() === 'sheet';
    // S501 is a shorthand for S-501, distinct from S-50.1.
    const sheetKey = value => value.toLowerCase().replace(/[\s-]/g,'');
    const drawingCode = /^(?:mpp\s*\d+\s+)?s[\s-]*\d+(?:\.\d+)*[a-z]?$/i.test(request[1]);
    const number = Number(request[3]);
    const hits = [], available = [];
    for (const doc of await sheetPromise) {
      if (window.SSSAgency && !window.SSSAgency.inScope(base+doc.route)) continue;
      if ((scope && scope !== doc.tag) || !doc.keys.some(alias => drawingCode ? sheetKey(alias)===sheetKey(request[1]) : compact(alias) === key)) continue;
      const index = bySheet ? number-1 : doc.sheets.findIndex(([,page]) => page === number);
      if (!doc.sheets[index]) {
        const note = bySheet ? 'Available sheets 1–'+doc.sheets.length : 'Page '+number+' is outside this drawing';
        available.push({tag:doc.tag, cls:'c', sheetMatch:true, missingSheet:true,
          label:doc.label+' · '+note, url:base+doc.route+'#'+doc.sheets[0][0]});
        continue;
      }
      const [anchor, page] = doc.sheets[index];
      hits.push({tag:doc.tag, cls:'c', sheetMatch:true, url:base+doc.route+'#'+anchor,
        label:doc.label+' · Sheet '+(index+1)+' of '+doc.sheets.length+' · p. '+page});
    }
    return hits.length ? hits : available;
  }
  async function direct(raw, facet = '', limit = 12, match = 'all', issuer = '') {
    let {query, scope} = parse(raw, facet);
    if (!query) return [];
    if (sheetQualifier.test(query)) {
      const sheets = await findSheet(query, scope);
      if (sheets.length) return sheets.filter(hit=>!issuer||window.SSSAgency.inScope(hit.url,issuer)).slice(0, limit);
    }
    const {records, withdrawn, synonyms, signIds} = await catalog();
    const sign = issuer !== 'ladot' && (!scope || scope === 'Signs') && signRequest(raw, query, signIds, match);
    if (sign?.missing) return [];
    const code = compact(query), phrase = clean(query);
    if (!code) return [];
    const id = sign?.id || designation(query);
    const retired=!issuer && !window.SSSAgency?.active && (!scope || ['Caltrans','Signs','CA MUTCD'].includes(scope)) ? withdrawn.get(sign?.withdrawalKey || id) : null;
    const words = phrase.split(' '), expanded = synonyms.get(phrase);
    const signCode=signIds.has(id)||/^[A-Z]{1,5}-?\d/.test(id);
    // Never collapse an unknown qualified code onto an unrelated sign. For
    // example R3-1(CA) cannot borrow R31(CA) or the federal R3-1 block.
    const partial = !sign && /^(?:[a-z]{1,5}\d+[a-z]?(?:-\d+[a-z]{0,2})?)(?:\s*\([^)]+\))*$/i.test(query);
    const qualified = partial && (/\(/.test(query) || id.endsWith('CA'));
    const natural = !/\d/.test(query) && !signCode, intentWords = natural ? taskWords(query) : [];
    const intent = natural ? taskKey(query) : '';
    // A block party is a street closure, even in the CAD-enabled library.
    const wantDrawing = /\b(?:dwgs?|cad|blocks?)\b/i.test(query.replace(/\bblock[ -]part(?:y|ies)\b/ig,''));
    const signPhrase = natural && (scope === 'Signs' || wantDrawing || /\bsigns?\b/i.test(query))
      ? intentWords.filter(w=>!['sign','cad','block','download'].includes(w)).join(' ') : '';
    const priority = {'CA MUTCD': 6, LADOT: 5, Caltrans: 5, 'LA BOE': 4};
    const hits = [];
    const byUrl = new Map();
    const pool=sign ? [...signIds.get(id), ...(sign.companion ? signIds.get(sign.companion) : [])] : records;
    for (const record of pool) {
      if (scope && scope !== record.tag) continue;
      if (record.url.startsWith(base+mppDrawing) && /^[a-z]{1,4}\d+-\d+[a-z]?$/i.test(query)
          && !record.exact.includes(id)) continue;
      if (partial && record.tag === 'Signs' && (qualified || !record.exact.some(k=>k.startsWith(id) || k.startsWith('CAD' + id)))) continue;
      const companion = !!sign?.companion && record.exact.includes(sign.companion);
      const exact=companion || record.exact.includes(id);
      if(retired&&!(exact&&record.tag==='Signs'&&record.url.includes('/signs/plan-')))continue;
      if(match==='exact' && !exact && designation(record.label)!==id)continue;
      if (!exact) indexTitle(record);
      const taskAlias=!exact && natural && intentWords.length>=2 && record.taskKeys.includes(intent);
      const drawing = !exact && !sign && !wantDrawing && record.drawing?.(query);
      let score;
      const faceMatch = signPhrase && record.face && (record.face === signPhrase || record.face.startsWith(signPhrase + ' '));
      if (exact) score = companion ? 144 : record.tag==='Signs' && signCode ? 155 : 135;
      else if (drawing >= 3) score = 128;
      else if (faceMatch) {
        score = record.face === signPhrase ? 130 : 104;
        if (wantDrawing === record.url.includes('/signs/cad/#block-')) score += 10;
      }
      else if (record.keys.includes(code)) score = 120;
      else if (taskAlias) score = 118;
      else if (record.names === phrase) score = 110;
      else if (record.names.includes(phrase)) score = 78;
      else if (drawing === 2 && words.length>=2 && record.rawKeys.some(k=>(' '+clean(k)+' ').includes(' '+phrase+' '))) score = 94;
      else if (drawing === 2) score = 61;
      else if (drawing === 1) score = 54;
      else if (words.every(w => record.words.some(term=>term===w || (w.length>=3 && term.startsWith(w))))) score = 55;
      else if (intentWords.length && intentWords.every(w=>record.taskWords.some(term=>term===w || (w.length>=3 && term.startsWith(w))))) score = 53;
      else if (expanded && record.hay.includes(expanded)) score = 43;
      else if (code.length >= 2 && /\d/.test(code) && record.keys.some(k => k.startsWith(code))) score = 38;
      else continue;
      if (window.sdsLibraryExcludes?.(record.url)) continue;
      if (window.SSSAgency && !window.SSSAgency.inScope(record.url)) continue;
      if (issuer && !window.SSSAgency.inScope(record.url,issuer)) continue;
      if (companion || sign?.drawing) {
        if (record.label.includes(' · CAD from issued artwork · ')) score += 8;
        // W13-1(15) and W13-1-15 are different published block names.
        if (record.label.split(' · ', 1)[0].toUpperCase() === sign.typed) score += 2;
      }
      // A curated comparison answers a task directly. Source/agency filters above still win.
      if (natural && (exact || taskAlias) && /\bcomparison\b/i.test(record.label)) score += 12;
      if (record.url.includes('/keywords/#')) score -= 10;
      if (record.url.includes('/topics/') && !/\d/.test(query)) score += 5;
      if (record.url.endsWith('/standard-plans/') && phrase === clean(record.url.split('/').at(-3))) score += 42;
      const hit = {signMatch:exact&&signCode&&record.tag==='Signs', exact, score: score+(priority[record.tag]||0), label:record.label, tag:record.tag, url:record.url, cls:'c'};
      hits.push(hit); byUrl.set(record.url,hit);
    }
    if (match !== 'exact' && !retired) {
      for (const item of taskTriggers.get(taskKey(query)) || []) {
        const fullUrl = base + item.url;
        if (window.sdsLibraryExcludes?.(fullUrl)) continue;
        if (window.SSSAgency && !window.SSSAgency.inScope(fullUrl)) continue;
        if (issuer && !window.SSSAgency.inScope(fullUrl, issuer)) continue;
        if (scope && scope !== item.tag) continue;
        const existing = byUrl.get(fullUrl);
        if (existing) {
          if (existing.score < item.score) Object.assign(existing, {score:item.score, label:item.label});
          continue;
        }
        hits.push({signMatch:false, exact:false, score: (item.score || 114) + (priority[item.tag] || 0), label:item.label, tag:item.tag, url:fullUrl, cls:'c'});
      }
    }
    if(retired)hits.unshift({...retired,score:200,exact:true});
    const ranked=hits.some(hit=>hit.signMatch)?hits.filter(hit=>hit.exact):hits;
    return ranked.sort((a,b) => b.score-a.score || a.label.length-b.label.length || a.label.localeCompare(b.label)).slice(0,limit);
  }
  function fullIndex() {
    return fullPromise ||= import(base+'/pagefind/pagefind.js').then(async api => {
      await api.options({baseUrl:base+'/'}); await api.init(); return api;
    }).catch(error => { fullPromise = null; throw error; });
  }
  async function full(raw, facet = '', issuer = '') {
    const {query, scope} = parse(raw, facet);
    if (!query) return [];
    const api = await fullIndex();
    const filters = {};
    if(scope) filters.source=scope;
    if(window.SSSAgency?.active || issuer) filters.agency=window.SSSAgency.active || issuer;
    const hits = await api.search(query,{filters});
    return hits.results;
  }
  function fullRow(d, pfScore = 0) {
    const sub = d.sub_results?.find(s => s.url && s.url.includes('#'));
    const text = new DOMParser().parseFromString(sub?.excerpt || d.excerpt || '', 'text/html').body.textContent || '';
    return {label: sub ? sub.title+' · '+d.meta.title : d.meta.title, url: sub?.url || d.url,
      tag: d.filters?.source?.[0] || 'Full text', excerpt: text, pfScore: Number(pfScore) || 0};
  }

  /* Browser-side semantic ranking (Transformers.js) + Pagefind score blending */
  const TRANSFORMERS_CDN = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.4.0/+esm';
  const BLEND_WINDOW = 40;
  let embeddingPromise, embedderPromise;
  const queryVecCache = new Map();
  function decodeInt8Base64(b64, dims) {
    const bin = atob(b64);
    const out = new Int8Array(dims);
    let sq = 0;
    for (let i = 0; i < dims && i < bin.length; i++) {
      const b = bin.charCodeAt(i);
      const v = b > 127 ? b - 256 : b;
      out[i] = v;
      sq += v * v;
    }
    return {vec: out, invNorm: sq > 0 ? 1 / Math.sqrt(sq) : 0};
  }
  function normalizeUrlKey(raw) {
    try {
      const u = new URL(raw, location.origin);
      const path = u.pathname.endsWith('/') ? u.pathname : u.pathname + '/';
      return {full: path + u.hash, page: path};
    } catch {
      const [p, h = ''] = String(raw || '').split('#');
      const path = p.endsWith('/') ? p : p + '/';
      return {full: path + (h ? '#' + h : ''), page: path};
    }
  }
  function semanticIndex() {
    return embeddingPromise ||= json('search-embeddings').then(payload => {
      const dims = Number(payload.dims) || 384;
      const sections = (payload.sections || []).map(row => {
        const {vec, invNorm} = decodeInt8Base64(row.v, dims);
        const url = base + row.u;
        const keys = normalizeUrlKey(url);
        const label = row.t === row.p ? row.p : row.t + ' · ' + row.p;
        return {url, fullKey: keys.full, pageKey: keys.page, label, heading: row.t,
          pageTitle: row.p, tag: row.s, excerpt: row.x || '', vec, invNorm};
      });
      return {model: payload.model, dtype: payload.dtype || 'q8', dims, sections};
    }).catch(error => { embeddingPromise = null; throw error; });
  }
  async function loadEmbedder(meta, onProgress) {
    if (!embedderPromise) {
      embedderPromise = (async () => {
        const loader = window.__sdsTransformersLoader || (() => import(TRANSFORMERS_CDN));
        const mod = await loader();
        if (mod.env) {
          mod.env.allowLocalModels = false;
          mod.env.useBrowserCache = true;
        }
        return mod.pipeline('feature-extraction', meta.model, {
          dtype: meta.dtype || 'q8',
          progress_callback: onProgress,
        });
      })().catch(error => { embedderPromise = null; throw error; });
    }
    return embedderPromise;
  }
  async function embedQuery(query, meta, onProgress) {
    const key = meta.model + '::' + query;
    if (queryVecCache.has(key)) return queryVecCache.get(key);
    const embedder = await loadEmbedder(meta, onProgress);
    const output = await embedder(query, {pooling: 'mean', normalize: true});
    const raw = output?.data || output;
    const vec = raw instanceof Float32Array ? raw : Float32Array.from(raw);
    if (queryVecCache.size >= 32) queryVecCache.delete(queryVecCache.keys().next().value);
    queryVecCache.set(key, vec);
    return vec;
  }
  async function semantic(raw, facet = '', issuer = '', options = {}) {
    const {query, scope} = parse(raw, facet);
    if (!query) return {hits: [], scoresByUrl: new Map(), scoresByPage: new Map()};
    const indexData = await semanticIndex();
    const qVec = await embedQuery(query, indexData, options.onProgress);
    const dims = indexData.dims, limit = options.limit ?? 60, minCos = options.minCos ?? 0.22;
    const scoresByUrl = new Map(), scoresByPage = new Map(), candidates = [];
    for (const sec of indexData.sections) {
      if (window.SSSAgency && !window.SSSAgency.inScope(sec.url)) continue;
      if (issuer && window.SSSAgency && !window.SSSAgency.inScope(sec.url, issuer)) continue;
      if (scope && scope !== sec.tag) continue;
      let dot = 0;
      const vec = sec.vec;
      for (let j = 0; j < dims; j++) dot += qVec[j] * vec[j];
      const cos = dot * sec.invNorm;
      const prevUrl = scoresByUrl.get(sec.fullKey);
      if (prevUrl === undefined || cos > prevUrl) scoresByUrl.set(sec.fullKey, cos);
      const prevPage = scoresByPage.get(sec.pageKey);
      if (prevPage === undefined || cos > prevPage) scoresByPage.set(sec.pageKey, cos);
      if (cos >= minCos) {
        candidates.push({url: sec.url, fullKey: sec.fullKey, pageKey: sec.pageKey,
          label: sec.label, tag: sec.tag, excerpt: sec.excerpt, semanticScore: cos});
      }
    }
    candidates.sort((a, b) => b.semanticScore - a.semanticScore || a.label.localeCompare(b.label));
    return {hits: candidates.slice(0, limit), scoresByUrl, scoresByPage, model: indexData.model};
  }
  function blendResults(pagefindItems, semanticData, options = {}) {
    const pfWeight = options.pfWeight ?? 0.55;
    const semWeight = options.semWeight ?? 0.45;
    const semFloor = options.semFloor ?? 0.15;
    const semCeil = options.semCeil ?? 0.80;
    const semanticOnlyMinCos = options.semanticOnlyMinCos ?? 0.30;
    const scoresByUrl = semanticData?.scoresByUrl || new Map();
    const scoresByPage = semanticData?.scoresByPage || new Map();
    const normSem = cos => cos > semFloor ? Math.min(1, (cos - semFloor) / (semCeil - semFloor)) : 0;
    let maxPf = 0;
    for (const item of pagefindItems) {
      const s = Number(item.pfScore) || 0;
      if (s > maxPf) maxPf = s;
    }
    const normPf = s => maxPf > 0 && s > 0 ? Math.min(1, s / maxPf) : 0;
    const byKey = new Map();
    const seenPagesFromPf = new Set();
    for (const item of pagefindItems) {
      const keys = normalizeUrlKey(item.url);
      const pfScore = Number(item.pfScore) || 0;
      const semCos = Math.max(scoresByUrl.get(keys.full) ?? 0, scoresByPage.get(keys.page) ?? 0);
      const pfNorm = normPf(pfScore);
      const semNorm = normSem(semCos);
      const blendedScore = pfWeight * pfNorm + semWeight * semNorm;
      seenPagesFromPf.add(keys.page);
      const existing = byKey.get(keys.full);
      if (!existing || blendedScore > existing.blendedScore) {
        byKey.set(keys.full, {...item, pfScore, semanticScore: semCos, pfNorm, semNorm, blendedScore,
          matchKind: semCos >= semFloor ? 'blended' : 'pagefind'});
      }
    }
    for (const hit of (semanticData?.hits || [])) {
      const keys = hit.fullKey ? {full: hit.fullKey, page: hit.pageKey} : normalizeUrlKey(hit.url);
      const semCos = Number(hit.semanticScore) || 0;
      const semNorm = normSem(semCos);
      const existing = byKey.get(keys.full);
      if (existing) {
        if (semCos > existing.semanticScore) {
          existing.semanticScore = semCos;
          existing.semNorm = semNorm;
          existing.blendedScore = pfWeight * existing.pfNorm + semWeight * semNorm;
          existing.matchKind = 'blended';
        }
        continue;
      }
      if (semCos < semanticOnlyMinCos) continue;
      // Avoid duplicating a page already matched by Pagefind unless this section has strong distinct relevance.
      if (seenPagesFromPf.has(keys.page) && semCos < semanticOnlyMinCos + 0.12) continue;
      byKey.set(keys.full, {
        url: hit.url, label: hit.label, tag: hit.tag, excerpt: hit.excerpt || '',
        pfScore: 0, semanticScore: semCos, pfNorm: 0, semNorm,
        blendedScore: semWeight * semNorm, matchKind: 'semantic',
      });
    }
    return [...byKey.values()].sort((a, b) =>
      b.blendedScore - a.blendedScore || b.semanticScore - a.semanticScore || b.pfScore - a.pfScore || a.label.localeCompare(b.label)
    );
  }

  window.SSSSearch = {drawingIndex, direct, full, fullRow, semantic, blendResults, urlFor, designation, signRequest};
  window.__openSiteSearch = q => {
    if (location.pathname === base+'/search/' && !q) { document.getElementById('standards-query')?.focus(); return; }
    location.assign(urlFor(q || ''));
  };
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault(); window.__openSiteSearch('');
    }
  });
  const form = document.getElementById('standards-search');
  if (!form) return;
  const input = form.elements.q, source = form.elements.source, results = document.getElementById('standards-results');
  const status = document.getElementById('standards-status'), more = document.getElementById('standards-more');
  const params = new URLSearchParams(location.search);
  input.value = params.get('q') || ''; source.value = params.get('source') || '';
  const issuer=form.elements.issuer;
  for(const [key,mode] of Object.entries(window.__agencyCatalog||{}).sort((a,b)=>a[1].name.localeCompare(b[1].name)))issuer.add(new Option(mode.name,key));
  issuer.value=window.SSSAgency?.active||params.get('issuer')||'';issuer.disabled=!!window.SSSAgency?.active;
  issuer.onchange=()=>{clearTimeout(timer);run();};
  const matching=form.elements.match, suggestions=document.getElementById('query-guesses');
  const clear=document.getElementById('standards-clear');
  matching.value=params.get('match')||'all';
  const vocabulary=['accessible parking','autocad tool palettes','build a custom palette','bus stop','bus boarding island','bicycle lane','bike lane width','lane width','bikeway design','California MUTCD','crosswalk','curb ramp','delineator','driveway','intersection','pavement marking','pedestrian refuge','protected intersection','traffic signal','transit signal priority','turn pocket','yield line'];
  const closeWord=(a,b)=>{let row=Array.from({length:b.length+1},(_,i)=>i);for(let i=1;i<=a.length;i++){let next=[i];for(let j=1;j<=b.length;j++)next[j]=Math.min(row[j]+1,next[j-1]+1,row[j-1]+Number(a[i-1]!==b[j-1]));row=next;}return row[b.length];};
  async function complete(){const q=clean(input.value);suggestions.replaceChildren();if(q.length<2)return;
    for(const term of vocabulary.filter(t=>t.includes(q)||closeWord(q,t)<=Math.min(2,Math.floor(q.length/3))).slice(0,7))suggestions.append(new Option(term,term));
    try {
      const {records}=await catalog();if(q!==clean(input.value))return;
      const labels=new Map(Array.from(suggestions.options, o=>[o.value,o.text]));
      const prefix=designation(input.value);
      for(const record of records){
        if(source.value && record.tag!==source.value)continue;
        const key=record.exact.findIndex(k=>k.startsWith(prefix));
        if(key<0 && !(record.names ??= clean(record.label)).startsWith(q))continue;
        if(window.sdsLibraryExcludes?.(record.url) || (issuer.value && !window.SSSAgency.inScope(record.url,issuer.value)))continue;
        // Selecting a suggestion must leave an executable lookup in the field.
        const value=key>=0 && record.tag==='Signs' ? record.rawKeys[key] : record.label;
        if(value.length<=105 && !labels.has(value))labels.set(value,record.label);
        if(labels.size===10)break;
      }
      suggestions.replaceChildren(...[...labels].map(([value,label])=>new Option(label,value)));
    }catch{} }
  input.addEventListener('input',complete);
  source.addEventListener('change',complete);
  issuer.addEventListener('change',complete);
  matching.addEventListener('change',()=>{clearTimeout(timer);run();});
  let generation = 0, timer, ready = [], pages = [], seen, index, fullUnavailable, directUnavailable, semanticMode = '';
  function showRows(rows) {
    for (const hit of rows) {
      const url = new URL(hit.url, location.href);
      if (window.SSSAgency?.active && !window.SSSAgency.inScope(url.href)) continue;
      if (window.sdsLibraryExcludes?.(url.href)) continue;
      if (seen.has(url.href)) continue;
      seen.add(url.href);
      const item = document.createElement('li'), a = document.createElement('a'), label = document.createElement('small');
      a.href = url.origin === location.origin ? url.pathname + url.search + url.hash : url.href;
      const drawing = hit.url.includes('/signs/cad/#block-');
      a.textContent = drawing ? hit.label.replace(' · CAD block · ',' · ').replace(' · CAD from issued artwork · ',' · ') : hit.label;
      label.textContent = drawing ? 'Sign DWG' : hit.tag;
      item.append(label, a);
      if (hit.excerpt) { const p = document.createElement('p'); p.textContent = hit.excerpt; item.append(p); }
      results.append(item);
    }
  }
  function renderStatus() {
    const suffix = semanticMode === 'blended'
      ? ' (Pagefind + semantic ranking).'
      : semanticMode === 'loading'
        ? ' · refining with semantic search…'
        : '.';
    status.textContent = seen.size
      ? seen.size+' result'+(seen.size===1?'':'s')+' shown'+suffix
      : semanticMode === 'loading'
        ? 'Searching with semantic ranking…'
        : 'No matches. Try another code, fewer words, or a different source.';
    if (fullUnavailable || directUnavailable) status.textContent += ' '+(fullUnavailable && directUnavailable ? 'Search indexes are unavailable.' : fullUnavailable ? 'Full-text results are unavailable.' : 'Code and title results are unavailable.')+' Submit again to retry.';
  }
  async function append(id) {
    more.disabled = true;
    showRows(ready.splice(0,15));
    if (!ready.length && index < pages.length) {
      const chunk = pages.slice(index,index+15); index += chunk.length;
      const batch = await Promise.allSettled(chunk.map(p => p.data().then(d => fullRow(d, p.score))));
      if (id !== generation) return;
      fullUnavailable ||= batch.some(row => row.status !== 'fulfilled');
      showRows(batch.filter(row=>row.status==='fulfilled').map(row=>row.value));
    }
    if (id !== generation) return;
    more.disabled = false; more.hidden = !ready.length && index >= pages.length;
    renderStatus();
  }
  function returnKey(){
    return JSON.stringify([input.value.trim(),source.value,issuer.value,matching.value,
      new URLSearchParams(location.search).get('area')||'']);
  }
  function rememberResult(event){
    const link=event.target.closest('a');
    if(!link||event.defaultPrevented||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
    const order=[...results.querySelectorAll('li a')].map(a=>a.href);
    if(!order.includes(link.href))return;
    // Only store order, never markup. Rebuild links under the current access and issuer rules.
    const searchReturn={key:returnKey(),count:order.length,href:link.href,order};
    history.replaceState({...history.state,searchReturn},'');
  }
  async function run(restore = null) {
    const id = ++generation, q = input.value.trim(), scope = source.value;
    const dest=new URL(location.href);
    for(const [key,value] of Object.entries({q,source:scope,issuer:issuer.disabled?'':issuer.value,match:matching.value==='all'?'':matching.value}))value?dest.searchParams.set(key,value):dest.searchParams.delete(key);
    if(restore?.key!==returnKey()||!Array.isArray(restore.order)||restore.count!==restore.order.length||
       !restore.order.includes(restore.href))restore=null;
    // Chromium may dispatch popstate after the initial script on history traversal.
    // Preserve this entry through both passes, clearing it on edits or a new submission.
    history.replaceState({...history.state,searchReturn:restore},'',dest);
    const resume=async()=>{
      if(!restore||id!==generation)return;
      while(id===generation&&(ready.length||index<pages.length)&&
        (seen.size<restore.count||(!seen.has(restore.href)&&seen.size<restore.count+BLEND_WINDOW)))await append(id);
      if(id!==generation)return;
      const rows=new Map([...results.querySelectorAll('li a')].map(a=>[a.href,a]));
      let next=results.firstElementChild;
      for(const href of restore.order){
        const row=rows.get(href)?.closest('li');
        if(!row)continue;
        if(row!==next)results.insertBefore(row,next);
        next=row.nextElementSibling;
      }
      const link=rows.get(restore.href);
      if(link){link.focus({preventScroll:true});link.scrollIntoView({block:'nearest',behavior:'instant'})}
    };
    results.replaceChildren(); more.hidden=true; seen=new Set(); index=0; ready=[]; pages=[]; semanticMode='';
    if(clear)clear.disabled=!(q||scope||(!issuer.disabled&&issuer.value)||matching.value!=='all');
    if (!q) { status.textContent='Enter a drawing number, section, or design question.'; return; }
    status.textContent='Searching…';
    const matches = direct(q,scope,250,matching.value,issuer.value);
    // Exact drawing and sign identifiers can resolve from the local catalog alone.
    const identifier=sheetQualifier.test(q)||/^(?:sign\s+)?[a-z]{1,5}\s*-?\d|\b(?:CAD|DWG|mph)\b|^speed limit \d+/i.test(q);
    const useFull = matching.value === 'all';
    const text = !useFull ? Promise.resolve([]) : identifier
      ? matches.then(hits => hits[0]?.sheetMatch||hits[0]?.signMatch||hits[0]?.tag==='Retired' ? [] : full(q,scope,issuer.value), () => full(q,scope,issuer.value))
      : full(q,scope,issuer.value);
    const shouldSemantic = useFull && !identifier;
    const semPromise = shouldSemantic ? semantic(q, scope, issuer.value).catch(() => null) : Promise.resolve(null);
    // Render catalog hits immediately, even on a slow or failed Pagefind request.
    const early = matches.then(hits => {
      if (id === generation && hits.length) {
        showRows(hits.slice(0,15));
        status.textContent = seen.size+' catalog result'+(seen.size===1?'':'s')+' shown';
      }
      return hits;
    });
    const [d,f] = await Promise.allSettled([early, text]);
    if (id !== generation) return;
    directUnavailable=d.status==='rejected'; fullUnavailable=f.status==='rejected';
    const directHits = d.value || [];
    const pagefindRaw = (directHits[0]?.tag==='Retired') ? [] : (f.value || []);
    ready = directHits.slice(15);
    pages = [...pagefindRaw];
    if (shouldSemantic && directHits[0]?.tag !== 'Retired') semanticMode = 'loading';
    if (ready.length) {
      more.disabled=false; more.hidden=false; renderStatus();
    } else await append(id);
    if(restore)await resume();
    if(id!==generation)return;
    if (shouldSemantic && directHits[0]?.tag !== 'Retired') {
      const semData = await semPromise;
      if (id !== generation) return;
      if (semData && (semData.hits.length || pagefindRaw.length)) {
        const pfTop = pagefindRaw.slice(0, BLEND_WINDOW);
        const resolved = await Promise.allSettled(pfTop.map(p => p.data().then(row => fullRow(row, p.score))));
        if (id !== generation) return;
        const pfRows = resolved.filter(r => r.status === 'fulfilled').map(r => r.value);
        const blended = blendResults(pfRows, semData);
        const shownTarget = Math.max(15, seen.size);
        results.replaceChildren();
        seen = new Set();
        ready = [...directHits, ...blended];
        pages = pagefindRaw.slice(pfTop.length);
        index = 0;
        semanticMode = 'blended';
        while (seen.size < shownTarget && (ready.length || index < pages.length) && id === generation) {
          await append(id);
        }
      } else {
        semanticMode = '';
        renderStatus();
      }
    }
    if(restore)await resume();
  }
  input.addEventListener('input', () => { generation++; clearTimeout(timer); more.hidden=true; timer=setTimeout(run,160); });
  source.addEventListener('change', () => {clearTimeout(timer); run();});
  form.addEventListener('submit', e => {e.preventDefault(); clearTimeout(timer); run();});
  clear?.addEventListener('click',()=>{
    clearTimeout(timer);input.value='';source.value='';issuer.value=window.SSSAgency?.active||'';matching.value='all';suggestions.replaceChildren();run();input.focus();
  });
  input.addEventListener('search',()=>{clearTimeout(timer);run();});
  window.addEventListener('popstate',event=>{
    const values=new URLSearchParams(location.search);input.value=values.get('q')||'';source.value=values.get('source')||'';
    issuer.value=window.SSSAgency?.active||values.get('issuer')||'';matching.value=values.get('match')||'all';clearTimeout(timer);complete();run(event.state?.searchReturn||history.state?.searchReturn);
  });
  more.addEventListener('click', () => append(generation));
  results.addEventListener('click',rememberResult,true);
  if (!input.value) input.focus({preventScroll:true});
  run(history.state?.searchReturn);
})();
