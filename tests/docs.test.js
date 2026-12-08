const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const docs = path.join(__dirname, '..', 'docs');
const read = (f) => fs.readFileSync(path.join(docs, f), 'utf8');

test('existen los documentos', () => {
  for (const f of ['arquitectura.md', 'sidobe-integracion.md']) {
    assert.ok(fs.existsSync(path.join(docs, f)), f);
  }
});

test('docs sin secretos', () => {
  const re = /X-Secret-Key: [A-Za-z0-9]{8,}/i;
  for (const f of fs.readdirSync(docs).filter((x) => x.endsWith('.md'))) {
    assert.ok(!re.test(read(f)), f);
  }
  assert.ok(re.test('X-Secret-Key: abcd1234efgh'));
  assert.ok(!re.test('X-Secret-Key: <clave>'));
});

test('contrato coherente', () => {
  const a = read('arquitectura.md');
  for (const t of ['`ok`', '`fallback`', '`invalid`', '8 s', '1000 caracteres',
    'SIDOBE_SECRET_KEY', 'PROXY_URL', 'assets/js/config.js', 'INVALID_DEVICE_WHATSAPP',
    '5xx', '429', '401']) {
    assert.ok(a.includes(t), t);
  }
  for (const k of ['name', 'phone', 'email', 'summary', 'consent', 'website']) {
    assert.ok(a.includes(`"${k}"`), k);
  }
});

test('tareas manuales del usuario', () => {
  const a = read('arquitectura.md');
  for (const t of ['whatsapp-devices', 'developer-tools/credential', 'Desplegar el Worker', 'rotar', 'precios']) {
    assert.ok(a.includes(t), t);
  }
});

test('guía Sidobe cubre lo esencial', () => {
  const s = read('sidobe-integracion.md');
  for (const t of ['/send-message', 'check-number', '429', 'error_code', 'No documentado']) {
    assert.ok(s.includes(t), t);
  }
});
