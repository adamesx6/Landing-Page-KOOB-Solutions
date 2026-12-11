// Pruebas del proxy. Sidobe siempre se simula: ninguna prueba hace peticiones reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/rate-limit.js';
import { createHandler, hasLink, normalizePhone, MAX_MESSAGE, SIDOBE_BASE } from '../src/index.js';

// Valores ficticios, solo para pruebas.
const FAKE_SECRET = 'clave-ficticia-de-prueba-0000';
const ENV = {
  SIDOBE_SECRET_KEY: FAKE_SECRET,
  SENDER_PHONE: '+18095550100',
  ALLOWED_ORIGINS: 'https://koob.example, https://www.koob.example',
};
const ORIGIN = 'https://koob.example';

const validBody = (extra = {}) => ({
  name: 'Cliente Prueba',
  phone: '+1 (809) 555-0123',
  email: 'cliente@example.com',
  summary: 'Tipo: Web\nAlcance: Landing\nPlazo: 1 mes\nPresupuesto: 1000-3000 USD',
  consent: true,
  website: '',
  ...extra,
});

function request(body, { method = 'POST', origin = ORIGIN, contentType = 'application/json' } = {}) {
  const headers = {};
  if (origin) headers.Origin = origin;
  if (contentType) headers['Content-Type'] = contentType;
  const init = { method, headers };
  if (body !== undefined && method !== 'GET' && method !== 'OPTIONS') {
    init.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  return new Request('https://proxy.koob.example/', init);
}

const jsonResponse = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json' },
});

const CHECK_OK = () => jsonResponse(200, { is_success: true, data: { is_registered: true } });
const SEND_OK = () => jsonResponse(200, {
  is_success: true,
  data: { id: '1', message_type: 'TEXT', status: 'SUCCESS', is_async: false },
});

/** fetch simulado: responde según la ruta y guarda cada llamada. */
function mockFetch(routes) {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    const path = url.slice(SIDOBE_BASE.length);
    const route = routes[path];
    if (!route) throw new Error(`ruta no simulada: ${url}`);
    return route();
  };
  fn.calls = calls;
  return fn;
}

/** Ejecuta el handler, silencia console.error y devuelve respuesta, cuerpo, texto y logs. */
async function run(routes, req, env = ENV) {
  const fetch = mockFetch(routes);
  const handle = createHandler({ fetch, timeoutMs: 200, store: new MemoryStore() });
  const original = console.error;
  const logs = [];
  console.error = (...args) => logs.push(args.join(' '));
  try {
    const res = await handle(req, env);
    const text = res.status === 204 ? '' : await res.text();
    return { res, text, json: text ? JSON.parse(text) : null, calls: fetch.calls, logs };
  } finally {
    console.error = original;
  }
}

const allResponses = [];
async function runAndKeep(...args) {
  const r = await run(...args);
  allResponses.push(r);
  return r;
}

// ---------- Éxito ----------

test('éxito: check-number y send-message correctos -> ok', async () => {
  const r = await runAndKeep({ '/utilities/check-number': CHECK_OK, '/send-message': SEND_OK }, request(validBody()));
  assert.equal(r.res.status, 200);
  assert.deepEqual(r.json, { status: 'ok' });
  assert.equal(r.calls.length, 2);
  assert.equal(r.calls[0].url, 'https://api.sidobe.com/wa/v1/utilities/check-number');
  assert.equal(r.calls[1].url, 'https://api.sidobe.com/wa/v1/send-message');
  assert.equal(r.res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(r.res.headers.get('Cache-Control'), 'no-store');
});

test('send-message lleva X-Secret-Key del entorno, phone E.164, is_async false y sender_phone del entorno', async () => {
  const r = await runAndKeep({ '/utilities/check-number': CHECK_OK, '/send-message': SEND_OK }, request(validBody()));
  const check = r.calls[0];
  assert.equal(check.init.method, 'POST');
  assert.equal(check.init.headers['X-Secret-Key'], FAKE_SECRET);
  assert.deepEqual(check.body, { phone: '+18095550123' });

  const send = r.calls[1];
  assert.equal(send.init.method, 'POST');
  assert.equal(send.init.headers['X-Secret-Key'], FAKE_SECRET);
  assert.equal(send.init.headers['Content-Type'], 'application/json');
  assert.equal(send.body.phone, '+18095550123');
  assert.match(send.body.phone, /^\+[1-9]\d{7,14}$/);
  assert.equal(send.body.is_async, false);
  assert.equal(send.body.sender_phone, ENV.SENDER_PHONE);
  assert.equal(typeof send.body.message, 'string');
  assert.ok(send.body.message.includes('Presupuesto: 1000-3000 USD'));
  assert.ok(send.body.message.includes('Cliente Prueba'));
  assert.ok(send.body.message.length <= MAX_MESSAGE);
  assert.deepEqual(Object.keys(send.body).sort(), ['is_async', 'message', 'phone', 'sender_phone']);
});

// ---------- Número sin WhatsApp ----------

test('número sin WhatsApp -> fallback y no envía', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': () => jsonResponse(200, { is_success: true, data: { is_registered: false } }),
    '/send-message': SEND_OK,
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
  assert.equal(r.calls.length, 1);
});

// ---------- Errores de Sidobe ----------

const sidobeErrors = [
  ['401', 401, { is_success: false, message: `Invalid key ${FAKE_SECRET}`, error_code: 'INVALID_API_KEY' }],
  ['429', 429, { message: 'rate limit exceeded' }],
  ['500', 500, { is_success: false, message: 'internal error', error_code: 'INVALID_REQUEST' }],
  ['503', 503, { is_success: false, message: 'maintenance' }],
];

for (const [name, status, body] of sidobeErrors) {
  test(`${name} en send-message -> fallback`, async () => {
    const r = await runAndKeep({
      '/utilities/check-number': CHECK_OK,
      '/send-message': () => jsonResponse(status, body),
    }, request(validBody()));
    assert.equal(r.res.status, 200);
    assert.deepEqual(r.json, { status: 'fallback' });
    assert.equal(r.calls.length, 2);
    assert.ok(r.logs.some((l) => l.includes(`HTTP ${status}`)), r.logs.join('\n'));
  });

  test(`${name} en check-number -> fallback sin enviar`, async () => {
    const r = await runAndKeep({
      '/utilities/check-number': () => jsonResponse(status, body),
      '/send-message': SEND_OK,
    }, request(validBody()));
    assert.deepEqual(r.json, { status: 'fallback' });
    assert.equal(r.calls.length, 1);
  });
}

test('error de red en send-message -> fallback', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': CHECK_OK,
    '/send-message': () => { throw new TypeError('fetch failed'); },
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
  assert.ok(r.logs.some((l) => l.includes('error de red')));
});

test('error de red en check-number -> fallback', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': () => { throw new TypeError('fetch failed'); },
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
  assert.equal(r.calls.length, 1);
});

test('Sidobe no responde a tiempo -> fallback', async () => {
  const fetch = async (url, init) => new Promise((_, reject) => {
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
  });
  const handle = createHandler({ fetch, timeoutMs: 20 });
  const original = console.error;
  console.error = () => {};
  try {
    const res = await handle(request(validBody()), ENV);
    assert.deepEqual(await res.json(), { status: 'fallback' });
  } finally {
    console.error = original;
  }
});

test('INVALID_DEVICE_WHATSAPP -> console.error y fallback', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': CHECK_OK,
    '/send-message': () => jsonResponse(400, {
      is_success: false, message: 'device not connected', error_code: 'INVALID_DEVICE_WHATSAPP',
    }),
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
  assert.ok(r.logs.some((l) => l.includes('INVALID_DEVICE_WHATSAPP')), 'debe registrarse en el log');
  assert.ok(!r.text.includes('INVALID_DEVICE_WHATSAPP'), 'no se expone al cliente');
});

test('send-message con status FAILED -> fallback', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': CHECK_OK,
    '/send-message': () => jsonResponse(200, { is_success: true, data: { status: 'FAILED' } }),
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
});

test('respuesta de Sidobe que no es JSON -> fallback', async () => {
  const r = await runAndKeep({
    '/utilities/check-number': CHECK_OK,
    '/send-message': () => new Response('<html>bad gateway</html>', { status: 502 }),
  }, request(validBody()));
  assert.deepEqual(r.json, { status: 'fallback' });
});

test('sin SIDOBE_SECRET_KEY o SENDER_PHONE -> fallback sin llamar a Sidobe', async () => {
  for (const env of [{ ...ENV, SIDOBE_SECRET_KEY: '' }, { ...ENV, SENDER_PHONE: undefined }, { ...ENV, SENDER_PHONE: 'abc' }]) {
    const r = await runAndKeep({}, request(validBody()), env);
    assert.deepEqual(r.json, { status: 'fallback' });
    assert.equal(r.calls.length, 0);
  }
});

// ---------- Cuerpo inválido ----------

const invalidCases = [
  ['sin nombre', { name: undefined }, 'INVALID_NAME'],
  ['nombre no texto', { name: 42 }, 'INVALID_NAME'],
  ['nombre demasiado largo', { name: 'a'.repeat(101) }, 'INVALID_NAME'],
  ['nombre con salto de línea', { name: 'Ana\nBeta' }, 'INVALID_NAME'],
  ['teléfono sin +', { phone: '8095550123' }, 'INVALID_PHONE'],
  ['teléfono con letras', { phone: '+1809ABC0123' }, 'INVALID_PHONE'],
  ['teléfono demasiado largo', { phone: '+1234567890123456' }, 'INVALID_PHONE'],
  ['teléfono no texto', { phone: 18095550123 }, 'INVALID_PHONE'],
  ['correo inválido', { email: 'no-es-correo' }, 'INVALID_EMAIL'],
  ['correo no texto', { email: ['a@b.co'] }, 'INVALID_EMAIL'],
  ['resumen vacío', { summary: '   ' }, 'INVALID_SUMMARY'],
  ['resumen no texto', { summary: { a: 1 } }, 'INVALID_SUMMARY'],
  ['resumen con caracteres de control', { summary: 'hola\u0000' }, 'INVALID_SUMMARY'],
  ['enlace en el resumen', { summary: 'Mira https://malo.example/pago' }, 'INVALID_SUMMARY'],
  ['dominio sin esquema en el resumen', { summary: 'Entra a pago-seguro.com ya' }, 'INVALID_SUMMARY'],
  ['wa.me en el resumen', { summary: 'Escribe a wa.me/18095550000' }, 'INVALID_SUMMARY'],
  ['enlace en el nombre', { name: 'www.malo.example' }, 'INVALID_NAME'],
  ['sin consentimiento', { consent: false }, 'CONSENT_REQUIRED'],
  ['consentimiento como texto', { consent: 'true' }, 'CONSENT_REQUIRED'],
];

for (const [name, patch, code] of invalidCases) {
  test(`cuerpo inválido (${name}) -> invalid ${code} sin llamar a Sidobe`, async () => {
    const r = await runAndKeep({}, request(validBody(patch)));
    assert.equal(r.res.status, 400);
    assert.deepEqual(r.json, { status: 'invalid', code });
    assert.equal(r.calls.length, 0);
  });
}

test('resumen de más de 1000 caracteres -> invalid', async () => {
  const r = await runAndKeep({}, request(validBody({ summary: 'x'.repeat(MAX_MESSAGE + 1) })));
  assert.deepEqual(r.json, { status: 'invalid', code: 'MESSAGE_TOO_LONG' });
  assert.equal(r.calls.length, 0);
});

test('resumen que cabe pero el mensaje final supera 1000 caracteres -> invalid', async () => {
  const r = await runAndKeep({}, request(validBody({ summary: 'x'.repeat(MAX_MESSAGE - 10) })));
  assert.deepEqual(r.json, { status: 'invalid', code: 'MESSAGE_TOO_LONG' });
  assert.equal(r.calls.length, 0);
});

test('JSON mal formado, array o vacío -> invalid', async () => {
  for (const [raw, code] of [['{no json', 'INVALID_JSON'], ['[]', 'INVALID_BODY'], ['null', 'INVALID_BODY'], ['', 'INVALID_JSON']]) {
    const r = await runAndKeep({}, request(raw));
    assert.equal(r.json.status, 'invalid');
    assert.equal(r.json.code, code, raw);
    assert.equal(r.calls.length, 0);
  }
});

test('cuerpo demasiado grande -> invalid', async () => {
  const r = await runAndKeep({}, request(validBody({ extra: 'x'.repeat(10_000) })));
  assert.equal(r.res.status, 413);
  assert.deepEqual(r.json, { status: 'invalid', code: 'BODY_TOO_LARGE' });
});

test('Content-Type distinto de JSON -> invalid', async () => {
  const r = await runAndKeep({}, request(validBody(), { contentType: 'text/plain' }));
  assert.equal(r.res.status, 415);
  assert.equal(r.json.status, 'invalid');
});

test('el correo es opcional', async () => {
  const r = await runAndKeep({ '/utilities/check-number': CHECK_OK, '/send-message': SEND_OK },
    request(validBody({ email: '' })));
  assert.deepEqual(r.json, { status: 'ok' });
});

// ---------- Honeypot ----------

test('honeypot lleno -> ok sin llamar a Sidobe', async () => {
  for (const website of ['https://spam.example', 'x', 1]) {
    const r = await runAndKeep({ '/utilities/check-number': CHECK_OK, '/send-message': SEND_OK },
      request(validBody({ website })));
    assert.equal(r.res.status, 200);
    assert.deepEqual(r.json, { status: 'ok' });
    assert.equal(r.calls.length, 0);
  }
});

test('honeypot lleno con el resto inválido -> ok igualmente (no da pistas)', async () => {
  const r = await runAndKeep({}, request({ website: 'bot' }));
  assert.deepEqual(r.json, { status: 'ok' });
  assert.equal(r.calls.length, 0);
});

// ---------- Método y CORS ----------

test('GET -> 405 invalid', async () => {
  const r = await runAndKeep({}, request(undefined, { method: 'GET' }));
  assert.equal(r.res.status, 405);
  assert.deepEqual(r.json, { status: 'invalid', code: 'METHOD_NOT_ALLOWED' });
});

test('preflight OPTIONS desde origen permitido -> 204 con CORS', async () => {
  const r = await run({}, request(undefined, { method: 'OPTIONS' }));
  assert.equal(r.res.status, 204);
  assert.equal(r.res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(r.res.headers.get('Access-Control-Allow-Methods'), /POST/);
});

test('origen no permitido -> 403 sin llamar a Sidobe ni cabeceras CORS', async () => {
  const r = await runAndKeep({ '/utilities/check-number': CHECK_OK, '/send-message': SEND_OK },
    request(validBody(), { origin: 'https://evil.example' }));
  assert.equal(r.res.status, 403);
  assert.deepEqual(r.json, { status: 'invalid', code: 'ORIGIN_NOT_ALLOWED' });
  assert.equal(r.res.headers.get('Access-Control-Allow-Origin'), null);
  assert.equal(r.calls.length, 0);
});

test('sin ALLOWED_ORIGINS se rechaza cualquier origen de navegador', async () => {
  const r = await runAndKeep({}, request(validBody()), { ...ENV, ALLOWED_ORIGINS: undefined });
  assert.equal(r.res.status, 403);
});

// ---------- Normalización ----------

test('hasLink ignora correos y detecta enlaces', () => {
  assert.equal(hasLink('Correo: ana@empresa.com'), false);
  assert.equal(hasLink('Proyecto: Web\nPresupuesto: 1000-3000 USD'), false);
  assert.equal(hasLink('http://x.y'), true);
  assert.equal(hasLink('visita malo.xyz'), true);
});

test('normalizePhone', () => {
  assert.equal(normalizePhone('+1 829-781-7899'), '+18297817899');
  assert.equal(normalizePhone('0018297817899'), '+18297817899');
  assert.equal(normalizePhone('+1 (829) 781.7899'), '+18297817899');
  assert.equal(normalizePhone('+0123456789'), null);
  assert.equal(normalizePhone('+1234567'), null);
  assert.equal(normalizePhone(null), null);
});

// ---------- Secreto ----------

test('ninguna respuesta contiene el valor del secreto', async () => {
  // Caso extra: Sidobe devuelve la clave en el cuerpo del error.
  allResponses.push(await run({
    '/utilities/check-number': () => jsonResponse(401, { is_success: false, message: FAKE_SECRET }),
  }, request(validBody())));

  assert.ok(allResponses.length > 30, `se revisan ${allResponses.length} respuestas`);
  for (const r of allResponses) {
    assert.ok(!r.text.includes(FAKE_SECRET), r.text);
    for (const [, value] of r.res.headers) assert.ok(!value.includes(FAKE_SECRET));
    for (const log of r.logs) assert.ok(!log.includes(FAKE_SECRET), log);
  }
});
