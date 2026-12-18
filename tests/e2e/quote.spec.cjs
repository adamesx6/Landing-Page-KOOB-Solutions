// T4: cotizador por pasos en Chromium. Proxy y EmailJS simulados con page.route / init script.
// No se envía ningún mensaje real. La URL del proxy es ficticia y se inyecta antes de cargar la página.
const { test, expect } = require('@playwright/test');
// index.html lleva SRI en EmailJS: el simulacro solo carga en una copia sin integrity (ver apoyo.cjs).
const { servirSinSriDeEmailjs } = require('./apoyo.cjs');

// Hosts ficticios, pero dentro de la CSP de la web (connect-src: *.workers.dev y api.emailjs.com).
const PROXY = 'https://proxy-prueba.invalido.workers.dev/quote';

async function preparar(page, { proxy, emailOk = true, retrasoMs = 0 }) {
  await servirSinSriDeEmailjs(page);
  const peticiones = { proxy: [], email: [] };
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (route) => {
    const url = route.request().url();
    if (url.includes('@emailjs/browser')) {
      // EmailJS simulado: registra el envío y responde ok o error.
      const cuerpo = `window.emailjs = { init() {}, sendForm() { return Promise.resolve(); },
        send(s, t, p) { fetch('https://api.emailjs.com/prueba/send', { method: 'POST', body: JSON.stringify(p) });
          return ${emailOk ? 'Promise.resolve({ status: 200 })' : 'Promise.reject({ status: 400 })'}; } };`;
      return route.fulfill({ status: 200, contentType: 'text/javascript', body: cuerpo });
    }
    if (url === PROXY) {
      peticiones.proxy.push(route.request().postDataJSON());
      if (retrasoMs) await new Promise((r) => setTimeout(r, retrasoMs));
      if (proxy === 'ok') return route.fulfill({ status: 200, contentType: 'application/json', body: '{"status":"ok"}', headers: { 'access-control-allow-origin': '*' } });
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}', headers: { 'access-control-allow-origin': '*' } });
    }
    if (url.includes('api.emailjs.com/prueba/send')) {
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

const RANGOS = ['Menos de RD$25 mil', 'De RD$25 mil a RD$150 mil', 'Más de RD$150 mil'];
const PRESUPUESTO = RANGOS[1];

async function elegirYAvanzar(page, presupuesto = PRESUPUESTO) {
  for (const opcion of ['App móvil', 'Mediano (varios módulos)', 'En 1 a 3 meses', presupuesto]) {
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

test('presupuesto: muestra exactamente tres rangos y sin elegir uno no se avanza', async ({ page }) => {
  await preparar(page, { proxy: 'ok' });
  for (const opcion of ['App móvil', 'Mediano (varios módulos)', 'En 1 a 3 meses']) {
    await page.getByLabel(opcion).check({ force: true });
    await page.getByRole('button', { name: 'Siguiente' }).click();
  }
  await expect(page.locator('#cot-paso-texto')).toHaveText('Paso 4 de 5');
  const grupo = page.locator('fieldset[data-step-field="presupuesto"]');
  await expect(grupo.locator('input[type="radio"]')).toHaveCount(3);
  await expect(grupo.locator('label.cot-opcion')).toHaveText(RANGOS);
  await page.getByRole('button', { name: 'Siguiente' }).click();
  await expect(page.locator('[data-error-for="presupuesto"]')).toBeVisible();
  await expect(page.locator('[data-error-for="presupuesto"]')).toHaveText('Elige un presupuesto aproximado para continuar.');
  await expect(page.locator('#cot-paso-texto')).toHaveText('Paso 4 de 5');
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
  expect(p.proxy[0].summary).toContain('Presupuesto aproximado: ' + PRESUPUESTO);
  const href = await page.getByRole('link', { name: 'Continuar por WhatsApp' }).getAttribute('href');
  expect(href.startsWith('https://wa.me/18297817899?text=')).toBe(true);
  const resumen = decodeURIComponent(href.split('?text=')[1]);
  expect(resumen).toContain('App móvil');
  expect(resumen).toContain('Cliente de Prueba');
  expect(resumen).toContain('Presupuesto aproximado: ' + PRESUPUESTO);
  await expect(page.locator('#cot-resumen')).toHaveText(resumen);
});

for (const rango of RANGOS) {
  test(`presupuesto «${rango}»: llega al proxy y al enlace de WhatsApp`, async ({ page }) => {
    const p = await preparar(page, { proxy: 'ok' });
    await elegirYAvanzar(page, rango);
    await datos(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por WhatsApp, revisa tu mensaje para confirmar');
    expect(p.proxy[0].summary).toContain('Presupuesto aproximado: ' + rango + '\n');
    const href = await page.getByRole('link', { name: 'Continuar por WhatsApp' }).getAttribute('href');
    const resumen = decodeURIComponent(href.split('?text=')[1]);
    expect(resumen).toContain('Presupuesto aproximado: ' + rango + '\n');
  });
}

test('proxy 500 y EmailJS ok: enviado por correo, con el botón de WhatsApp', async ({ page }) => {
  const p = await preparar(page, { proxy: 'error', emailOk: true });
  await elegirYAvanzar(page);
  await datos(page);
  await page.getByRole('button', { name: 'Enviar solicitud' }).click();
  await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por correo, te contactaremos');
  await expect(page.getByRole('link', { name: 'Continuar por WhatsApp' })).toBeVisible();
  await expect.poll(() => p.email.length).toBe(1);
  expect(p.email[0].mensaje).toContain('Proyecto: App móvil');
  expect(p.email[0].mensaje).toContain('Presupuesto aproximado: ' + PRESUPUESTO);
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

// ---- Revisión visual y de teclado (pedida en la revisión UI/UX) ----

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

// Cada elemento visible del cotizador con texto propio: color, fondo efectivo y si es texto grande.
function medirTextos(page) {
  return page.evaluate(() => {
    const fondo = (el) => {
      for (let n = el; n; n = n.parentElement) {
        const cs = getComputedStyle(n);
        if (cs.backgroundImage !== 'none') return { img: true, sel: n.className };
        const m = cs.backgroundColor.match(/[\d.]+/g);
        if (m && (m.length < 4 || Number(m[3]) > 0)) return { color: cs.backgroundColor };
      }
      return { color: 'rgb(255, 255, 255)' };
    };
    const salida = [];
    for (const el of document.querySelectorAll('#cotizador *')) {
      const propio = [...el.childNodes].some((t) => t.nodeType === 3 && t.textContent.trim());
      if (!propio || !el.checkVisibility() || el.closest('.cot-honeypot')) continue;
      const cs = getComputedStyle(el);
      const px = parseFloat(cs.fontSize);
      const grande = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
      salida.push({ texto: el.textContent.trim().slice(0, 40), color: cs.color, fondo: fondo(el), grande });
    }
    return salida;
  });
}

async function comprobarContraste(page, estado) {
  const textos = await medirTextos(page);
  expect(textos.length, `${estado}: textos medidos`).toBeGreaterThan(0);
  for (const t of textos) {
    expect(t.fondo.img, `${estado}: «${t.texto}» sobre una imagen de fondo, no medible`).toBeFalsy();
    const r = contraste(t.color, t.fondo.color);
    expect(r, `${estado}: «${t.texto}» ${t.color} sobre ${t.fondo.color}`).toBeGreaterThanOrEqual(t.grande ? 3 : 4.5);
  }
}

// Ni el documento ni ningún elemento visible del cotizador se salen de los 375 px.
async function sinDesborde(page, estado, testInfo) {
  await page.locator('#cotizador').scrollIntoViewIfNeeded();
  const r = await page.evaluate(() => {
    const ancho = document.documentElement.clientWidth;
    const fuera = [...document.querySelectorAll('#cotizador *')]
      .filter((el) => el.checkVisibility() && !el.closest('.cot-honeypot'))
      .map((el) => ({ el: el.id || el.className || el.tagName, rect: el.getBoundingClientRect() }))
      .filter(({ rect }) => rect.width && (rect.right > ancho + 0.5 || rect.left < -0.5))
      .map(({ el, rect }) => `${el} [${Math.round(rect.left)}, ${Math.round(rect.right)}]`);
    return { doc: Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), ancho, fuera };
  });
  expect(r.doc, `${estado}: ancho del documento`).toBeLessThanOrEqual(375);
  expect(r.fuera, `${estado}: elementos fuera de pantalla`).toEqual([]);
  await testInfo.attach(`cotizador-375-${estado}`, {
    body: await page.locator('#cot-tarjeta').screenshot(), contentType: 'image/png',
  });
}

async function datosLargos(page) {
  await page.locator('#cot-nombre').fill('María Fernanda de los Santos Rodríguez');
  await page.locator('#cot-telefono').fill('829-555-0100');
  await page.locator('#cot-correo').fill('maria.fernanda.de.los.santos.rodriguez@empresa-de-ejemplo-larga.test');
  await page.locator('#cot-consentimiento').check();
}

test.describe('375 px: revisión visual', () => {
  test('sin scroll horizontal en cada paso, con errores, enviando y éxito', async ({ page }, testInfo) => {
    await preparar(page, { proxy: 'ok', retrasoMs: 1500 });
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await sinDesborde(page, 'paso1-error', testInfo);
    const opciones = [[1, 'App móvil'], [2, 'Grande (varios equipos o sedes)'], [3, 'En 1 a 3 meses'], [4, PRESUPUESTO]];
    for (const [n, opcion] of opciones) {
      await page.getByLabel(opcion).check({ force: true });
      await sinDesborde(page, `paso${n}`, testInfo);
      await page.getByRole('button', { name: 'Siguiente' }).click();
    }
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await sinDesborde(page, 'paso5-errores', testInfo);
    await datosLargos(page);
    await sinDesborde(page, 'paso5', testInfo);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('#cot-enviando')).toBeVisible();
    await expect(page.locator('#cot-enviando')).toContainText('Enviando tu solicitud…');
    await expect(page.locator('#quoteForm')).toBeHidden();
    await sinDesborde(page, 'enviando', testInfo);
    await expect(page.locator('#cot-exito')).toBeVisible();
    await expect(page.locator('#cot-enviando')).toBeHidden();
    await sinDesborde(page, 'exito', testInfo);
    const boton = page.getByRole('link', { name: 'Continuar por WhatsApp' });
    await boton.scrollIntoViewIfNeeded();
    await expect(boton).toBeInViewport();
    expect((await boton.boundingBox()).height, 'alto táctil').toBeGreaterThanOrEqual(48);
  });

  test('sin scroll horizontal en el estado de error', async ({ page }, testInfo) => {
    await preparar(page, { proxy: 'error', emailOk: false });
    await elegirYAvanzar(page);
    await datosLargos(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('#cot-fallo')).toBeVisible();
    await sinDesborde(page, 'fallo', testInfo);
    for (const nombre of ['Reintentar', 'Revisar mis datos']) {
      expect((await page.getByRole('button', { name: nombre }).boundingBox()).height).toBeGreaterThanOrEqual(48);
    }
  });

  test('contraste ≥ 4.5:1 (3:1 en texto grande) en pasos, errores y estados', async ({ page }) => {
    await preparar(page, { proxy: 'ok' });
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByLabel('App móvil').check({ force: true });
    await comprobarContraste(page, 'paso 1 con opción marcada');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await comprobarContraste(page, 'paso 2 con error');
    for (const opcion of ['Mediano (varios módulos)', 'En 1 a 3 meses', PRESUPUESTO]) {
      await page.getByLabel(opcion).check({ force: true });
      await page.getByRole('button', { name: 'Siguiente' }).click();
    }
    await page.getByRole('button', { name: 'Atrás' }).click();
    await comprobarContraste(page, 'paso 4 con botón Atrás');
    await page.getByRole('button', { name: 'Siguiente' }).click();
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await comprobarContraste(page, 'paso 5 con errores');
    await datos(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('#cot-exito')).toBeVisible();
    await comprobarContraste(page, 'éxito');
  });

  test('contraste en el estado de error de envío', async ({ page }) => {
    await preparar(page, { proxy: 'error', emailOk: false });
    await elegirYAvanzar(page);
    await datos(page);
    await page.getByRole('button', { name: 'Enviar solicitud' }).click();
    await expect(page.locator('#cot-fallo')).toBeVisible();
    await comprobarContraste(page, 'fallo');
  });
});

test.describe('375 px: teclado', () => {
  async function anilloVisible(loc, nombre) {
    const a = await loc.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { estilo: cs.outlineStyle, ancho: parseFloat(cs.outlineWidth) };
    });
    expect(a.estilo, `${nombre}: anillo de foco`).toBe('solid');
    expect(a.ancho, `${nombre}: grosor del anillo`).toBeGreaterThanOrEqual(2);
  }

  test('se completa y envía solo con teclado, con foco visible y sin perderlo', async ({ page }) => {
    const p = await preparar(page, { proxy: 'ok' });
    const siguiente = page.getByRole('button', { name: 'Siguiente' });
    await siguiente.focus();
    // Enter sin elegir: el error queda asociado al grupo y el foco va a la primera opción.
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-error-for="tipo"]')).toBeVisible();
    await expect(page.locator('fieldset[data-step-field="tipo"]')).toHaveAccessibleDescription(/Elige qué quieres construir/);
    await expect(page.locator('input[name="tipo"]').first()).toBeFocused();
    await anilloVisible(page.locator('input[name="tipo"]').first().locator('+ span'), 'opción');

    for (let paso = 1; paso <= 4; paso++) {
      await page.keyboard.press('ArrowDown'); // las flechas eligen dentro del grupo de radios
      const elegido = page.locator('.cot-paso:not([hidden]) input:checked');
      await expect(elegido).toBeFocused();
      await anilloVisible(elegido.locator('+ span'), `paso ${paso}: opción elegida`);
      await page.keyboard.press('Tab');
      if (paso > 1) {
        await expect(page.getByRole('button', { name: 'Atrás' })).toBeFocused();
        await anilloVisible(page.getByRole('button', { name: 'Atrás' }), 'Atrás');
        await page.keyboard.press('Tab');
      }
      await expect(siguiente).toBeFocused();
      await anilloVisible(siguiente, 'Siguiente');
      await page.keyboard.press('Enter');
      await expect(page.locator('#cot-paso-texto')).toHaveText(`Paso ${paso + 1} de 5`);
      // El foco pasa al primer control del paso nuevo (no se pierde en el body).
      const pasoConFoco = await page.evaluate(() => {
        const c = document.activeElement.closest('.cot-paso');
        return c ? c.dataset.step : null;
      });
      expect(pasoConFoco).toBe(String(paso + 1));
    }

    await expect(page.locator('#cot-nombre')).toBeFocused();
    await anilloVisible(page.locator('#cot-nombre'), 'Nombre');
    // Enviar con errores: foco al primer campo inválido y error anunciado como descripción.
    await page.locator('#cot-enviar').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#cot-nombre')).toBeFocused();
    await expect(page.locator('#cot-nombre')).toHaveAttribute('aria-invalid', 'true');
    await expect(page.locator('#cot-nombre')).toHaveAccessibleDescription(/Escribe tu nombre/);
    await expect(page.locator('#cot-telefono')).toHaveAccessibleDescription(/Ejemplo: 829-781-7899.*Escribe tu teléfono/);
    await expect(page.locator('#cot-consentimiento')).toHaveAccessibleDescription(/Marca la casilla/);
    expect(p.proxy).toHaveLength(0);

    await page.keyboard.type('Cliente de Prueba');
    await page.keyboard.press('Tab');
    await expect(page.locator('#cot-telefono')).toBeFocused();
    await page.keyboard.type('829-555-0100');
    await page.keyboard.press('Tab');
    await expect(page.locator('#cot-correo')).toBeFocused();
    await page.keyboard.type('cliente@ejemplo.test');
    await page.keyboard.press('Tab');
    await expect(page.locator('#cot-consentimiento')).toBeFocused();
    await anilloVisible(page.locator('#cot-consentimiento'), 'casilla');
    await page.keyboard.press('Space');
    await expect(page.locator('#cot-consentimiento')).toBeChecked();
    await page.keyboard.press('Tab'); // el honeypot (tabindex=-1) se salta
    await expect(page.getByRole('button', { name: 'Atrás' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.locator('#cot-enviar')).toBeFocused();
    await anilloVisible(page.locator('#cot-enviar'), 'Enviar solicitud');
    await page.keyboard.press('Enter');

    await expect(page.locator('#cot-exito-titulo')).toBeFocused();
    await expect(page.locator('#cot-exito-titulo')).toHaveText('Enviado por WhatsApp, revisa tu mensaje para confirmar');
    await page.keyboard.press('Tab');
    const wa = page.getByRole('link', { name: 'Continuar por WhatsApp' });
    await expect(wa).toBeFocused();
    await anilloVisible(wa, 'Continuar por WhatsApp');
    expect(p.proxy).toHaveLength(1);
  });

  test('error de envío: foco en Reintentar y «Revisar mis datos» vuelve al formulario', async ({ page }) => {
    await preparar(page, { proxy: 'error', emailOk: false });
    await elegirYAvanzar(page);
    await datos(page);
    await page.locator('#cot-enviar').focus();
    await page.keyboard.press('Enter');
    const reintentar = page.getByRole('button', { name: 'Reintentar' });
    await expect(reintentar).toBeFocused();
    await anilloVisible(reintentar, 'Reintentar');
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Revisar mis datos' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#quoteForm')).toBeVisible();
    await expect(page.locator('#cot-nombre')).toBeFocused();
    await expect(page.locator('#cot-nombre')).toHaveValue('Cliente de Prueba');
  });
});
