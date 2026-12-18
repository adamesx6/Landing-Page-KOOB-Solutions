// T9: móvil/tablet/escritorio, sin conexión, accesibilidad básica y rendimiento básico en Chromium.
// Recursos externos (Google Fonts, EmailJS CDN) y el proxy son simulados: no hay red ni claves reales.
const { test, expect } = require('@playwright/test');

const PROXY = 'https://proxy.invalido.test/quote';
const VISTAS = [
  { nombre: 'móvil 375x667', ancho: 375, alto: 667 },
  { nombre: 'tablet 768', ancho: 768, alto: 1024 },
  { nombre: 'escritorio 1280', ancho: 1280, alto: 800 },
];

// UMBRALES de rendimiento (servidor local, sin red real). Se documentan aquí a propósito.
// Peso de la carga inicial (bytes de los recursos locales descargados hasta el evento load;
// las imágenes lazy fuera de pantalla no cuentan): 4 MB. El margen detecta imágenes o librerías
// nuevas muy pesadas.
const PESO_MAX_BYTES = 4 * 1024 * 1024;
// Tiempo hasta el evento load en localhost: 5 s (holgado para evitar falsos positivos en CI lento).
const CARGA_MAX_MS = 5000;

async function simular(page) {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
    const url = route.request().url();
    if (url.includes('@emailjs/browser')) {
      return route.fulfill({
        status: 200,
        contentType: 'text/javascript',
        body: `window.emailjs = { init() {}, sendForm() { return fetch('${PROXY}-email'); },
          send(s, t, p) { return fetch('${PROXY}-email', { method: 'POST', body: JSON.stringify(p) }); } };`,
      });
    }
    // El proxy ficticio y su respaldo fallan como una red caída, salvo que la prueba los sustituya.
    if (url.includes('invalido.test')) return route.abort('connectionfailed');
    if (url.includes('fonts.googleapis.com')) return route.fulfill({ status: 200, contentType: 'text/css', body: '' });
    return route.fulfill({ status: 204, body: '' });
  });
  // config.js congela PROXY_URL vacío: se sirve una copia con la URL ficticia.
  await page.route('**/assets/js/config.js', async (route) => {
    const res = await route.fetch();
    const texto = (await res.text()).replace("PROXY_URL: ''", `PROXY_URL: '${PROXY}'`);
    await route.fulfill({ response: res, body: texto });
  });
}

for (const v of VISTAS) {
  test.describe(`vista ${v.nombre}`, () => {
    test.use({ viewport: { width: v.ancho, height: v.alto } });

    test('sin scroll horizontal ni excepciones', async ({ page }) => {
      const errores = [];
      page.on('pageerror', (e) => errores.push(e.message));
      await simular(page);
      await page.goto('/index.html');
      await page.waitForLoadState('load');
      const m = await page.evaluate(() => ({
        sw: document.documentElement.scrollWidth,
        cw: document.documentElement.clientWidth,
        bw: document.body.scrollWidth,
      }));
      expect(m.sw).toBeLessThanOrEqual(m.cw);
      expect(m.bw).toBeLessThanOrEqual(m.cw);
      expect(errores).toEqual([]);
    });

    test('botón flotante de WhatsApp visible, dentro de pantalla y con tamaño táctil', async ({ page }) => {
      await simular(page);
      await page.goto('/index.html');
      const b = page.locator('#whatsapp-flotante');
      await expect(b).toBeVisible();
      const caja = await b.boundingBox();
      expect(caja.width).toBeGreaterThanOrEqual(44);
      expect(caja.height).toBeGreaterThanOrEqual(44);
      expect(caja.x).toBeGreaterThanOrEqual(0);
      expect(caja.x + caja.width).toBeLessThanOrEqual(v.ancho);
      expect(caja.y + caja.height).toBeLessThanOrEqual(v.alto);
      expect(await b.getAttribute('href')).toContain('wa.me/18297817899');
    });

    test('menú utilizable', async ({ page }) => {
      await simular(page);
      await page.goto('/index.html');
      const toggle = page.locator('.mobile-nav-toggle');
      if (v.ancho < 992) {
        await expect(toggle).toBeVisible();
        await toggle.click();
        const enlace = page.locator('#navbar a[href="#footer"]').first();
        await expect(enlace).toBeVisible();
        await enlace.click();
        await expect(page.locator('#navbar.navbar-mobile')).toHaveCount(0);
      } else {
        await expect(page.locator('#navbar a').first()).toBeVisible();
      }
    });

    test('cotizador utilizable: se avanza de paso sin desbordar', async ({ page }) => {
      await simular(page);
      await page.goto('/index.html');
      await page.locator('#cotizador').scrollIntoViewIfNeeded();
      await page.getByLabel('Aplicación web').check({ force: true });
      const sig = page.getByRole('button', { name: 'Siguiente' });
      await expect(sig).toBeVisible();
      const caja = await sig.boundingBox();
      expect(caja.x + caja.width).toBeLessThanOrEqual(v.ancho);
      await sig.click();
      await expect(page.getByLabel('Mediano (varios módulos)')).toBeAttached();
      await expect(page.locator('[data-error-for="tipo"]')).toBeHidden();
    });
  });
}

test.describe('sin conexión', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('el cotizador muestra el error con reintento y no hay excepciones', async ({ page, context }) => {
    const excepciones = [];
    page.on('pageerror', (e) => excepciones.push(e.message));
    await simular(page);
    await page.goto('/index.html');
    await page.waitForLoadState('load');
    await context.setOffline(true);

    const opciones = ['App móvil', 'Mediano (varios módulos)', 'En 1 a 3 meses', 'De RD$25 mil a RD$150 mil'];
    for (let i = 0; i < opciones.length; i++) {
      await expect(page.getByText(opciones[i], { exact: true })).toBeVisible(); // el paso ya se mostró
      await page.getByLabel(opciones[i]).check({ force: true });
      await page.getByRole('button', { name: 'Siguiente' }).click();
    }
    await expect(page.locator('#cot-nombre')).toBeVisible();
    await page.locator('#cot-nombre').fill('Cliente de Prueba');
    await page.locator('#cot-telefono').fill('829-555-0100');
    await page.locator('#cot-correo').fill('cliente@ejemplo.test');
    await page.locator('#cot-consentimiento').check();
    await page.locator('#cot-enviar').click();

    const fallo = page.locator('#cot-fallo');
    await expect(fallo).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#cot-fallo-texto')).not.toBeEmpty();
    await expect(page.locator('#cot-reintentar')).toBeVisible();
    await expect(page.locator('#cot-whatsapp-error')).toHaveAttribute('href', /wa\.me\/18297817899/);

    // Reintento sin red: vuelve a mostrar el error sin romperse.
    await page.locator('#cot-reintentar').click();
    await expect(fallo).toBeVisible({ timeout: 15000 });

    // Vuelve la red: el reintento funciona (proxy simulado).
    await page.route(`${PROXY}**`, (r) => r.fulfill({
      status: 200,
      contentType: 'application/json',
      body: '{"status":"ok"}',
      headers: { 'access-control-allow-origin': '*' },
    }));
    await context.setOffline(false);
    await page.locator('#cot-reintentar').click();
    await expect(page.locator('#cot-exito')).toBeVisible({ timeout: 15000 });
    expect(excepciones).toEqual([]);
  });

  test('interactuar con la página sin conexión no lanza excepciones', async ({ page, context }) => {
    const excepciones = [];
    page.on('pageerror', (e) => excepciones.push(e.message));
    await simular(page);
    await page.goto('/index.html');
    await context.setOffline(true);
    await page.locator('.mobile-nav-toggle').click();
    await page.locator('#whatsapp-flotante').scrollIntoViewIfNeeded();
    await page.locator('#cotizador').scrollIntoViewIfNeeded();
    expect(excepciones).toEqual([]);
  });
});

test.describe('accesibilidad', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test.beforeEach(async ({ page }) => {
    await simular(page);
    await page.goto('/index.html');
  });

  test('todas las imágenes tienen alt', async ({ page }) => {
    const sinAlt = await page.$$eval('img', (is) => is.filter((i) => !i.hasAttribute('alt')).map((i) => i.getAttribute('src')));
    expect(sinAlt).toEqual([]);
  });

  test('todo input, select y textarea tiene label o aria-label', async ({ page }) => {
    const sin = await page.$$eval('input:not([type=hidden]), select, textarea', (els) => els.filter((e) => {
      if (getComputedStyle(e.closest('.form-group') || e).display === 'none') return false; // campos ocultos
      if (e.getAttribute('aria-label') || e.getAttribute('aria-labelledby')) return false;
      return !(e.labels && e.labels.length);
    }).map((e) => e.id || e.name));
    expect(sin).toEqual([]);
  });

  test('hay un único h1', async ({ page }) => {
    await expect(page.locator('h1')).toHaveCount(1);
    expect(await page.$$eval('h1,h2,h3,h4,h5,h6', (hs) => Number(hs[0].tagName[1]))).toBe(1);
  });

  // DEFECTO CONOCIDO (informe T9): el portafolio y el pie saltan de h2 a h4. Se espera el fallo hasta corregirlo.
  test.fail('la jerarquía de encabezados no salta niveles', async ({ page }) => {
    const niveles = await page.$$eval('h1,h2,h3,h4,h5,h6', (hs) => hs.map((h) => Number(h.tagName[1])));
    niveles.forEach((n, i) => { if (i) expect(n - niveles[i - 1]).toBeLessThanOrEqual(1); });
  });

  test('foco visible al tabular y el menú se recorre en orden', async ({ page }) => {
    const sinFoco = [];
    const hrefs = [];
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const r = await page.evaluate(() => {
        const e = document.activeElement;
        const s = getComputedStyle(e);
        const visible = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
        return { tag: e.tagName, href: e.getAttribute('href'), visible, ancho: e.getBoundingClientRect().width };
      });
      if (r.ancho > 0 && !r.visible) sinFoco.push(`${r.tag} ${r.href}`);
      if (r.tag === 'A' && r.href && r.href.startsWith('#') && hrefs[hrefs.length - 1] !== r.href) hrefs.push(r.href);
    }
    expect(sinFoco).toEqual([]);
    const orden = await page.$$eval('#navbar a[href^="#"]', (as) => as.map((a) => a.getAttribute('href')));
    const recorridos = hrefs.filter((h) => orden.includes(h));
    expect(recorridos.length).toBeGreaterThan(2);
    expect(recorridos).toEqual(orden.slice(0, recorridos.length));
  });

  test('no se usan tabindex positivos', async ({ page }) => {
    expect(await page.locator('[tabindex]:not([tabindex="0"]):not([tabindex^="-"])').count()).toBe(0);
  });

  // DEFECTO CONOCIDO (informe T9): «Enviar Mensaje» del formulario de contacto tiene contraste 3.10:1. Se espera el fallo hasta corregirlo.
  test.fail('contraste de texto mínimo 4.5:1 (3:1 en texto grande; fondos sólidos)', async ({ page }) => {
    const fallos = await page.evaluate(() => {
      const parse = (c) => {
        const m = c.match(/[\d.]+/g).map(Number);
        return { r: m[0], g: m[1], b: m[2], a: m.length > 3 ? m[3] : 1 };
      };
      const lum = ({ r, g, b }) => {
        const f = (x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
      };
      const mezcla = (f, b) => ({ r: f.r * f.a + b.r * (1 - f.a), g: f.g * f.a + b.g * (1 - f.a), b: f.b * f.a + b.b * (1 - f.a), a: 1 });
      const fondo = (el) => {
        for (let e = el; e; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (s.backgroundImage !== 'none') return null; // degradados o imágenes: no medible
          const c = parse(s.backgroundColor);
          if (c.a === 1) return c;
          if (c.a > 0) { const base = fondo(e.parentElement); return base && mezcla(c, base); }
        }
        return { r: 255, g: 255, b: 255, a: 1 };
      };
      const malos = [];
      const vistos = new Set();
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!n.textContent.trim()) continue;
        const el = n.parentElement;
        if (vistos.has(el) || el.closest('[hidden],[aria-hidden="true"],script,style,noscript')) continue;
        vistos.add(el);
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (s.visibility === 'hidden' || s.display === 'none' || !r.width || !r.height) continue;
        let oculto = false; // opacidad 0 propia o heredada (p. ej. la capa del portafolio que solo aparece al pasar el cursor)
        for (let e = el; e; e = e.parentElement) if (parseFloat(getComputedStyle(e).opacity) === 0) oculto = true;
        if (oculto) continue;
        const bg = fondo(el);
        if (!bg) continue;
        const fg = parse(s.color);
        const f = fg.a < 1 ? mezcla(fg, bg) : fg;
        const [a, b] = [lum(f), lum(bg)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        const grande = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.66 && Number(s.fontWeight) >= 700);
        if (ratio < (grande ? 3 : 4.5)) malos.push(`${el.tagName}.${el.className} "${n.textContent.trim().slice(0, 30)}" ${ratio.toFixed(2)}`);
      }
      return malos;
    });
    expect(fallos).toEqual([]);
  });
});

test.describe('rendimiento básico', () => {
  test.use({ viewport: { width: 375, height: 667 } });

  test('peso de la carga inicial y tiempo de carga dentro del umbral', async ({ page }) => {
    let bytes = 0;
    const pendientes = [];
    page.on('response', (r) => {
      if (!r.url().startsWith('http://127.0.0.1')) return;
      pendientes.push(r.body().then((b) => { bytes += b.length; }).catch(() => {}));
    });
    await simular(page);
    const t0 = Date.now();
    await page.goto('/index.html', { waitUntil: 'load' });
    const ms = Date.now() - t0;
    await Promise.all(pendientes);
    console.log(`peso inicial: ${(bytes / 1024).toFixed(0)} KB, carga: ${ms} ms`);
    expect(bytes).toBeLessThanOrEqual(PESO_MAX_BYTES);
    expect(ms).toBeLessThanOrEqual(CARGA_MAX_MS);
  });

  test('las imágenes fuera de la pantalla inicial usan loading="lazy"', async ({ page }) => {
    await simular(page);
    await page.goto('/index.html');
    const eager = await page.$$eval('img', (is) => is
      .filter((i) => i.getBoundingClientRect().top > window.innerHeight && i.loading !== 'lazy')
      .map((i) => i.getAttribute('src')));
    expect(eager).toEqual([]);
  });
});
