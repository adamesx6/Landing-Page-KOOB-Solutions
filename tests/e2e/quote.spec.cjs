// T4: cotizador por pasos en Chromium. Proxy y EmailJS simulados con page.route / init script.
// No se envía ningún mensaje real. La URL del proxy es ficticia y se inyecta antes de cargar la página.
const { test, expect } = require('@playwright/test');

const PROXY = 'https://proxy.invalido.test/quote';

async function preparar(page, { proxy, emailOk = true }) {
  const peticiones = { proxy: [], email: [] };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const url = route.request().url();
    if (url.includes('@emailjs/browser')) {
      // EmailJS simulado: registra el envío y responde ok o error.
      const cuerpo = `window.emailjs = { init() {}, sendForm() { return Promise.resolve(); },
        send(s, t, p) { fetch('https://emailjs.invalido.test/send', { method: 'POST', body: JSON.stringify(p) });
          return ${emailOk ? 'Promise.resolve({ status: 200 })' : 'Promise.reject({ status: 400 })'}; } };`;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: cuerpo });
    }
    if (url === PROXY) {
      peticiones.proxy.push(route.request().postDataJSON());
      if (proxy === 'ok') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}', headers: { 'access-control-allow-origin': '*' } });
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}', headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.includes('emailjs.invalido.test')) {
      peticiones.email.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, body: '', headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.includes('fonts.googleapis.com')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 204, body: '' });
  });
  // config.js define KOOB_CONFIG congelado con PROXY_URL vacío: se sirve una copia con la URL simulada.
  await page.route('**/assets/js/config.js', async (route) => {
    const res = await route.fetch();
    const texto = (await res.text()).replace("PROXY_URL: ''", `PROXY_URL: '${PROXY}'`);
    await route.fulfill({ response: res, body: texto });
  });
  await page.goto('/index.html');
  return peticiones;
}

async function elegirYAvanzar(page) {
  for (const opcion of ['App móvil', 'Mediano (varios módulos)', 'En 1 a 3 meses', 'Prefiero que me orienten']) {
    await page.getByLabel(opcion).check({ force: true });
    await page.getByRole('button', { name: 'Siguiente' }).click();
  }
}

async function datos(page, { consentir = true } = {}) {
  await page.locator('#cot-nombre').fill('Cliente de Prueba');
  await page.locator('#cot-telefono').fill('829-555-0100');
  await page.locator('#cot-correo').fill('cliente@ejemplo.test');
  if (consentir) await page.locator('#cot-consentimiento').check();
}

test.use({ viewport: { width: 375, height: 800 } });

test('no se avanza con campos vacíos o inválidos y se muestra el error', async ({ page }) => {
  await preparar(page, { proxy: 'ok' });
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.locator('[data-error-for="tipo"]')).toBeVisible();
  await expect(page.locator('#cot-paso-texto')).toHaveText('Paso 1 de 5');
  await elegirYAvanzar(page);
  await expect(page.locator('#cot-paso-texto')).toHaveText('Paso 5 de 5');
  await page.locator('#cot-telefono').fill('829-78');
  await page.locator('#cot-correo').fill('no-es-correo');
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  for (const campo of ['nombre', 'telefono', 'correo', 'consentimiento']) {
    await expect(page.locator(`[data-error-for="${campo}"]`)).toBeVisible();
  }
  await expect(page.locator('#cot-exito')).toBeHidden();
  await expect(page.locator('#cot-enviando')).toBeHidden();
});

test('sin consentimiento no se envía ninguna petición', async ({ page }) => {
  const p = await preparar(page, { proxy: 'ok' });
  await elegirYAvanzar(page);
  await datos(page, { consentir: false });
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('[data-error-for="consentimiento"]')).toContainText('Marca la casilla');
  await page.waitForTimeout(300);
  expect(p.proxy).toHaveLength(0);
  expect(p.email).toHaveLength(0);
});

test('proxy ok: enviado por WhatsApp y enlace wa.me con el resumen', async ({ page }) => {
  const p = await preparar(page, { proxy: 'ok' });
  await elegirYAvanzar(page);
  await datos(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por WhatsApp, revisa tu mensaje para confirmar');
  expect(p.proxy).toHaveLength(1);
  expect(p.proxy[0]).toMatchObject({ phone: '+18295550100', consent: true, website: '' });
  expect(p.email).toHaveLength(0);
  const href = await page.getByRole('link', { name: 'Continuar por WhatsApp' }).getAttribute('href');
  expect(href.startsWith('https://wa.me/18297817899?text=')).toBe(true);
  const resumen = decodeURIComponent(href.split('?text=')[1]);
  expect(resumen).toContain('App móvil');
  expect(resumen).toContain('Cliente de Prueba');
  await expect(page.locator('#cot-resumen')).toHaveText(resumen);
});

test('proxy 500 y EmailJS ok: enviado por correo, con el botón de WhatsApp', async ({ page }) => {
  const p = await preparar(page, { proxy: 'error', emailOk: true });
  await elegirYAvanzar(page);
  await datos(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por correo, te contactaremos');
  await expect(page.getByRole('link', { name: 'Continuar por WhatsApp' })).toBeVisible();
  await expect.poll(() => p.email.length).toBe(1);
  expect(p.email[0].mensaje).toContain('Proyecto: App móvil');
});

test('ambos fallan: error con reintentar, que vuelve a intentar', async ({ page }) => {
  const p = await preparar(page, { proxy: 'error', emailOk: false });
  await elegirYAvanzar(page);
  await datos(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#cot-fallo')).toBeVisible();
  await expect(page.locator('#cot-fallo')).toContainText('No pudimos enviar');
  await page.getByRole('button', { name: 'Reintentar' }).click();
  await expect(page.locator('#cot-fallo')).toBeVisible();
  expect(p.proxy).toHaveLength(2);
});

test('honeypot lleno: no sale ninguna petición', async ({ page }) => {
  const p = await preparar(page, { proxy: 'ok' });
  await elegirYAvanzar(page);
  await datos(page);
  await page.locator('#cot-website').evaluate((el) => { el.value = 'spam'; });
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#cot-fallo')).toBeVisible();
  expect(p.proxy).toHaveLength(0);
  expect(p.email).toHaveLength(0);
});
