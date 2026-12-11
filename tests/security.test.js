// T7: comprobaciones de seguridad estáticas del sitio y del proxy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

function jsFiles(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...jsFiles(full));
    else if (/\.(js|mjs|cjs)$/.test(e.name)) out.push(full);
  }
  return out;
}

test('no hay innerHTML/outerHTML/insertAdjacentHTML/document.write/eval en assets/js ni worker', () => {
  const files = [
    ...jsFiles(path.join(root, 'assets/js')),
    ...jsFiles(path.join(root, 'worker/src')),
    path.join(root, 'worker/index.js'),
  ];
  assert.ok(files.length > 5);
  const prohibido = /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|document\.write(ln)?\s*\(|\beval\s*\(|new Function\s*\(/;
  for (const f of files) {
    // Se ignoran comentarios: solo importa el código.
    const code = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.doesNotMatch(code, prohibido, `${path.relative(root, f)} usa una API de HTML/ejecución dinámica`);
  }
});

test('el script de EmailJS usa versión exacta y crossorigin', () => {
  const tag = read('index.html').match(/<script[^>]*emailjs[^>]*>/i);
  assert.ok(tag, 'falta el script de EmailJS');
  assert.match(tag[0], /@emailjs\/browser@\d+\.\d+\.\d+\//, 'versión exacta (no @3)');
  assert.match(tag[0], /crossorigin="anonymous"/);
});

// Pendiente: el hash SRI requiere descargar el archivo del CDN (scripts/sri-emailjs.mjs --write).
test('el script de EmailJS tiene integrity sha384', { todo: 'calcular con scripts/sri-emailjs.mjs --write' }, () => {
  const tag = read('index.html').match(/<script[^>]*emailjs[^>]*>/i)[0];
  assert.match(tag, /integrity="sha384-[A-Za-z0-9+/=]{64}"/);
});

test('CSP y referrer por meta con lo que usa la web', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="referrer" content="strict-origin-when-cross-origin">/);
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(csp, 'falta la CSP');
  const policy = csp[1];
  assert.match(policy, /default-src 'self'/);
  assert.match(policy, /script-src 'self' https:\/\/cdn\.jsdelivr\.net(;|$)/);
  assert.doesNotMatch(policy.match(/script-src[^;]*/)[0], /unsafe-inline|unsafe-eval/);
  assert.match(policy, /connect-src[^;]*https:\/\/api\.emailjs\.com/);
  assert.match(policy, /style-src[^;]*https:\/\/fonts\.googleapis\.com/);
  assert.match(policy, /font-src[^;]*https:\/\/fonts\.gstatic\.com/);
  assert.match(policy, /object-src 'none'/);
  assert.match(policy, /base-uri 'self'/);
});

test('no hay scripts en línea ni manejadores on* en index.html', () => {
  const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
  assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+\s*=\s*["']/i);
});

test('no hay claves de Sidobe en el repositorio versionado', () => {
  const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
    .split('\n')
    .filter((f) => /\.(js|mjs|cjs|html|toml|json|md)$/.test(f) && !f.includes('vendor/'));
  for (const f of tracked) {
    assert.doesNotMatch(read(f), /X-Secret-Key['"]?\s*[:=]\s*['"][A-Za-z0-9_-]{16,}/, `${f}: posible clave`);
  }
  assert.doesNotMatch(read('worker/wrangler.toml'), /^\s*SIDOBE_SECRET_KEY\s*=/m);
});

test('docs/seguridad.md existe y recoge hallazgos y tareas del usuario', () => {
  const md = read('docs/seguridad.md');
  for (const t of [/Hallazgos/, /Correcciones/, /pendientes/i, /dominio permitido/i, /rotar/i, /integrity/i]) {
    assert.match(md, t);
  }
});
