// Pruebas del módulo de envío (assets/js/quote-sender.js).
// fetch y emailjs están simulados: nunca se hace una petición real.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const { createQuoteSender, MAX_SUMMARY } = require(path.join(__dirname, '..', 'assets', 'js', 'quote-sender.js'));
const realConfig = require(path.join(__dirname, '..', 'assets', 'js', 'config.js'));

const PROXY = 'https://proxy.ejemplo.test/send';
const EMAILJS = { publicKey: 'clave_publica_de_prueba', serviceId: 'service_prueba', templateId: 'template_prueba' };

// Datos ficticios.
function datos(extra) {
  return {
    name: 'Cliente de Prueba',
    phone: '+18095550100',
    email: 'cliente@ejemplo.test',
    summary: 'Tipo: App móvil\nAlcance: MVP\nPlazo: 3 meses\nPresupuesto: 5000 USD',
    consent: true,
    website: '',
    ...extra,
  };
}

function config(extra) {
  return { PROXY_URL: PROXY, PROXY_TIMEOUT_MS: 8000, EMAILJS, ...extra };
}

function respuesta(status, body) {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => {
      if (body instanceof Error) throw body;
      return body;
    },
  };
}

// fetch simulado que registra las llamadas.
function fakeFetch(handler) {
  const calls = [];
  const fn = (url, init) => {
    calls.push({ url, init, body: init && init.body ? JSON.parse(init.body) : undefined });
    return handler(url, init);
  };
  fn.calls = calls;
  return fn;
}

// emailjs simulado.
function fakeEmailjs({ falla = false } = {}) {
  const sends = [];
  const inits = [];
  return {
    sends,
    inits,
    init(key) { inits.push(key); },
    send(serviceId, templateId, params) {
      sends.push({ serviceId, templateId, params });
      return falla ? Promise.reject({ status: 400, text: '<b>error</b>' }) : Promise.resolve({ status: 200, text: 'OK' });
    },
  };
}

function crear({ handler, cfg, emailjsOpts } = {}) {
  const fetch = fakeFetch(handler || (async () => respuesta(200, { status: 'ok' })));
  const emailjs = fakeEmailjs(emailjsOpts);
  const sender = createQuoteSender({ config: cfg || config(), fetch, emailjs });
  return { sender, fetch, emailjs };
}

function assertRespaldo(r, fetch, emailjs, d) {
  assert.deepStrictEqual(r, { ok: true, channel: 'email' });
  assert.strictEqual(fetch.calls.length, 1);
  assert.strictEqual(emailjs.sends.length, 1);
  const s = emailjs.sends[0];
  assert.strictEqual(s.serviceId, EMAILJS.serviceId);
  assert.strictEqual(s.templateId, EMAILJS.templateId);
  assert.strictEqual(s.params.mensaje, d.summary, 'el campo mensaje lleva el resumen completo');
}

test('proxy ok: se envía por WhatsApp y no se usa EmailJS', async () => {
  const { sender, fetch, emailjs } = crear();
  const d = datos();
  const r = await sender.send(d);
  assert.deepStrictEqual(r, { ok: true, channel: 'whatsapp' });
  assert.strictEqual(fetch.calls.length, 1);
  const { url, init, body } = fetch.calls[0];
  assert.strictEqual(url, PROXY);
  assert.strictEqual(init.method, 'POST');
  assert.strictEqual(init.headers['Content-Type'], 'application/json');
  assert.ok(init.signal, 'usa AbortController');
  assert.deepStrictEqual(body, {
    name: d.name, phone: d.phone, email: d.email, summary: d.summary, consent: true, website: '',
  });
  assert.strictEqual(emailjs.sends.length, 0);
});

test('proxy fallback: respaldo por EmailJS con el resumen completo', async () => {
  const { sender, fetch, emailjs } = crear({ handler: async () => respuesta(200, { status: 'fallback', code: 'NOT_ON_WHATSAPP' }) });
  const d = datos();
  assertRespaldo(await sender.send(d), fetch, emailjs, d);
});

for (const status of [401, 429, 500, 502, 503]) {
  test(`proxy responde ${status}: respaldo por EmailJS`, async () => {
    const { sender, fetch, emailjs } = crear({ handler: async () => respuesta(status, { status: 'ok' }) });
    const d = datos();
    assertRespaldo(await sender.send(d), fetch, emailjs, d);
  });
}

test('error de red: respaldo por EmailJS', async () => {
  const { sender, fetch, emailjs } = crear({ handler: async () => { throw new TypeError('Failed to fetch'); } });
  const d = datos();
  assertRespaldo(await sender.send(d), fetch, emailjs, d);
});

test('respuesta sin JSON válido o inesperada: respaldo por EmailJS', async () => {
  for (const res of [respuesta(200, new SyntaxError('json')), respuesta(200, { status: 'raro' }), respuesta(404, null)]) {
    const { sender, fetch, emailjs } = crear({ handler: async () => res });
    const d = datos();
    assertRespaldo(await sender.send(d), fetch, emailjs, d);
  }
});

test('tiempo agotado a los 8 s (reloj simulado): aborta y usa EmailJS', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal;
  const { sender, fetch, emailjs } = crear({
    handler: (_url, init) => new Promise((_resolve, reject) => {
      signal = init.signal;
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }),
  });
  const d = datos();
  const promesa = sender.send(d);
  await new Promise((r) => setImmediate(r)); // deja que arranque el fetch
  assert.strictEqual(fetch.calls.length, 1);

  t.mock.timers.tick(7999);
  await new Promise((r) => setImmediate(r));
  assert.strictEqual(signal.aborted, false, 'a los 7,999 s aún no se aborta');
  assert.strictEqual(emailjs.sends.length, 0);

  t.mock.timers.tick(1);
  const r = await promesa;
  assert.strictEqual(signal.aborted, true);
  assertRespaldo(r, fetch, emailjs, d);
});

test('respuesta antes de 8 s: se limpia el temporizador y no hay respaldo', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { sender, emailjs } = crear();
  const r = await sender.send(datos());
  assert.deepStrictEqual(r, { ok: true, channel: 'whatsapp' });
  t.mock.timers.tick(10000);
  await new Promise((r2) => setImmediate(r2));
  assert.strictEqual(emailjs.sends.length, 0);
});

test('proxy invalid: devuelve error y NO usa el respaldo', async () => {
  for (const status of [200, 400, 422]) {
    const { sender, fetch, emailjs } = crear({ handler: async () => respuesta(status, { status: 'invalid', code: 'SUMMARY_TOO_LONG' }) });
    const r = await sender.send(datos());
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'invalid');
    assert.strictEqual(r.proxyCode, 'SUMMARY_TOO_LONG');
    assert.ok(r.message.length > 0);
    assert.strictEqual(fetch.calls.length, 1);
    assert.strictEqual(emailjs.sends.length, 0);
  }
});

test('PROXY_URL vacía: va directo a EmailJS sin llamar al proxy', async () => {
  for (const url of ['', '   ', undefined]) {
    const { sender, fetch, emailjs } = crear({ cfg: config({ PROXY_URL: url }) });
    const d = datos();
    const r = await sender.send(d);
    assert.deepStrictEqual(r, { ok: true, channel: 'email' });
    assert.strictEqual(fetch.calls.length, 0);
    assert.strictEqual(emailjs.sends[0].params.mensaje, d.summary);
  }
});

test('config.js del repo: PROXY_URL vacía por defecto y 8 s de tope', () => {
  assert.strictEqual(realConfig.PROXY_URL, '');
  assert.strictEqual(realConfig.PROXY_TIMEOUT_MS, 8000);
  assert.ok(realConfig.EMAILJS.serviceId && realConfig.EMAILJS.templateId);
});

test('honeypot lleno: no se hace ninguna petición de envío', async () => {
  for (const cfg of [config(), config({ PROXY_URL: '' })]) {
    const { sender, fetch, emailjs } = crear({ cfg });
    const r = await sender.send(datos({ website: 'https://spam.test' }));
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, 'honeypot');
    assert.strictEqual(fetch.calls.length, 0);
    assert.strictEqual(emailjs.sends.length, 0);
    assert.strictEqual(emailjs.inits.length, 0);
  }
});

test('respaldo: plantilla existente con todos sus campos y resumen completo con saltos y acentos', async () => {
  const summary = 'Línea 1: ñandú, café, 1.234,56 €\nLínea 2: <script>x</script>\n' + 'a'.repeat(900);
  const { sender, emailjs } = crear({ handler: async () => respuesta(200, { status: 'fallback' }) });
  await sender.send(datos({ summary, subject: 'Cotización' }));
  assert.deepStrictEqual(emailjs.sends[0].params, {
    nombre: 'Cliente de Prueba',
    correo: 'cliente@ejemplo.test',
    asunto: 'Cotización',
    mensaje: summary,
    nombreEmpresa: 'KOOB Solutions',
    correoEmpresa: 'info@koobsolutions.com',
  });
});

test('EmailJS se inicializa una sola vez aunque haya varios envíos', async () => {
  const { sender, emailjs } = crear({ cfg: config({ PROXY_URL: '' }) });
  await sender.send(datos());
  await sender.send(datos());
  const otro = createQuoteSender({ config: config({ PROXY_URL: '' }), fetch: fakeFetch(async () => null), emailjs });
  await otro.send(datos());
  assert.deepStrictEqual(emailjs.inits, [EMAILJS.publicKey]);
  assert.strictEqual(emailjs.sends.length, 3);
});

test('falla EmailJS: devuelve error con mensaje propio (no el error crudo)', async () => {
  const { sender } = crear({ cfg: config({ PROXY_URL: '' }), emailjsOpts: { falla: true } });
  const r = await sender.send(datos());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, 'email_failed');
  assert.doesNotMatch(r.message, /<b>/);
});

test('falla el proxy y también EmailJS: error email_failed', async () => {
  const { sender } = crear({ handler: async () => respuesta(500, {}), emailjsOpts: { falla: true } });
  const r = await sender.send(datos());
  assert.deepStrictEqual([r.ok, r.code], [false, 'email_failed']);
});

test('sin consentimiento o sin teléfono: no se usa WhatsApp, va por EmailJS', async () => {
  for (const extra of [{ consent: false }, { consent: 'true' }, { phone: '' }]) {
    const { sender, fetch, emailjs } = crear();
    const r = await sender.send(datos(extra));
    assert.deepStrictEqual(r, { ok: true, channel: 'email' });
    assert.strictEqual(fetch.calls.length, 0);
    assert.strictEqual(emailjs.sends.length, 1);
  }
});

test(`resumen de más de ${MAX_SUMMARY} caracteres: no va al proxy, se envía completo por EmailJS`, async () => {
  const { sender, fetch, emailjs } = crear();
  const exacto = 'x'.repeat(MAX_SUMMARY);
  await sender.send(datos({ summary: exacto }));
  assert.strictEqual(fetch.calls.length, 1, 'con 1000 justos sí va al proxy');

  const largo = 'x'.repeat(MAX_SUMMARY + 1);
  const r = await sender.send(datos({ summary: largo }));
  assert.deepStrictEqual(r, { ok: true, channel: 'email' });
  assert.strictEqual(fetch.calls.length, 1);
  assert.strictEqual(emailjs.sends[0].params.mensaje, largo);
});

test('validación en el borde: vacíos, espacios, correo y teléfono inválidos no envían nada', async () => {
  const casos = [
    { name: '' }, { name: '   ' }, { email: '' }, { email: 'no-es-correo' }, { summary: '' }, { summary: ' \n ' },
    { name: 'n'.repeat(101) }, { phone: '8095550100' }, { phone: '+0' }, { phone: '+1809abc0100' },
  ];
  for (const extra of casos) {
    const { sender, fetch, emailjs } = crear();
    const r = await sender.send(datos(extra));
    assert.strictEqual(r.ok, false, JSON.stringify(extra));
    assert.strictEqual(r.code, 'validation');
    assert.strictEqual(fetch.calls.length + emailjs.sends.length, 0);
  }
  const { sender } = crear();
  for (const entrada of [undefined, null, 0, 'texto']) {
    const r = await sender.send(entrada);
    assert.strictEqual(r.code, 'validation');
  }
});

test('normaliza teléfono con espacios y guiones a E.164 y recorta espacios', async () => {
  const { sender, fetch } = crear();
  await sender.send(datos({ phone: ' +1 (809) 555-0100 ', name: '  Ana  ' }));
  assert.strictEqual(fetch.calls[0].body.phone, '+18095550100');
  assert.strictEqual(fetch.calls[0].body.name, 'Ana');
});
