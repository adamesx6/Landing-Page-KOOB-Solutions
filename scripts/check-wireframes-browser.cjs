#!/usr/bin/env node
// Abre cada wireframe HTML en Chromium (Playwright) y falla si hay errores de consola,
// errores de página, peticiones fallidas o desplazamiento horizontal a 375 px (solo páginas sin marcos fijos).
// No forma parte de `npm run ci` (requiere Playwright 1.65.2 y Chromium ya instalados).
// Uso: node scripts/check-wireframes-browser.cjs
const path = require('node:path');
const fs = require('node:fs');
const { chromium } = require('playwright');

const dir = path.join(__dirname, '..', 'docs', 'design', 'wireframes');
const paginas = [...fs.readdirSync(dir).filter((f) => f.endsWith('.html')),
  '../paleta.html'];

(async () => {
  const browser = await chromium.launch();
  let fallos = 0;
  for (const p of paginas) {
    const page = await browser.newPage({ viewport: { width: 375, height: 800 } });
    const errores = [];
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) errores.push(`consola ${m.type()}: ${m.text()}`); });
    page.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
    page.on('requestfailed', (r) => errores.push(`petición fallida: ${r.url()}`));
    await page.goto('file://' + path.join(dir, p));
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    if (ancho > 375) errores.push(`desplazamiento horizontal a 375 px (${ancho} px)`);
    console.log(errores.length ? 'FALLO' : 'OK   ', p, errores.join(' | '));
    fallos += errores.length;
    await page.close();
  }
  await browser.close();
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
