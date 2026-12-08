#!/usr/bin/env node
// Comprueba los contrastes WCAG de docs/design/guia-estilo.md.
// Lee las filas de la tabla "Parejas texto/fondo" con formato:
//   | Nombre | #texto | #fondo | 12.34:1 | ... |
// y verifica que cada ratio calculado sea >= 4.5 y coincida con el declarado (±0.01).
// Uso: node scripts/contraste.mjs [ruta.md]   Salida 0 = correcto, 1 = fallos.
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const GUIA = join(RAIZ, 'docs/design/guia-estilo.md');

export function luminancia(hex) {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contraste(a, b) {
  const x = luminancia(a), y = luminancia(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

export function leerParejas(md) {
  const re = /^\|[^|\n]*\|\s*`?(#[0-9a-fA-F]{6})`?\s*\|\s*`?(#[0-9a-fA-F]{6})`?\s*\|\s*(\d+(?:\.\d+)?):1\s*\|/gm;
  return [...md.matchAll(re)].map((m) => ({ texto: m[1], fondo: m[2], declarado: Number(m[3]) }));
}

export function comprobar(md) {
  const errores = [];
  const parejas = leerParejas(md);
  for (const p of parejas) {
    const real = contraste(p.texto, p.fondo);
    if (real < 4.5) errores.push(`${p.texto} sobre ${p.fondo}: ${real.toFixed(2)}:1 < 4.5`);
    if (Math.abs(real - p.declarado) > 0.011) {
      errores.push(`${p.texto} sobre ${p.fondo}: declarado ${p.declarado}:1, real ${real.toFixed(2)}:1`);
    }
  }
  return { parejas, errores };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { parejas, errores } = comprobar(readFileSync(process.argv[2] ?? GUIA, 'utf8'));
  if (!parejas.length) errores.push('no se encontró ninguna pareja de contraste');
  for (const p of parejas) console.log(`${p.texto} / ${p.fondo}: ${contraste(p.texto, p.fondo).toFixed(2)}:1`);
  if (errores.length) {
    console.error(errores.map((e) => 'ERROR ' + e).join('\n'));
    process.exit(1);
  }
  console.log(`OK: ${parejas.length} parejas con contraste AA`);
}
