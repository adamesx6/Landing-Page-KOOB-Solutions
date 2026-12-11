// Pruebas de la lógica del cotizador (assets/js/quote.js) sin navegador. Datos simulados.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const q = require(path.join(RAIZ, 'assets', 'js', 'quote.js'));

test('normalizePhone: acepta formatos válidos y rechaza el resto', () => {
  assert.strictEqual(q.normalizePhone('829-781-7899'), '+18297817899');
  assert.strictEqual(q.normalizePhone('(829) 781 7899'), '+18297817899');
  assert.strictEqual(q.normalizePhone('18297817899'), '+18297817899');
  assert.strictEqual(q.normalizePhone('+18297817899'), '+18297817899');
  for (const malo of ['', '829-78', 'abc', '+0123', '12345678901234567890']) {
    assert.strictEqual(q.normalizePhone(malo), '', malo);
  }
});

test('validateStep: pasos de elección y de datos', () => {
  for (const [paso, campo] of [[1, 'tipo'], [2, 'alcance'], [3, 'plazo'], [4, 'presupuesto']]) {
    assert.ok(q.validateStep(paso, {})[campo]);
    assert.deepStrictEqual(q.validateStep(paso, { [campo]: 'x' }), {});
  }
  const malos = q.validateStep(5, { nombre: '', telefono: '829-78', correo: 'no', consent: false });
  assert.deepStrictEqual(Object.keys(malos).sort(), ['consentimiento', 'correo', 'nombre', 'telefono']);
  assert.deepStrictEqual(q.validateStep(5, { nombre: 'Ana', telefono: '829-781-7899', correo: 'a@b.co', consent: true }), {});
});

test('buildSummary y whatsappUrl', () => {
  const v = { nombre: 'Ana & <b>', tipo: 'App móvil', alcance: 'Mediano', plazo: 'Lo antes posible', presupuesto: 'Prefiero que me orienten', telefono: '829-781-7899', correo: 'a@b.co' };
  const s = q.buildSummary(v);
  assert.ok(s.length <= 1000);
  assert.match(s, /Proyecto: App móvil/);
  assert.match(s, /\+18297817899/);
  const url = q.whatsappUrl(s);
  assert.ok(url.startsWith('https://wa.me/18297817899?text='));
  assert.strictEqual(decodeURIComponent(url.split('?text=')[1]), s);
});

test('el HTML tiene el cotizador, el honeypot y el consentimiento; quote.js no usa innerHTML', () => {
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  assert.match(html, /id="cotizador"/);
  assert.match(html, /Acepto que KOOB me escriba por WhatsApp/);
  assert.match(html, /name="website" id="cot-website"/);
  assert.match(html, /<script src="assets\/js\/quote\.js"><\/script>/);
  assert.ok(html.indexOf('quote-sender.js') < html.indexOf('assets/js/quote.js'));
  const codigo = fs.readFileSync(path.join(RAIZ, 'assets', 'js', 'quote.js'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(codigo, /innerHTML|outerHTML|insertAdjacentHTML/);
});
