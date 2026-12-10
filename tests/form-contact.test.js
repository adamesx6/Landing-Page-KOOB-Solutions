// Pruebas del formulario de contacto (assets/js/formContact.js) con un DOM mínimo simulado.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const { readContactForm, submitContactForm, setupContactForms } = require(path.join(RAIZ, 'assets', 'js', 'formContact.js'));
const { createQuoteSender } = require(path.join(RAIZ, 'assets', 'js', 'quote-sender.js'));

function elemento() {
  const clases = new Set();
  return {
    textContent: '',
    set innerHTML(_v) { throw new Error('no se debe usar innerHTML'); },
    classList: {
      add: (c) => clases.add(c),
      remove: (c) => clases.delete(c),
      contains: (c) => clases.has(c),
    },
  };
}

function formulario(valores) {
  const partes = { '.loading': elemento(), '.error-message': elemento(), '.sent-message': elemento() };
  const campos = {};
  for (const [k, v] of Object.entries(valores)) campos[`[name="${k}"]`] = { value: v };
  const listeners = {};
  return {
    partes,
    resets: 0,
    listeners,
    querySelector(sel) { return partes[sel] || campos[sel] || null; },
    reset() { this.resets++; },
    addEventListener(tipo, fn) { listeners[tipo] = fn; },
  };
}

const VALORES = {
  nombre: 'Cliente de Prueba', correo: 'cliente@ejemplo.test', asunto: 'Consulta', mensaje: 'Hola, quiero una app.', website: '',
};

test('readContactForm arma la entrada del módulo (sin teléfono ni consentimiento)', () => {
  assert.deepStrictEqual(readContactForm(formulario(VALORES)), {
    name: VALORES.nombre, email: VALORES.correo, subject: 'Consulta', summary: VALORES.mensaje,
    phone: '', consent: false, website: '',
  });
});

test('el indicador de carga se ve mientras se envía y se oculta al terminar (éxito)', async () => {
  const form = formulario(VALORES);
  let terminar;
  const sender = { send: () => new Promise((r) => { terminar = r; }) };
  const p = submitContactForm(form, sender);
  await new Promise((r) => setImmediate(r));
  assert.ok(form.partes['.loading'].classList.contains('d-block'), 'visible durante el envío');
  terminar({ ok: true, channel: 'email' });
  await p;
  assert.ok(!form.partes['.loading'].classList.contains('d-block'));
  assert.ok(form.partes['.sent-message'].classList.contains('d-block'));
  assert.strictEqual(form.resets, 1);
});

test('error: se oculta la carga y el mensaje se muestra como texto', async () => {
  const form = formulario(VALORES);
  const msg = '<img src=x onerror=alert(1)>';
  await submitContactForm(form, { send: async () => ({ ok: false, code: 'invalid', message: msg }) });
  assert.ok(!form.partes['.loading'].classList.contains('d-block'));
  assert.strictEqual(form.partes['.error-message'].textContent, msg);
  assert.ok(form.partes['.error-message'].classList.contains('d-block'));
  assert.strictEqual(form.resets, 0);
});

test('si el módulo lanza, se oculta la carga y se muestra un error genérico', async () => {
  const form = formulario(VALORES);
  const r = await submitContactForm(form, { send: () => { throw new Error('boom'); } });
  assert.strictEqual(r.ok, false);
  assert.ok(!form.partes['.loading'].classList.contains('d-block'));
  assert.ok(form.partes['.error-message'].textContent.length > 0);
});

test('no permite un segundo envío mientras hay uno en curso', async () => {
  const form = formulario(VALORES);
  let n = 0;
  let terminar;
  const sender = { send: () => { n++; return new Promise((r) => { terminar = r; }); } };
  const p1 = submitContactForm(form, sender);
  const r2 = await submitContactForm(form, sender);
  assert.strictEqual(r2.code, 'busy');
  await new Promise((r) => setImmediate(r));
  terminar({ ok: true, channel: 'email' });
  await p1;
  assert.strictEqual(n, 1);
});

test('extremo a extremo con módulo real: honeypot lleno no hace peticiones', async () => {
  const llamadas = [];
  const emailjs = { init() {}, send: (...a) => { llamadas.push(a); return Promise.resolve(); } };
  const fetch = (...a) => { llamadas.push(a); return Promise.resolve(); };
  const sender = createQuoteSender({ config: { PROXY_URL: 'https://proxy.ejemplo.test', EMAILJS: { publicKey: 'k', serviceId: 's', templateId: 't' } }, fetch, emailjs });
  const form = formulario({ ...VALORES, website: 'bot' });
  const r = await submitContactForm(form, sender);
  assert.strictEqual(r.code, 'honeypot');
  assert.strictEqual(llamadas.length, 0);
});

test('extremo a extremo con módulo real: contacto va por EmailJS con el mensaje completo', async () => {
  const enviados = [];
  const emailjs = { init() {}, send: (s, t, p) => { enviados.push(p); return Promise.resolve(); } };
  const sender = createQuoteSender({ config: { PROXY_URL: '', EMAILJS: { publicKey: 'k', serviceId: 's', templateId: 't' } }, fetch: () => assert.fail('no debe llamar al proxy'), emailjs });
  const form = formulario(VALORES);
  const r = await submitContactForm(form, sender);
  assert.deepStrictEqual(r, { ok: true, channel: 'email' });
  assert.strictEqual(enviados[0].mensaje, VALORES.mensaje);
  assert.strictEqual(enviados[0].asunto, 'Consulta');
});

test('setupContactForms engancha submit y evita el envío nativo', async () => {
  const form = formulario(VALORES);
  let enviado = false;
  setupContactForms({ querySelectorAll: () => [form] }, { send: async () => { enviado = true; return { ok: true }; } });
  let prevenido = false;
  form.listeners.submit({ preventDefault() { prevenido = true; } });
  await new Promise((r) => setImmediate(r));
  assert.ok(prevenido);
  assert.ok(enviado);
});

test('código fuente: sin innerHTML, sin console.log y una sola inicialización de EmailJS', () => {
  const js = (f) => fs.readFileSync(path.join(RAIZ, 'assets', 'js', f), 'utf8');
  for (const f of ['quote-sender.js', 'formContact.js', 'config.js']) {
    assert.doesNotMatch(js(f), /innerHTML/, f);
    assert.doesNotMatch(js(f), /console\.log/, f);
  }
  const archivos = fs.readdirSync(path.join(RAIZ, 'assets', 'js')).filter((f) => f.endsWith('.js')).map(js);
  archivos.push(fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8'));
  const lineas = archivos.flatMap((t) => t.split('\n')).filter((l) => /emailjs.init/.test(l));
  assert.strictEqual(lineas.length, 1, lineas.join('\n'));
});

test('index.html: honeypot en el formulario y scripts en orden', () => {
  const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
  assert.match(html, /name="website"[^>]*tabindex="-1"[^>]*autocomplete="off"/);
  const i = (s) => html.indexOf(s);
  assert.ok(i('assets/js/config.js') > 0);
  assert.ok(i('assets/js/config.js') < i('assets/js/quote-sender.js'));
  assert.ok(i('assets/js/quote-sender.js') < i('assets/js/formContact.js'));
  assert.ok(i('email.min.js') < i('assets/js/formContact.js'));
});
