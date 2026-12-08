// SPDX-License-Identifier: GPL-3.0-or-later
// Minimal ZIP writer (stored, no compression) for a small set of drawing files.

const TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** files: [{name, bytes: Uint8Array}] -> Uint8Array. Names are plain ASCII file names. */
export function zipStore(files, date = new Date()) {
  if (!Array.isArray(files) || !files.length || files.length > 64) throw Error('A ZIP needs 1 to 64 files.');
  const seen = new Set(), entries = [];
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  let offset = 0;
  for (const file of files) {
    const name = String(file.name || '');
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(name) || seen.has(name.toLowerCase())) throw Error('Invalid or duplicate ZIP file name: ' + name + '.');
    if (!(file.bytes instanceof Uint8Array)) throw Error('ZIP content must be bytes.');
    seen.add(name.toLowerCase());
    const nameBytes = new TextEncoder().encode(name), crc = crc32(file.bytes), size = file.bytes.length;
    const local = new Uint8Array(30 + nameBytes.length), lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034B50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, time, true); lv.setUint16(12, day, true); lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true); lv.setUint32(22, size, true); lv.setUint16(26, nameBytes.length, true); lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    const central = new Uint8Array(46 + nameBytes.length), cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014B50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, time, true); cv.setUint16(14, day, true); cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true); cv.setUint32(24, size, true); cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    entries.push({local, central, bytes: file.bytes});
    offset += local.length + size;
  }
  const centralSize = entries.reduce((sum, e) => sum + e.central.length, 0);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const e of entries) { out.set(e.local, at); at += e.local.length; out.set(e.bytes, at); at += e.bytes.length; }
  for (const e of entries) { out.set(e.central, at); at += e.central.length; }
  const end = new DataView(out.buffer, at);
  end.setUint32(0, 0x06054B50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true);
  return out;
}
