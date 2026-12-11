// T7: la página carga con la CSP sin errores de consola ni violaciones, y la CSP bloquea lo no permitido.
// Los recursos externos se simulan: no se contacta con ningún servicio real.
const { test, expect } = require('@playwright/test');

const EMAILJS_SIMULADO = 'window.emailjs = { init() {}, send() { return Promise.resolve(); } };';

async function simularExternos(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => {
    const url = route.request().url();
    if (url.includes('@emailjs/browser')) {
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: EMAILJS_SIMULADO });
    }
    if (url.includes('fonts.googleapis.com')) {
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    }
    return route.fulfill({ status: 204, body: '' });
  });
}

test('la página carga con la CSP sin errores de bloqueo', async ({ page }) => {
  const problemas = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || /content security policy|refused to/i.test(m.text())) problemas.push(m.text());
  });
  page.on('pageerror', (e) => problemas.push(e.message));
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window.__violaciones = window.__violaciones || []).push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  await simularExternos(page);
  await page.goto('/index.html');
  await page.waitForLoadState('load');
  await page.locator('#cotizador').scrollIntoViewIfNeeded();

  expect(await page.evaluate(() => window.__violaciones || [])).toEqual([]);
  expect(problemas).toEqual([]);
  // Los scripts de la web siguen funcionando con la CSP.
  expect(await page.evaluate(() => typeof window.KoobQuoteSender)).toBe('object');
  expect(await page.evaluate(() => typeof window.emailjs)).toBe('object');
});

test('la CSP bloquea scripts en línea y conexiones a orígenes no permitidos', async ({ page }) => {
  await simularExternos(page);
  await page.goto('/index.html');
  const resultado = await page.evaluate(async () => {
    const violaciones = [];
    document.addEventListener('securitypolicyviolation', (e) => violaciones.push(e.violatedDirective));
    const s = document.createElement('script');
    s.textContent = 'window.__inline = true';
    document.head.appendChild(s);
    let conexion = 'permitida';
    try {
      await fetch('https://malo.example/x', { mode: 'no-cors' });
    } catch {
      conexion = 'bloqueada';
    }
    await new Promise((r) => setTimeout(r, 50));
    return { inline: window.__inline === true, conexion, violaciones };
  });
  expect(resultado.inline).toBe(false);
  expect(resultado.conexion).toBe('bloqueada');
  expect(resultado.violaciones.join(' ')).toMatch(/script-src/);
  expect(resultado.violaciones.join(' ')).toMatch(/connect-src/);
});
