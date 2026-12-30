// CA MUTCD 2026, Tables 6B-2 through 6B-4 and 6K-101(CA), and Section 4I.06.
(() => {
  const bufferFeet = [115, 155, 200, 250, 305, 360, 425, 495, 570, 645, 730, 820];
  const conflictFeet = [10, 12, 15, 17, 20, 22, 25, 25, 25, 25, 25, 25];

  function levelRoadSightDistance(speed) {
    const index = (speed - 20) / 5;
    return Number.isInteger(index) && index >= 0 && index < bufferFeet.length ? bufferFeet[index] : null;
  }

  function rampRun(rise, slope) {
    if (![rise,slope].every(Number.isFinite) || rise <= 0 || slope <= 0) return null;
    return (rise / 12) / (slope / 100);
  }

  function workZone(speed, width) {
    const row = (speed - 20) / 5;
    if (!Number.isInteger(row) || row < 0 || row >= bufferFeet.length || !Number.isFinite(width) || width <= 0) return null;
    const length = speed <= 40 ? width * speed * speed / 60 : width * speed;
    return {
      merge: Math.ceil(length), shift: Math.ceil(length / 2), shoulder: Math.ceil(length / 3),
      buffer: levelRoadSightDistance(speed), taper: Math.min(speed, 50), tangent: Math.min(2 * speed, 100),
      conflict: conflictFeet[row], specialSpacing: 20,
    };
  }

  function pedestrian(distance, requestedWalk, speed, buffer, offset) {
    if (![distance, requestedWalk, speed, buffer, offset].every(Number.isFinite) ||
        distance <= 0 || !Number.isInteger(requestedWalk) || requestedWalk < 4 ||
        speed <= 0 || speed > 3.5 || !Number.isInteger(buffer) || buffer < 2 || offset < 0) return null;
    const clearance = Math.max(buffer, Math.ceil(distance / speed));
    const totalMinimum = Math.ceil((offset + distance) / 3);
    const walk = Math.max(requestedWalk, totalMinimum - clearance);
    return { walk, change: clearance - buffer, buffer, clearance, totalMinimum, total: walk + clearance };
  }

  // OTTCH 2026, printed p. 15, Table 2-3. Columns are length and cone count.
  // Each of 10, 11 and 12 ft has a merge and a shift. The last pair is a 10 ft shoulder.
  const orTable = [[20,70,5,35,3,75,5,40,3,80,5,40,3,25,3],[25,105,6,55,3,115,6,60,4,125,6,65,4,35,3],[30,150,6,75,4,165,7,85,4,180,7,90,4,50,3],[35,205,7,105,4,225,8,115,5,245,8,125,5,70,4],[40,270,8,135,5,295,9,150,5,320,9,160,5,90,4],[45,450,11,225,6,495,12,250,7,540,13,270,7,150,6],[50,500,11,250,6,550,12,275,7,600,13,300,7,170,6],[55,550,11,275,6,605,12,305,7,660,13,330,7,185,6],[60,600,11,300,6,660,12,330,7,720,13,360,7,200,6],[65,650,11,325,6,715,12,370,7,780,13,390,7,220,7],[70,700,11,350,6,770,12,385,7,840,13,420,7,235,7]];
  function regionalTaper(area, issuer, date, method, inputs) {
    if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)) || new Date(date).toISOString().slice(0,10)!==date || !inputs.every(Number.isFinite)) return null;
    const [speed, width, days] = inputs;
    if (area === 'WA' && issuer === 'WSDOT' && date >= '2026-01-06' && method === 'WSDOT TC102' &&
        inputs.length === 3 && days>0 && days<=7 && [8,10].includes(width)) {
      // Preliminary TC102, sheet 1, unchanged speed. Date screens out requests before the plot.
      const row = [[45,120,160],[50,160,200],[55,160,200],[60,160,200],[65,200,240],[70,200,240],[75,200,280]]
        .find(r=>r[0]===speed);
      if (!row) return null;
      return {taperFeet:row[width===8?1:2],scope:'TC102 · sheet 1 · dated January 6, 2026. Typical plan only. Confirm current adoption, bicycle access and agency acceptance.'};
    }
    if (area === 'OR' && issuer === 'ODOT' && date >= '2026-01-01' && inputs.length === 3 &&
        ['Oregon merge', 'Oregon shift', 'Oregon shoulder'].includes(method)) {
      const row = orTable.find(r=>r[0]===speed);
      const shoulder = method === 'Oregon shoulder';
      if (!row || !(days>0 && days<=3) || !(shoulder ? width===10 : [10,11,12].includes(width))) return null;
      const column = shoulder ? 13 : 1 + (width-10)*4 + (method==='Oregon shift'?2:0);
      return {minimumFeet:row[column], cones:row[column+1],
        scope:'OTTCH 2026 · Table 2-3 · printed p. 15. For short, uncomplicated Oregon public road work only. Monitor traffic and extend if needed.'};
    }
    if (area === 'FL' && ['FDOT District 5','FDOT District 7'].includes(issuer) &&
        date >= '2026-07-01' && date <= '2027-06-30' && inputs.length === 2 &&
        ['Florida merge','Florida shift','Florida shoulder'].includes(method)) {
      if (![4,5,8,10,12].includes(width) || ![25,30,35,40,45,50,55,60,65,70].includes(speed)) return null;
      const full = speed<=40 ? width*speed*speed/60 : width*speed;
      const ratio = method==='Florida merge'?1:method==='Florida shift'?2:3;
      return {formulaFeet:full/ratio, wholeFeetUp:Math.ceil(full/ratio),scope:'FDOT FY 2026–27 · 102 Series Table 2. Work zone speed. Whole-foot value rounded up from formula. Check Table 2 examples. Check project exceptions.'};
    }
    return null;
  }

  globalThis.SSSCalculations = { workZone, regionalTaper, pedestrian, levelRoadSightDistance, rampRun };
})();
