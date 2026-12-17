// T7: entradas límite del proxy (justo en el tope se acepta, uno más se rechaza).
// Sidobe siempre se simula: ninguna prueba hace peticiones reales. Datos ficticios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MemoryStore } from '../src/rate-limit.js';
import { createHandler, buildMessage, MAX_MESSAGE, MAX_BODY_BYTES, SIDOBE_BASE } from '../src/index.js';

const ENV = {
  SIDOBE_SECRET_KEY: 'clave-ficticia-de-prueba-0000',
  SENDER_PHONE: '+18095550100',
  ALLOWED_ORIGINS: 'https://koob.example',
};

const body = (extra = {}) => ({
  name: 'Cliente Prueba',
  phone: '+18095550123',
  email: 'cliente@example.com',
  summary: 'Tipo: Web',
  consent: true,
  website: '',
  ...extra,
});

async function enviar(payload) {
  const calls = [];
  const ok = (data) => new Response(JSON.stringify({ is_success: true, data }), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  });
  const fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (url === `${SIDOBE_BASE}/utilities/check-number`) return ok({ is_registered: true });
    if (url === `${SIDOBE_BASE}/send-message`) return ok({ status: 'SUCCESS' });
    throw new Error(`ruta no simulada: ${url}`);
  };
  const handle = createHandler({ fetch, timeoutMs: 200, store: new MemoryStore() });
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const res = await handle(new Request('https://proxy.koob.example/', {
    method: 'POST',
    headers: { Origin: 'https://koob.example', 'Content-Type': 'application/json' },
    body: raw,
  }), ENV);
  return { status: res.status, json: await res.json(), calls };
}

const aceptado = (r) => {
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json, { status: 'ok' });
};
const rechazado = (r, code) => {
  assert.equal(r.json.status, 'invalid');
  assert.equal(r.json.code, code);
  assert.equal(r.calls.length, 0, 'no debe llamar a Sidobe');
};

const OVERHEAD = buildMessage('Cliente Prueba', '').length;

test('mensaje final de exactamente 1000 caracteres -> se envía; con 1001 -> MESSAGE_TOO_LONG', async () => {
  const justo = await enviar(body({ summary: 'x'.repeat(MAX_MESSAGE - OVERHEAD) }));
  aceptado(justo);
  const enviado = justo.calls.find((c) => c.url.endsWith('/send-message')).body.message;
  assert.equal(enviado.length, MAX_MESSAGE);
  rechazado(await enviar(body({ summary: 'x'.repeat(MAX_MESSAGE - OVERHEAD + 1) })), 'MESSAGE_TOO_LONG');
});

test('los espacios al borde del resumen no cuentan para el tope', async () => {
  aceptado(await enviar(body({ summary: `   ${'x'.repeat(MAX_MESSAGE - OVERHEAD)}\n\n  ` })));
});

test('nombre: 2 y 100 caracteres se aceptan; 1 y 101 no', async () => {
  aceptado(await enviar(body({ name: 'Al', summary: 'Tipo: Web' })));
  aceptado(await enviar(body({ name: 'a'.repeat(100), summary: 'Tipo: Web' })));
  rechazado(await enviar(body({ name: 'A' })), 'INVALID_NAME');
  rechazado(await enviar(body({ name: ' A ' })), 'INVALID_NAME');
  rechazado(await enviar(body({ name: 'a'.repeat(101) })), 'INVALID_NAME');
});

test('nombre con acentos y ñ se acepta; con tabulador o retorno de carro no', async () => {
  aceptado(await enviar(body({ name: 'María Peña Núñez' })));
  rechazado(await enviar(body({ name: 'Ana\tBeta' })), 'INVALID_NAME');
  rechazado(await enviar(body({ name: 'Ana\rBeta' })), 'INVALID_NAME');
});

test('teléfono: 8 y 15 dígitos E.164 se aceptan; 7 y 16 no; prefijo 00 se normaliza', async () => {
  const ocho = await enviar(body({ phone: '+18095501' }));
  aceptado(ocho);
  assert.equal(ocho.calls[0].body.phone, '+18095501');
  aceptado(await enviar(body({ phone: '+180955501234567' })));
  rechazado(await enviar(body({ phone: '+1809550' })), 'INVALID_PHONE');
  rechazado(await enviar(body({ phone: '+1809555012345678' })), 'INVALID_PHONE');
  rechazado(await enviar(body({ phone: '+08095550123' })), 'INVALID_PHONE');
  const cero = await enviar(body({ phone: '00 1 809-555-0123' }));
  aceptado(cero);
  assert.equal(cero.calls[0].body.phone, '+18095550123');
});

test('teléfono: más de 32 caracteres de entrada se rechaza aunque los dígitos quepan', async () => {
  rechazado(await enviar(body({ phone: `+1809555012${' '.repeat(30)}3` })), 'INVALID_PHONE');
});

test('teléfono: nunca se usa el número de un tercero distinto del que envía el cliente', async () => {
  const r = await enviar(body({ phone: '+18095550123' }));
  aceptado(r);
  for (const c of r.calls) assert.equal(c.body.phone, '+18095550123');
});

test('correo: 254 caracteres se acepta; 255 no', async () => {
  const dominio = '@example.com';
  aceptado(await enviar(body({ email: 'a'.repeat(254 - dominio.length) + dominio })));
  rechazado(await enviar(body({ email: 'a'.repeat(255 - dominio.length) + dominio })), 'INVALID_EMAIL');
});

test('consentimiento: solo true literal; 1, "si", {} y null no', async () => {
  for (const consent of [1, 'si', {}, null, []]) {
    rechazado(await enviar(body({ consent })), 'CONSENT_REQUIRED');
  }
});

test('cuerpo justo en 8 KiB pasa el control de tamaño; 1 byte más -> 413', async () => {
  const base = JSON.stringify(body({ relleno: '' }));
  const justo = JSON.stringify(body({ relleno: 'x'.repeat(MAX_BODY_BYTES - base.length) }));
  assert.equal(Buffer.byteLength(justo), MAX_BODY_BYTES);
  aceptado(await enviar(justo));
  const grande = await enviar(JSON.stringify(body({ relleno: 'x'.repeat(MAX_BODY_BYTES - base.length + 1) })));
  assert.equal(grande.status, 413);
  rechazado(grande, 'BODY_TOO_LARGE');
});

test('el tamaño se mide en bytes UTF-8, no en caracteres', async () => {
  const base = JSON.stringify(body({ relleno: '' }));
  // «ñ» ocupa 2 bytes: con la mitad de caracteres ya supera el tope.
  const r = await enviar(JSON.stringify(body({ relleno: 'ñ'.repeat(Math.ceil((MAX_BODY_BYTES - base.length) / 2) + 1) })));
  assert.equal(r.status, 413);
});

test('HTML o script en los campos no se interpreta: se envía como texto plano', async () => {
  const r = await enviar(body({ name: '<b>Ana</b>', summary: '<script>alert(1)</script>' }));
  aceptado(r);
  const msg = r.calls.find((c) => c.url.endsWith('/send-message')).body.message;
  assert.ok(msg.includes('<script>alert(1)</script>'), 'el texto llega literal a WhatsApp (no es HTML)');
});

test('claves extra o __proto__ en el JSON no alteran la validación', async () => {
  rechazado(await enviar('{"name":"Cliente Prueba","phone":"+18095550123","summary":"Tipo: Web","__proto__":{"consent":true}}'),
    'CONSENT_REQUIRED');
});
