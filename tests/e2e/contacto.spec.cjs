// T5: contacto por WhatsApp e Instagram y botón flotante de WhatsApp en Chromium (375 y 1280 px).
// Los recursos externos se simulan y ningún enlace externo se llega a abrir ni se envía nada.
const { test, expect } = require('@playwright/test');
// index.html lleva SRI en EmailJS: el simulacro solo carga en una copia sin integrity (ver apoyo.cjs).
const { servirSinSriDeEmailjs } = require('./apoyo.cjs');

const WA = 'https://wa.me/18297817899';
const WA_TEXTO = `${WA}?text=`;
const IG = 'https://instagram.com/koobsol';

const EMAILJS_SIMULADO = 'window.emailjs = { init() {}, sendForm() { return Promise.resolve(); } };';

async function prepararPagina(page) {
  await servirSinSriDeEmailjs(page);
  const errores = [];
  page.on('console', (m) => { if (m.type() === 'error') errores.push(`consola: ${m.text()}`); });
  page.on('pageerror', (e) => errores.push(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => errores.push(`petición fallida: ${r.url()}`));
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
  return errores;
}

// Dos cajas se solapan si comparten área (los bordes que solo se tocan no cuentan).
function solapan(a, b) {
  return !(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y);
}

for (const ancho of [375, 1280]) {
  test.describe(`${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: 900 } });

    test('la sección Contacto (footer) enlaza WhatsApp e Instagram', async ({ page }) => {
      const errores = await prepararPagina(page);
      await page.goto('/index.html');
      const footer = page.locator('#footer');

      const wa = footer.locator(`a[href="${WA}"]`);
      await expect(wa).toHaveCount(1);
      await expect(wa).toHaveText('WhatsApp 829-781-7899');
      await expect(wa).toHaveAttribute('target', '_blank');
      await expect(wa).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(wa.locator('xpath=preceding-sibling::i[contains(@class,"bi-whatsapp")]')).toHaveCount(1);

      const ig = footer.locator(`a[href="${IG}"]`);
      await expect(ig).toHaveCount(1);
      await expect(ig).toHaveText('Instagram @koobsol');
      await expect(ig).toHaveAttribute('target', '_blank');
      await expect(ig).toHaveAttribute('rel', 'noopener noreferrer');
      await expect(ig.locator('xpath=preceding-sibling::i[contains(@class,"bi-instagram")]')).toHaveCount(1);

      await footer.scrollIntoViewIfNeeded();
      await expect(wa).toBeVisible();
      await expect(ig).toBeVisible();
      expect(errores).toEqual([]);
    });

    test('el botón flotante está visible, abre wa.me con texto y no se solapa con «volver arriba»', async ({ page }) => {
      await prepararPagina(page);
      await page.goto('/index.html');
      const flotante = page.locator('#whatsapp-flotante');
      await expect(flotante).toBeVisible();
      await expect(flotante).toBeInViewport();

      const href = await flotante.getAttribute('href');
      expect(href.startsWith(WA_TEXTO), href).toBe(true);
      expect(decodeURIComponent(href.slice(WA_TEXTO.length)).length).toBeGreaterThan(0);

      const caja = await flotante.boundingBox();
      expect(caja.width).toBe(56);
      expect(caja.height).toBeGreaterThanOrEqual(48);
      expect(caja.x + caja.width).toBeLessThanOrEqual(ancho);

      // Con la página desplazada, «volver arriba» aparece y debe quedar fuera del botón de WhatsApp.
      await page.evaluate(() => window.scrollTo(0, 400));
      const volver = page.locator('.back-to-top');
      await expect(volver).toHaveClass(/active/);
      await expect(volver).toBeInViewport();
      expect(solapan(await volver.boundingBox(), await flotante.boundingBox())).toBe(false);
    });
  });
}

test.describe('375 px: el botón flotante no tapa «Siguiente» del cotizador', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('sube mientras se ve el cotizador y no se solapa con «Siguiente»', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // sin transición: las cajas son estables
    await prepararPagina(page);
    await page.goto('/index.html');
    const flotante = page.locator('#whatsapp-flotante');
    const siguiente = page.locator('#cot-siguiente');

    await siguiente.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await expect(siguiente).toBeVisible();
    await expect(flotante).toHaveClass(/whatsapp-flotante--elevado/);
    expect(solapan(await siguiente.boundingBox(), await flotante.boundingBox())).toBe(false);
  });

  test('vuelve a su posición al salir del cotizador', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await prepararPagina(page);
    await page.goto('/index.html');
    await page.locator('#cot-siguiente').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    const flotante = page.locator('#whatsapp-flotante');
    await expect(flotante).toHaveClass(/whatsapp-flotante--elevado/);
    await page.locator('#hero').evaluate((el) => el.scrollIntoView());
    await expect(flotante).not.toHaveClass(/whatsapp-flotante--elevado/);
  });
});

test.describe('1280 px: el botón flotante no se eleva en escritorio', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('dentro del cotizador sigue en la esquina inferior derecha (24 px)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await prepararPagina(page);
    await page.goto('/index.html');
    await page.locator('#cot-siguiente').evaluate((el) => el.scrollIntoView({ block: 'end' }));
    const flotante = page.locator('#whatsapp-flotante');
    await expect(flotante).toBeVisible();
    await expect(flotante).not.toHaveClass(/whatsapp-flotante--elevado/);
    const caja = await flotante.boundingBox();
    expect(Math.round(1280 - (caja.x + caja.width))).toBe(24);
    expect(Math.round(900 - (caja.y + caja.height))).toBe(24);
  });
});
