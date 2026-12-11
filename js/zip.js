import { tr } from './i18n.js';
// ZIP mínimo: escritura sin compresión (las fotos JPEG ya vienen comprimidas) y lectura con stored/deflate.
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(u8) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function dos(date) {
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    day: ((Math.max(1980, date.getFullYear()) - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}
const enc = new TextEncoder();

export class ZipWriter {
  constructor() { this.parts = []; this.central = []; this.offset = 0; this.count = 0; this.names = new Set(); }
  async add(name, data, date = new Date()) {
    let base = name, i = 1;
    while (this.names.has(name)) { const dot = base.lastIndexOf('.'); name = dot > 0 ? `${base.slice(0, dot)}_${++i}${base.slice(dot)}` : `${base}_${++i}`; }
    this.names.add(name);
    const blob = data instanceof Blob ? data : new Blob([typeof data === 'string' ? enc.encode(data) : data]);
    const u8 = new Uint8Array(await blob.arrayBuffer());
    const crc = crc32(u8), size = u8.length, nm = enc.encode(name), { time, day } = dos(date);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, time, true); lh.setUint16(12, day, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, size, true); lh.setUint32(22, size, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    this.parts.push(lh.buffer, nm, blob);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, 0, true); ch.setUint16(12, time, true); ch.setUint16(14, day, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, size, true); ch.setUint32(24, size, true); ch.setUint16(28, nm.length, true);
    ch.setUint32(42, this.offset, true);
    this.central.push(ch.buffer, nm);
    this.offset += 30 + nm.length + size;
    this.count++;
    return name;
  }
  finish() {
    const cdSize = this.central.reduce((s, p) => s + (p.byteLength ?? p.length), 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, this.count, true); end.setUint16(10, this.count, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, this.offset, true);
    return new Blob([...this.parts, ...this.central, end.buffer], { type: 'application/zip' });
  }
}

export async function readZip(blob) {
  const tailLen = Math.min(blob.size, 65557);
  const tail = new DataView(await blob.slice(blob.size - tailLen).arrayBuffer());
  let i = tailLen - 22;
  while (i >= 0 && tail.getUint32(i, true) !== 0x06054b50) i--;
  if (i < 0) throw new Error(tr('El archivo no es un ZIP válido'));
  let count = tail.getUint16(i + 10, true), cdSize = tail.getUint32(i + 12, true), cdOff = tail.getUint32(i + 16, true);
  // ZIP64 (más de 65 535 archivos o más de 4 GB): los valores reales están en el registro ZIP64.
  if ((count === 0xFFFF || cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF) && i >= 20 && tail.getUint32(i - 20, true) === 0x07064b50) {
    const recOff = Number(tail.getBigUint64(i - 20 + 8, true));
    const z64 = new DataView(await blob.slice(recOff, recOff + 56).arrayBuffer());
    if (z64.getUint32(0, true) !== 0x06064b50) throw new Error(tr('Registro ZIP64 dañado'));
    count = Number(z64.getBigUint64(32, true)); cdSize = Number(z64.getBigUint64(40, true)); cdOff = Number(z64.getBigUint64(48, true));
  }
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const entries = new Map();
  let p = 0;
  for (let k = 0; k < count; k++) {
    if (cd.getUint32(p, true) !== 0x02014b50) throw new Error(tr('Directorio ZIP dañado'));
    const method = cd.getUint16(p + 10, true);
    let csize = cd.getUint32(p + 20, true), usize = cd.getUint32(p + 24, true);
    const nlen = cd.getUint16(p + 28, true), xlen = cd.getUint16(p + 30, true), clen = cd.getUint16(p + 32, true);
    let loff = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));
    if (csize === 0xFFFFFFFF || usize === 0xFFFFFFFF || loff === 0xFFFFFFFF) {
      // Campo extra ZIP64 (id 0x0001): trae, en orden, solo los valores que no cupieron en 32 bits.
      let x = p + 46 + nlen;
      const end = x + xlen;
      while (x + 4 <= end) {
        const id = cd.getUint16(x, true), len = cd.getUint16(x + 2, true);
        if (id === 0x0001) {
          let q = x + 4;
          if (usize === 0xFFFFFFFF) { usize = Number(cd.getBigUint64(q, true)); q += 8; }
          if (csize === 0xFFFFFFFF) { csize = Number(cd.getBigUint64(q, true)); q += 8; }
          if (loff === 0xFFFFFFFF) { loff = Number(cd.getBigUint64(q, true)); }
          break;
        }
        x += 4 + len;
      }
    }
    entries.set(name, { method, csize, loff });
    p += 46 + nlen + xlen + clen;
  }
  async function entryBlob(name, type = '') {
    const e = entries.get(name);
    if (!e) return null;
    const lh = new DataView(await blob.slice(e.loff, e.loff + 30).arrayBuffer());
    const start = e.loff + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const raw = blob.slice(start, start + e.csize);
    if (e.method === 0) return new Blob([raw], { type });
    if (e.method === 8) {
      const out = await new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      return new Blob([out], { type });
    }
    throw new Error(tr('Compresión ZIP no soportada en ') + name);
  }
  return {
    names: [...entries.keys()],
    blob: entryBlob,
    async text(name) { const b = await entryBlob(name); return b ? b.text() : null; },
  };
}
