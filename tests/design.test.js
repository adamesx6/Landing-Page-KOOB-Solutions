const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const raiz = path.join(__dirname, '..');
const dis = path.join(raiz, 'docs', 'design');
const leer = (...p) => fs.readFileSync(path.join(dis, ...p), 'utf8');
const cargar = () => import(path.join(raiz, 'scripts', 'contraste.mjs'));

test('existen la guía, la paleta y los wireframes', () => {
  for (const f of ['guia-estilo.md', 'paleta.html', 'wireframes/index.html', 'wireframes/wire.css',
    'wireframes/hero.html', 'wireframes/servicios.html', 'wireframes/cotizador.html',
    'wireframes/contacto.html', 'wireframes/boton-whatsapp.html']) {
    assert.ok(fs.existsSync(path.join(dis, f)), f);
  }
});

test('la guía incluye los colores del logo y las secciones pedidas', () => {
  const g = leer('guia-estilo.md');
  for (const t of ['#02A59D', '#000000', '## 2. Paleta', 'Contrastes AA', '## 4. Tipografías',
    '## 5. Espaciados', '## 6. Radios y sombras', '## 7. Botones y estados', 'Montserrat', 'Open Sans']) {
    assert.ok(g.includes(t), t);
  }
  const hexes = g.match(/#[0-9A-Fa-f]{6}\b/g);
  assert.ok(hexes.length >= 15);
});

test('todos los contrastes declarados son correctos y de al menos 4.5:1', async () => {
  const { comprobar } = await cargar();
  const { parejas, errores } = comprobar(leer('guia-estilo.md'));
  assert.ok(parejas.length >= 15, `solo ${parejas.length} parejas`);
  assert.deepStrictEqual(errores, []);
});

test('el verificador de contraste detecta fallos (turquesa del logo sobre blanco)', async () => {
  const { comprobar, contraste } = await cargar();
  assert.ok(contraste('#000000', '#ffffff') > 20.9);
  const { errores } = comprobar('| x | #02A59D | #FFFFFF | 3.06:1 | texto |');
  assert.ok(errores.some((e) => e.includes('< 4.5')));
  const { errores: e2 } = comprobar('| x | #0B1F1E | #FFFFFF | 9.00:1 | texto |');
  assert.ok(e2.some((e) => e.includes('declarado')));
});

test('cada color hex de la guía aparece en las variables CSS o en una pareja', () => {
  const g = leer('guia-estilo.md');
  const css = g.slice(g.indexOf('## 9. Variables CSS'));
  for (const hex of ['#02a59d', '#00746e', '#005a55', '#e3f5f3', '#f4fbfa', '#0b1f1e', '#25d366']) {
    assert.ok(css.includes(hex), hex);
  }
});

test('wireframes: hero, servicios, contacto y botón con el contenido pedido', () => {
  const w = (f) => leer('wireframes', f);
  const hero = w('hero.html');
  assert.ok(hero.includes('Software Factory') && hero.includes('Software a la medida'));
  assert.ok(w('servicios.html').includes('Qué hacemos'));
  const c = w('contacto.html');
  assert.ok(c.includes('829-781-7899') && c.includes('@koobsol'));
  assert.ok(w('boton-whatsapp.html').includes('wa.me/18297817899'));
  for (const f of ['hero', 'servicios', 'contacto', 'boton-whatsapp', 'cotizador']) {
    const h = w(`${f}.html`);
    assert.ok(h.includes('Móvil 375 px') && h.includes('Escritorio 1280 px'), `${f}: móvil y escritorio`);
  }
});

test('wireframe del cotizador: pasos, progreso, consentimiento y estados', () => {
  const h = leer('wireframes', 'cotizador.html');
  for (let n = 1; n <= 5; n++) assert.ok(h.includes(`Paso ${n} de 5`), `paso ${n}`);
  for (const t of ['role="progressbar"', 'Acepto que KOOB me escriba por WhatsApp', 'Enviando…',
    'Estado: éxito', 'Continuar por WhatsApp', 'Estado: error de envío', 'errores de validación',
    'estado vacío', 'honeypot']) {
    assert.ok(h.includes(t), t);
  }
  // cada estado aparece una vez en móvil y otra en escritorio
  assert.strictEqual(h.split('Móvil 375 px').length - 1, h.split('Escritorio 1280 px').length - 1);
});

test('el cotizador generado está al día con su generador', () => {
  const { execFileSync } = require('node:child_process');
  const antes = leer('wireframes', 'cotizador.html');
  execFileSync(process.execPath, [path.join(raiz, 'scripts', 'generar-cotizador.mjs')], { stdio: 'pipe' });
  assert.strictEqual(leer('wireframes', 'cotizador.html'), antes);
});
