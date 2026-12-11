// T3: la landing rediseñada en Chromium a 375, 768 y 1280 px.
// Los recursos externos (Google Fonts y EmailJS por CDN) se simulan: la prueba no depende de la red
// ni usa claves reales. El simulacro de EmailJS no envía nada.
const { test, expect } = require('@playwright/test');
// index.html lleva SRI en EmailJS: el simulacro solo carga en una copia sin integrity (ver apoyo.cjs).
const { servirSinSriDeEmailjs } = require('./apoyo.cjs');

const ANCHOS = [375, 768, 1280];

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

// Relación de contraste WCAG entre dos colores rgb()/rgba() opacos.
function contraste(a, b) {
  const lum = (c) => {
    const [r, g, bl] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number)
      .map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

for (const ancho of ANCHOS) {
  test.describe(`${ancho} px`, () => {
    test.use({ viewport: { width: ancho, height: 900 } });

    test('sin scroll horizontal y sin errores de consola', async ({ page }) => {
      const errores = await prepararPagina(page);
      await page.goto('/index.html', { waitUntil: 'load' });
      // Recorre la página para que AOS y el menú fijo apliquen todas sus animaciones.
      const alto = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y <= alto; y += 400) {
        await page.evaluate((v) => window.scrollTo(0, v), y);
        await page.waitForTimeout(30);
      }
      await page.waitForTimeout(1200);
      const anchoDoc = await page.evaluate(() => Math.max(
        document.documentElement.scrollWidth, document.body.scrollWidth));
      expect(anchoDoc, 'ancho del documento').toBeLessThanOrEqual(ancho);
      expect(errores).toEqual([]);
    });

    test('hero con el mensaje y botones visibles', async ({ page }) => {
      await prepararPagina(page);
      await page.goto('/index.html');
      const hero = page.locator('#hero');
      await expect(hero.locator('.chip')).toHaveText('Software Factory');
      await expect(hero.locator('h1')).toContainText('Software a la medida');
      await expect(hero.getByText(/software a la medida/)).toBeVisible();
      for (const nombre of ['Cotiza tu proyecto', 'Escríbenos por WhatsApp']) {
        const boton = hero.getByRole('link', { name: nombre });
        await expect(boton).toBeVisible();
        const caja = await boton.boundingBox();
        expect(caja.height, `${nombre}: alto táctil`).toBeGreaterThanOrEqual(48);
        expect(caja.x + caja.width).toBeLessThanOrEqual(ancho);
      }
      await expect(page.locator('#about')).toContainText('Software Factory');
      await expect(page.locator('#about')).toContainText('software a la medida');
    });

    test('contraste ≥ 4.5:1 en el texto y los botones del hero', async ({ page }) => {
      await prepararPagina(page);
      await page.goto('/index.html');
      const medidas = await page.evaluate(() => {
        const cs = (sel) => getComputedStyle(document.querySelector(sel));
        const fondoHero = cs('#hero').backgroundColor;
        return [
          ['h1', cs('#hero h1').color, fondoHero],
          ['h1 sobre blanco (inicio del degradado)', cs('#hero h1').color, 'rgb(255, 255, 255)'],
          ['texto', cs('#hero .hero-texto').color, fondoHero],
          ['texto sobre blanco', cs('#hero .hero-texto').color, 'rgb(255, 255, 255)'],
          ['chip', cs('#hero .chip').color, cs('#hero .chip').backgroundColor],
          ['botón primario', cs('#hero .btn-koob-primario').color, cs('#hero .btn-koob-primario').backgroundColor],
          ['botón WhatsApp', cs('#hero .btn-koob-whatsapp').color, cs('#hero .btn-koob-whatsapp').backgroundColor],
        ];
      });
      for (const [nombre, texto, fondo] of medidas) {
        const r = contraste(texto, fondo);
        expect(r, `${nombre}: ${texto} sobre ${fondo}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}

test.describe('375 px: teclado y menú', () => {
  test.use({ viewport: { width: 375, height: 800 } });

  test('el primer Tab muestra «Saltar al contenido» y el menú se abre con teclado', async ({ page }) => {
    await prepararPagina(page);
    await page.goto('/index.html');
    await page.keyboard.press('Tab');
    const salto = page.getByRole('link', { name: 'Saltar al contenido' });
    await expect(salto).toBeFocused();
    await expect(salto).toBeInViewport();
    const anillo = await salto.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(anillo).toBe('solid');

    const menu = page.getByRole('button', { name: 'Abrir o cerrar el menú' });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#navbar')).toHaveClass(/navbar-mobile/);
    await expect(page.locator('#navbar').getByRole('link', { name: 'Servicios' })).toBeVisible();
  });
});

test.describe('1280 px: portafolio', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('los filtros del portafolio siguen funcionando', async ({ page }) => {
    await prepararPagina(page);
    await page.goto('/index.html', { waitUntil: 'load' });
    const items = page.locator('#portfolio .portfolio-item');
    await expect(items).toHaveCount(7);
    await page.locator('#portfolio-flters li', { hasText: 'Apps web' }).click();
    await expect(page.locator('#portfolio .portfolio-item.filter-app').first()).toBeVisible();
    await expect.poll(() => page.locator('#portfolio .portfolio-item.filter-web')
      .evaluateAll((els) => els.every((el) => getComputedStyle(el).display === 'none'))).toBe(true);
    await page.locator('#portfolio-flters li', { hasText: 'Todos' }).click();
    await expect.poll(() => items.evaluateAll((els) => els.filter((el) => getComputedStyle(el).display !== 'none').length))
      .toBe(7);
  });
});
