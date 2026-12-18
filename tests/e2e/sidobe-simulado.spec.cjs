// T8: caminos extremo a extremo del cotizador con proxy, Sidobe y EmailJS simulados (Chromium).
// Todo lo que no es el servidor local se intercepta; lo que no tiene simulación se aborta y se
// registra en `bloqueadas`, y cada prueba exige que esa lista quede vacía (cero peticiones reales).
const { test, expect } = require('@playwright/test');
const { servirSinSriDeEmailjs } = require('./apoyo.cjs');

// Hosts ficticios, pero dentro de la CSP de la web (connect-src: *.workers.dev y api.emailjs.com);
// page.route los intercepta antes de salir a la red.
const PROXY = 'https://proxy-sidobe.invalido.workers.dev/quote';
const EMAILJS_ENVIO = 'https://api.emailjs.com/prueba-sidobe/send';
const CORS = { 'access-control-allow-origin': '*' };
const JSON_H = { ...CORS, 'content-type': 'application/json' };

/**
 * @param proxy  'ok' | 'fallback' | 'invalid' | 'sinWhatsapp' | 401 | 429 | 500 | 503 | 'red' | 'colgado'
 */
async function preparar(page, { proxy, emailOk = true }) {
  const reg = { proxy: [], email: [], bloqueadas: [] };
  // EmailJS se carga con SRI: se sirve index.html sin integrity para poder simularlo (ver apoyo.cjs).
  await servirSinSriDeEmailjs(page);
  await page.route(/^(?!http:\/\/127\.0\.0\.1)/, async (route) => {
    const req = route.request();
    const url = req.url();
    if (url.startsWith('data:') || url.startsWith('blob:')) return route.continue();
    if (url.includes('@emailjs/browser')) {
      const cuerpo = `window.emailjs = { init() {}, sendForm() { return Promise.resolve(); },
        send(s, t, p) { fetch('${EMAILJS_ENVIO}', { method: 'POST', body: JSON.stringify(p) });
          return ${emailOk ? 'Promise.resolve({ status: 200 })' : 'Promise.reject({ status: 400 })'}; } };`;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: cuerpo });
    }
    if (url.startsWith(PROXY)) {
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...CORS, 'access-control-allow-headers': 'content-type' } });
      reg.proxy.push(req.postDataJSON());
      if (proxy === 'colgado') return; // nunca responde: fuerza el tiempo agotado
      if (proxy === 'red') return route.abort('failed');
      if (proxy === 'ok') return route.fulfill({ status: 200, headers: JSON_H, body: '{"status":"ok"}' });
      if (proxy === 'fallback') return route.fulfill({ status: 200, headers: JSON_H, body: '{"status":"fallback","code":"WHATSAPP_FAILED"}' });
      // El Worker devuelve fallback cuando check-number dice que el número no tiene WhatsApp.
      if (proxy === 'sinWhatsapp') return route.fulfill({ status: 200, headers: JSON_H, body: '{"status":"fallback","code":"NO_WHATSAPP"}' });
      if (proxy === 'invalid') return route.fulfill({ status: 400, headers: JSON_H, body: '{"status":"invalid","code":"INVALID_PHONE"}' });
      return route.fulfill({ status: proxy, headers: JSON_H, body: '{}' });
    }
    if (url === EMAILJS_ENVIO) {
      reg.email.push(req.postDataJSON());
      return route.fulfill({ status: 200, body: '', headers: CORS });
    }
    if (url.includes('fonts.googleapis.com')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    if (url.includes('fonts.gstatic.com')) return route.fulfill({ status: 204, body: '' });
    reg.bloqueadas.push(`${req.method()} ${url}`);
    return route.abort('blockedbyclient');
  });
  // config.js trae PROXY_URL vacío: se sirve una copia con la URL simulada.
  await page.route('**/assets/js/config.js', async (route) => {
    const res = await route.fetch();
    const texto = (await res.text()).replace("PROXY_URL: ''", `PROXY_URL: '${PROXY}'`);
    await route.fulfill({ response: res, body: texto });
  });
  return reg;
}

async function completar(page, { consentir = true } = {}) {
  for (const opcion of ['App móvil', 'Mediano (varios módulos)', 'En 1 a 3 meses', 'De RD$25 mil a RD$150 mil']) {
    await page.getByLabel(opcion).check({ force: true });
    await page.getByRole('button', { name: 'Siguiente' }).click();
  }
  await page.locator('#cot-nombre').fill('Cliente de Prueba');
  await page.locator('#cot-telefono').fill('829-555-0100');
  await page.locator('#cot-correo').fill('cliente@ejemplo.test');
  if (consentir) await page.locator('#cot-consentimiento').check();
}

const enviar = (page) => page.getByRole('button', { name: 'Enviar solicitud' }).click();
const TITULO_CORREO = 'Enviado por correo, te contactaremos';

test.use({ viewport: { width: 375, height: 800 } });

async function esperarRespaldoCorreo(page, reg) {
  await expect(page.locator('#cot-exito-titulo')).toHaveText(TITULO_CORREO);
  await expect.poll(() => reg.email.length).toBe(1);
  expect(reg.email[0].mensaje).toContain('Proyecto: App móvil');
  expect(reg.proxy).toHaveLength(1);
  expect(reg.bloqueadas).toEqual([]);
}

test('ok: WhatsApp, sin correo; el cuerpo al proxy lleva el contrato completo', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'ok' });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por WhatsApp, revisa tu mensaje para confirmar');
  expect(reg.proxy).toHaveLength(1);
  expect(Object.keys(reg.proxy[0]).sort()).toEqual(['consent', 'email', 'name', 'phone', 'summary', 'website']);
  expect(reg.proxy[0]).toMatchObject({ name: 'Cliente de Prueba', phone: '+18295550100', email: 'cliente@ejemplo.test', consent: true, website: '' });
  expect(reg.proxy[0].summary.length).toBeLessThanOrEqual(1000);
  expect(reg.email).toHaveLength(0);
  expect(reg.bloqueadas).toEqual([]);
});

for (const codigo of [401, 429, 500, 503]) {
  test(`proxy ${codigo}: respaldo por EmailJS`, async ({ page }) => {
    const reg = await preparar(page, { proxy: codigo });
    await page.goto('/index.html');
    await completar(page);
    await enviar(page);
    await esperarRespaldoCorreo(page, reg);
  });
}

test('tiempo agotado (8 s sin respuesta): respaldo por EmailJS', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'colgado' });
  await page.clock.install();
  await page.goto('/index.html');
  // Se pausa el reloj falso: install() lo deja avanzar con el tiempo real y, bajo carga en
  // paralelo, los 8 s podían cumplirse solos antes de runFor. Pausado, solo avanza con runFor.
  const ahora = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(ahora + 1000);
  await completar(page);
  await enviar(page);
  await expect.poll(() => reg.proxy.length).toBe(1);
  // A los 7,9 s todavía se espera; no hay respaldo ni éxito.
  await page.clock.runFor(7900);
  await expect(page.locator('#cot-exito')).toBeHidden();
  expect(reg.email).toHaveLength(0);
  await page.clock.runFor(200);
  await esperarRespaldoCorreo(page, reg);
});

test('fallo de red del proxy: respaldo por EmailJS', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'red' });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await esperarRespaldoCorreo(page, reg);
});

test('número sin WhatsApp (el Worker responde fallback): respaldo por EmailJS', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'sinWhatsapp' });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await esperarRespaldoCorreo(page, reg);
});

test('status fallback con HTTP 200: respaldo por EmailJS', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'fallback' });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await esperarRespaldoCorreo(page, reg);
});

test('invalid: error de validación y NO se usa EmailJS', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'invalid' });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await expect(page.locator('#cot-fallo')).toBeVisible();
  await expect(page.locator('#cot-fallo-texto')).toContainText('Revisa los datos');
  await expect(page.locator('#cot-exito')).toBeHidden();
  await page.waitForTimeout(300);
  expect(reg.proxy).toHaveLength(1);
  expect(reg.email).toHaveLength(0);
  expect(reg.bloqueadas).toEqual([]);
});

test('ambos canales fallan (proxy 500 y EmailJS rechaza): error y ninguna pantalla de éxito', async ({ page }) => {
  const reg = await preparar(page, { proxy: 500, emailOk: false });
  await page.goto('/index.html');
  await completar(page);
  await enviar(page);
  await expect(page.locator('#cot-fallo')).toBeVisible();
  await expect(page.locator('#cot-fallo-texto')).toContainText('No pudimos enviar');
  await expect(page.locator('#cot-exito')).toBeHidden();
  expect(reg.proxy).toHaveLength(1);
  expect(reg.bloqueadas).toEqual([]);
});

test('sin consentimiento no sale ninguna petición', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'ok' });
  await page.goto('/index.html');
  await completar(page, { consentir: false });
  await enviar(page);
  await expect(page.locator('[data-error-for="consentimiento"]')).toBeVisible();
  await page.waitForTimeout(300);
  expect(reg.proxy).toHaveLength(0);
  expect(reg.email).toHaveLength(0);
  expect(reg.bloqueadas).toEqual([]);
});

test('honeypot lleno: no sale ninguna petición', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'ok' });
  await page.goto('/index.html');
  await completar(page);
  await page.locator('#cot-website').evaluate((el) => { el.value = 'spam'; });
  await enviar(page);
  await expect(page.locator('#cot-exito')).toBeHidden();
  await page.waitForTimeout(300);
  expect(reg.proxy).toHaveLength(0);
  expect(reg.email).toHaveLength(0);
  expect(reg.bloqueadas).toEqual([]);
});

for (const proxy of ['ok', 500]) {
  test(`«Continuar por WhatsApp» con el resumen codificado (proxy ${proxy})`, async ({ page }) => {
    const reg = await preparar(page, { proxy });
    await page.goto('/index.html');
    await completar(page);
    await page.locator('#cot-nombre').fill('Ana & Pepe #1 ñandú');
    await enviar(page);
    await expect(page.locator('#cot-exito')).toBeVisible();
    const enlace = page.getByRole('link', { name: 'Continuar por WhatsApp' });
    const href = await enlace.getAttribute('href');
    expect(href.startsWith('https://wa.me/18297817899?text=')).toBe(true);
    const codificado = href.split('?text=')[1];
    expect(codificado).not.toMatch(/[ &#]/); // nada sin codificar
    expect(codificado).toContain('%26'); // &
    expect(codificado).toContain('%23'); // #
    const resumen = decodeURIComponent(codificado);
    expect(resumen).toContain('Ana & Pepe #1 ñandú');
    expect(resumen).toContain('App móvil');
    await expect(page.locator('#cot-resumen')).toHaveText(resumen);
    await expect(enlace).toHaveAttribute('target', '_blank');
    await expect(enlace).toHaveAttribute('rel', /noopener/);
    expect(reg.bloqueadas).toEqual([]);
  });
}

test('Contacto: enlaces de WhatsApp e Instagram', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'ok' });
  await page.goto('/index.html');
  const footer = page.locator('#footer');
  await expect(footer.locator('a[href="https://wa.me/18297817899"]')).toHaveCount(1);
  await expect(footer.locator('a[href="https://instagram.com/koobsol"]')).toHaveCount(1);
  expect(reg.bloqueadas).toEqual([]);
});

test('el bloqueo funciona: una petición a un dominio no simulado se aborta y se registra', async ({ page }) => {
  const reg = await preparar(page, { proxy: 'ok' });
  await page.goto('/index.html');
  // Host permitido por la CSP (si no, el navegador lo corta antes y el route no lo vería) pero sin simular.
  const url = 'https://no-simulado.invalido.workers.dev/x';
  const resultado = await page.evaluate((u) => fetch(u).then(() => 'pasó', () => 'bloqueada'), url);
  expect(resultado).toBe('bloqueada');
  expect(reg.bloqueadas).toEqual([`GET ${url}`]);
});
