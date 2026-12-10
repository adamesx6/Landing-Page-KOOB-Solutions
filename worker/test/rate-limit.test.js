// Pruebas de CORS, límites de envío y antiabuso. Sidobe siempre se simula: ninguna prueba hace peticiones reales.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, MAX_BODY_BYTES } from '../src/index.js';
import { MemoryStore, KVStore } from '../src/rate-limit.js';

const ORIGIN = 'https://koob.example';
const ENV = { SIDOBE_SECRET_KEY: 'clave-ficticia-0000', SENDER_PHONE: '+18095550100', ALLOWED_ORIGIN: ORIGIN };

const body = (phone = '+18095550123') => ({
  name: 'Cliente Prueba', phone, email: 'c@example.com', summary: 'Tipo: Web', consent: true, website: '',
});

function req(payload, { ip = '203.0.113.1', origin = ORIGIN, method = 'POST', raw } = {}) {
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip };
  if (origin) headers.Origin = origin;
  const init = { method, headers };
  if (method === 'POST') init.body = raw ?? JSON.stringify(payload);
  return new Request('https://proxy.koob.example/', init);
}

// Sidobe simulado: nunca hay red real.
function fakeSidobe(calls) {
  return async (url) => {
    calls.push(url);
    const ok = url.endsWith('/utilities/check-number')
      ? { is_success: true, data: { is_registered: true } }
      : { is_success: true, data: { status: 'SUCCESS' } };
    return new Response(JSON.stringify(ok), { status: 200 });
  };
}

function setup(env = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, advance: (ms) => { t += ms; } };
  const calls = [];
  const store = new MemoryStore(clock.now);
  const handle = createHandler({ fetch: fakeSidobe(calls), store, now: clock.now });
  const send = (r) => handle(r, { ...ENV, ...env });
  return { send, clock, calls, store };
}

test('OPTIONS desde origen permitido -> 204 con CORS exacto, nunca *', async () => {
  const { send, calls } = setup();
  const res = await send(req(undefined, { method: 'OPTIONS' }));
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.match(res.headers.get('Access-Control-Allow-Methods'), /POST/);
  assert.equal(res.headers.get('Vary'), 'Origin');
  assert.equal(calls.length, 0);
});

test('origen no permitido -> 403 (POST y OPTIONS) sin CORS ni llamadas', async () => {
  const { send, calls } = setup();
  for (const method of ['POST', 'OPTIONS']) {
    const res = await send(req(body(), { origin: 'https://evil.example', method }));
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('Access-Control-Allow-Origin'), null);
  }
  assert.equal(calls.length, 0);
});

test('ALLOWED_ORIGIN solo coincide exacto (no por prefijo ni subdominio)', async () => {
  const { send } = setup();
  for (const o of ['https://koob.example.evil.com', 'http://koob.example', 'https://sub.koob.example', 'null']) {
    assert.equal((await send(req(body(), { origin: o }))).status, 403, o);
  }
});

test('las respuestas de origen permitido llevan su origen y nunca *', async () => {
  const { send } = setup();
  const responses = [
    await send(req(body())),
    await send(req(body())), // 429 por teléfono repetido
    await send(req(undefined, { raw: '{' })), // 400
    await send(req(undefined, { method: 'GET' })), // 405
  ];
  assert.deepEqual(responses.map((r) => r.status), [200, 429, 400, 405]);
  for (const r of responses) assert.equal(r.headers.get('Access-Control-Allow-Origin'), ORIGIN);
});

test('límite por IP: pasado el tope -> 429 fallback y no llama a Sidobe', async () => {
  const { send, calls } = setup({ RATE_IP_MAX: '3' });
  for (let i = 0; i < 3; i++) {
    assert.equal((await send(req(body(`+1809555010${i}`)))).status, 200);
  }
  const before = calls.length;
  const res = await send(req(body('+18095550199')));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { status: 'fallback', code: 'RATE_LIMITED' });
  assert.ok(Number(res.headers.get('Retry-After')) > 0);
  assert.equal(calls.length, before);
  // Otra IP sigue pudiendo enviar.
  assert.equal((await send(req(body('+18095550198'), { ip: '203.0.113.77' }))).status, 200);
});

test('límite por teléfono: pasado el tope diario -> 429 aunque cambie la IP', async () => {
  const { send, clock } = setup({ RATE_PHONE_MAX: '2' });
  for (let i = 0; i < 2; i++) {
    assert.equal((await send(req(body(), { ip: `203.0.113.${10 + i}` }))).status, 200);
    clock.advance(11 * 60 * 1000);
  }
  const res = await send(req(body(), { ip: '203.0.113.50' }));
  assert.equal(res.status, 429);
  assert.deepEqual(await res.json(), { status: 'fallback', code: 'RATE_LIMITED' });
});

test('segundo mensaje al mismo número dentro de la ventana -> 429 aunque cambie la IP', async () => {
  const { send, calls } = setup();
  assert.equal((await send(req(body()))).status, 200);
  const callsAfterFirst = calls.length;
  const res = await send(req(body('+1 (809) 555-0123'), { ip: '198.51.100.5' }));
  assert.equal(res.status, 429);
  assert.equal(calls.length, callsAfterFirst);
});

test('la ventana se reabre al pasar el tiempo (reloj simulado)', async () => {
  const { send, clock } = setup();
  assert.equal((await send(req(body()))).status, 200);
  clock.advance(9 * 60 * 1000);
  assert.equal((await send(req(body()))).status, 429);
  clock.advance(61 * 1000);
  assert.equal((await send(req(body()))).status, 200);
});

test('DEDUP_WINDOW_SECONDS es configurable', async () => {
  const { send, clock } = setup({ DEDUP_WINDOW_SECONDS: '60' });
  assert.equal((await send(req(body()))).status, 200);
  clock.advance(61 * 1000);
  assert.equal((await send(req(body()))).status, 200);
});

test('la ventana por IP también se reabre con el tiempo', async () => {
  const { send, clock } = setup({ RATE_IP_MAX: '1', RATE_IP_WINDOW_SECONDS: '100' });
  assert.equal((await send(req(body('+18095550101')))).status, 200);
  assert.equal((await send(req(body('+18095550102')))).status, 429);
  clock.advance(101 * 1000);
  assert.equal((await send(req(body('+18095550102')))).status, 200);
});

test('cuerpo demasiado grande -> 413 sin llamar a Sidobe', async () => {
  const { send, calls } = setup();
  const big = JSON.stringify({ ...body(), summary: 'x'.repeat(MAX_BODY_BYTES) });
  const res = await send(req(undefined, { raw: big }));
  assert.equal(res.status, 413);
  assert.equal((await res.json()).code, 'BODY_TOO_LARGE');
  assert.equal(calls.length, 0);
});

test('un envío inválido no consume el límite del teléfono', async () => {
  const { send } = setup();
  assert.equal((await send(req({ ...body(), consent: false }))).status, 400);
  assert.equal((await send(req(body()))).status, 200);
});

test('sin almacén ni RATE_KV no se envía nada (falla cerrado)', async () => {
  const calls = [];
  const handle = createHandler({ fetch: fakeSidobe(calls) });
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await handle(req(body()), ENV);
    assert.deepEqual(await res.json(), { status: 'fallback' });
  } finally { console.error = orig; }
  assert.equal(calls.length, 0);
});

test('si el almacén falla no se envía nada', async () => {
  const calls = [];
  const store = { get: async () => { throw new Error('kv caído'); }, put: async () => {} };
  const handle = createHandler({ fetch: fakeSidobe(calls), store });
  const orig = console.error;
  console.error = () => {};
  try {
    const res = await handle(req(body()), ENV);
    assert.equal((await res.json()).status, 'fallback');
  } finally { console.error = orig; }
  assert.equal(calls.length, 0);
});

test('KVStore usa el binding con expirationTtl >= 60', async () => {
  const puts = [];
  const kv = { get: async () => null, put: async (k, v, o) => { puts.push({ k, v, o }); } };
  const store = new KVStore(kv);
  await store.put('a', 1, 5);
  assert.deepEqual(puts[0], { k: 'a', v: '1', o: { expirationTtl: 60 } });
  assert.equal(await store.get('a'), null);
});

test('las claves del almacén no contienen IP ni teléfono en claro', async () => {
  const { send, store } = setup();
  await send(req(body()));
  assert.ok(store.map.size > 0);
  for (const k of store.map.keys()) {
    assert.ok(!k.includes('203.0.113') && !k.includes('8095550123'), k);
  }
});

test('con el binding RATE_KV (simulado) el Worker aplica los límites', async () => {
  const data = new Map();
  const RATE_KV = { get: async (k) => data.get(k) ?? null, put: async (k, v) => { data.set(k, v); } };
  const handle = createHandler({ fetch: fakeSidobe([]) });
  assert.equal((await handle(req(body()), { ...ENV, RATE_KV })).status, 200);
  assert.equal((await handle(req(body()), { ...ENV, RATE_KV })).status, 429);
});
