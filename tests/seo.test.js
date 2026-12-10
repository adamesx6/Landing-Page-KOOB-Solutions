const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
const etiquetas = (nombre) => html.match(new RegExp(`<${nombre}\\b[^>]*>`, 'gi')) || [];
const atributo = (tag, nombre) => {
  const m = tag.match(new RegExp(`\\s${nombre}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'));
  return m ? (m[2] !== undefined ? m[2] : m[3]) : null;
};

test('todas las <img> tienen alt no vacío', () => {
  const imgs = etiquetas('img');
  assert.ok(imgs.length > 0);
  for (const img of imgs) {
    const alt = atributo(img, 'alt');
    assert.ok(alt && alt.trim() !== '', `img sin alt: ${img}`);
  }
});

test('las imágenes fuera de la primera pantalla usan loading="lazy"', () => {
  const primeraPantalla = ['assets/img/LOGO.png', 'assets/img/intro-img.svg'];
  for (const img of etiquetas('img')) {
    const src = atributo(img, 'src');
    if (primeraPantalla.includes(src)) {
      assert.notStrictEqual(atributo(img, 'loading'), 'lazy', `no debe ser lazy: ${src}`);
    } else {
      assert.strictEqual(atributo(img, 'loading'), 'lazy', `falta lazy: ${src}`);
    }
  }
});

test('no hay href con http:// y el enlace de LinkedIn es correcto', () => {
  assert.ok(!/href\s*=\s*["']http:\/\//i.test(html));
  assert.ok(!html.includes('target="_blank"s'));
  const enlaces = etiquetas('a').filter((a) => (atributo(a, 'href') || '').includes('linkedin.com'));
  assert.ok(enlaces.length > 0);
  for (const linkedin of enlaces) {
    assert.strictEqual(atributo(linkedin, 'target'), '_blank');
    const rel = (atributo(linkedin, 'rel') || '').split(/\s+/);
    assert.ok(rel.includes('noopener') && rel.includes('noreferrer'), linkedin);
  }
});

test('ETA y MAWA enlazan por https', () => {
  assert.ok(html.includes('href="https://eta.koobsolutions.com/"'));
  assert.ok(html.includes('href="https://mawa.koobsolutions.com/"'));
});

test('meta description, título, Open Graph y Twitter card', () => {
  const metas = etiquetas('meta');
  const valor = (clave, nombre) => {
    const m = metas.find((t) => atributo(t, clave) === nombre);
    return m ? atributo(m, 'content') : null;
  };
  assert.ok(/<title>[^<]+<\/title>/.test(html));
  assert.ok(valor('name', 'description'));
  for (const p of ['og:title', 'og:description', 'og:image', 'og:url', 'og:type']) {
    assert.ok(valor('property', p), `falta ${p}`);
  }
  assert.match(valor('property', 'og:image'), /^https:\/\//);
  assert.ok(valor('name', 'twitter:card'));
  assert.ok(valor('name', 'twitter:image'));
});

test('sitemap.xml y robots.txt existen y son coherentes', () => {
  const sitemap = fs.readFileSync(path.join(RAIZ, 'sitemap.xml'), 'utf8');
  const robots = fs.readFileSync(path.join(RAIZ, 'robots.txt'), 'utf8');
  assert.match(sitemap, /<urlset[^>]*sitemaps\.org/);
  const loc = sitemap.match(/<loc>(https:\/\/[^<]+)<\/loc>/);
  assert.ok(loc);
  assert.match(robots, /^User-agent:\s*\*/m);
  const url = robots.match(/^Sitemap:\s*(\S+)/m);
  assert.ok(url);
  assert.strictEqual(url[1], new URL('sitemap.xml', loc[1]).href);
});

test('apple-touch-icon existe, es un PNG de 180x180 y index.html lo referencia', () => {
  const link = etiquetas('link').find((l) => atributo(l, 'rel') === 'apple-touch-icon');
  assert.ok(link);
  const png = fs.readFileSync(path.join(RAIZ, atributo(link, 'href')));
  assert.strictEqual(png.subarray(1, 4).toString(), 'PNG');
  assert.strictEqual(png.readUInt32BE(16), 180);
  assert.strictEqual(png.readUInt32BE(20), 180);
});

test('.gitignore ignora .DS_Store y no hay .DS_Store versionados', () => {
  const gi = fs.readFileSync(path.join(RAIZ, '.gitignore'), 'utf8').split(/\r?\n/);
  assert.ok(gi.includes('.DS_Store'));
  const versionados = execFileSync('git', ['ls-files'], { cwd: RAIZ, encoding: 'utf8' })
    .split('\n').filter((f) => f.includes('.DS_Store'));
  assert.deepStrictEqual(versionados, []);
});
