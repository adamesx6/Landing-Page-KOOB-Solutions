#!/usr/bin/env node
// Extrae los colores dominantes de un PNG (sin dependencias).
// Uso: node scripts/extraer-paleta.mjs assets/img/LOGO.png
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const b = readFileSync(process.argv[2] ?? 'assets/img/LOGO.png');
let o = 8, w, h, ct, bd;
const idat = [];
while (o < b.length) {
  const len = b.readUInt32BE(o);
  const t = b.toString('latin1', o + 4, o + 8);
  const d = b.subarray(o + 8, o + 8 + len);
  if (t === 'IHDR') {
    w = d.readUInt32BE(0); h = d.readUInt32BE(4); bd = d[8]; ct = d[9];
    if (d[12]) throw new Error('entrelazado no soportado');
  }
  if (t === 'IDAT') idat.push(d);
  o += 12 + len;
}
if (bd !== 8 || ![2, 6].includes(ct)) throw new Error('solo RGB/RGBA de 8 bits');
const bpp = ct === 6 ? 4 : 3;
const st = w * bpp;
const raw = inflateSync(Buffer.concat(idat));
const px = Buffer.alloc(h * st);
for (let y = 0; y < h; y++) {
  const f = raw[y * (st + 1)];
  for (let x = 0; x < st; x++) {
    const v = raw[y * (st + 1) + 1 + x];
    const a = x >= bpp ? px[y * st + x - bpp] : 0;
    const u = y ? px[(y - 1) * st + x] : 0;
    const c = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0;
    const p = a + u - c;
    const pa = Math.abs(p - a), pb = Math.abs(p - u), pc = Math.abs(p - c);
    const paeth = pa <= pb && pa <= pc ? a : pb <= pc ? u : c;
    px[y * st + x] = (v + [0, a, u, (a + u) >> 1, paeth][f]) & 255;
  }
}
const cnt = new Map();
for (let i = 0; i < w * h; i++) {
  if (bpp === 4 && px[i * bpp + 3] < 250) continue;
  const k = px[i * bpp] * 65536 + px[i * bpp + 1] * 256 + px[i * bpp + 2];
  cnt.set(k, (cnt.get(k) ?? 0) + 1);
}
for (const [k, n] of [...cnt].sort((x, y) => y[1] - x[1]).slice(0, 6)) {
  console.log('#' + k.toString(16).padStart(6, '0'), n);
}
