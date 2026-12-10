// T3: rediseño del front y mensaje «Software Factory».
// Comprueba el contenido de index.html y que los colores del hero y los botones
// (tomados de las variables de assets/css/style.css) cumplen la guía de estilo.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(RAIZ, 'assets', 'css', 'style.css'), 'utf8');
const guia = fs.readFileSync(path.join(RAIZ, 'docs', 'design', 'guia-estilo.md'), 'utf8');
const cargarContraste = () => import(path.join(RAIZ, 'scripts', 'contraste.mjs'));

// Devuelve el HTML de la <section id="..."> (hasta su cierre).
function seccion(id) {
  const inicio = html.search(new RegExp(`<section[^>]*\\bid="${id}"`));
  assert.ok(inicio >= 0, `falta la sección #${id}`);
  const fin = html.indexOf('</section>', inicio);
  return html.slice(inicio, fin);
}

// Texto visible aproximado: sin etiquetas y con espacios normalizados.
const texto = (h) => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

// Variables CSS de :root en style.css.
function variablesCss() {
  const root = css.match(/:root\s*\{([^}]*)\}/);
  assert.ok(root, 'style.css no define :root');
  return Object.fromEntries([...root[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
    .map((m) => [m[1], m[2].trim().toLowerCase()]));
}

test('el hero dice «Software Factory» y «software a la medida»', () => {
  const t = texto(seccion('hero'));
  assert.ok(t.includes('Software Factory'), 'hero sin «Software Factory»');
  assert.ok(t.includes('software a la medida'), 'hero sin «software a la medida»');
  assert.match(seccion('hero'), /<h1\b[^>]*>[^<]*Software a la medida/, 'el h1 del hero debe decir «Software a la medida»');
});

test('la sección Nosotros dice «Software Factory» y «software a la medida»', () => {
  const t = texto(seccion('about'));
  assert.ok(t.includes('Software Factory'), 'Nosotros sin «Software Factory»');
  assert.ok(t.includes('software a la medida'), 'Nosotros sin «software a la medida»');
});

test('se conservan el logo, los ids de las secciones y el menú', () => {
  assert.match(html, /<img src="assets\/img\/LOGO\.png" alt="[^"]+"/, 'logo con texto alternativo');
  for (const id of ['header', 'navbar', 'hero', 'main', 'about', 'services', 'portfolio', 'footer', 'contactForm']) {
    assert.match(html, new RegExp(`\\bid="${id}"`), `falta id="${id}"`);
  }
  for (const destino of ['#hero', '#about', '#services', '#portfolio', '#footer']) {
    assert.ok(html.includes(`class="nav-link scrollto${destino === '#hero' ? ' active' : ''}" href="${destino}"`)
      || html.includes(`href="${destino}">`), `el menú no enlaza ${destino}`);
  }
  assert.match(html, /<button type="button" class="bi bi-list mobile-nav-toggle" aria-label="[^"]+"/,
    'el conmutador del menú móvil es un botón con etiqueta');
});

test('servicios rediseñados con «Qué hacemos» y tarjetas', () => {
  const s = seccion('services');
  assert.ok(s.includes('Qué hacemos'));
  for (const t of ['Aplicaciones web', 'Apps móviles', 'Páginas web', 'ETA', 'MAWA']) assert.ok(s.includes(t), t);
  assert.ok((s.match(/class="tarjeta servicio/g) || []).length >= 6, 'faltan tarjetas de servicio');
  assert.ok(!s.includes('href="#contact"'), 'no quedan enlaces a #contact, que no existe');
});

test('el portafolio mantiene sus 7 proyectos, filtros y lightbox, en español', () => {
  const s = seccion('portfolio');
  assert.strictEqual((s.match(/class="col-lg-4 col-md-6 portfolio-item /g) || []).length, 7);
  assert.strictEqual((s.match(/portfolio-lightbox/g) || []).length, 7);
  for (const f of ['data-filter="*"', 'data-filter=".filter-web"', 'data-filter=".filter-card"', 'data-filter=".filter-app"']) {
    assert.ok(s.includes(f), f);
  }
  for (const ingles of ['>All<', '>Web Page<', '>Mobile App<', '>Web App<', 'More Details']) {
    assert.ok(!s.includes(ingles), `queda texto en inglés: ${ingles}`);
  }
});

test('página en español y sin textos de la plantilla en inglés fuera del formulario', () => {
  assert.match(html, /<html lang="es">/);
  assert.ok(!html.includes('All Rights Reserved'));
  assert.ok(!html.includes('Designed by'));
});

test('enlace de WhatsApp del hero con el número de KOOB', () => {
  assert.match(seccion('hero'), /href="https:\/\/wa\.me\/18297817899"[^>]*target="_blank" rel="noopener"/);
});

test('style.css usa las variables de la guía de estilo con los mismos valores', () => {
  const vars = variablesCss();
  const bloqueGuia = guia.slice(guia.indexOf('## 9. Variables CSS'));
  const esperadas = Object.fromEntries([...bloqueGuia.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)]
    .map((m) => [m[1], m[2].trim().toLowerCase()]));
  assert.ok(Object.keys(esperadas).length >= 20);
  for (const [nombre, valor] of Object.entries(esperadas)) {
    assert.strictEqual(vars[nombre], valor, `${nombre} distinto de la guía`);
  }
});

test('contraste de al menos 4.5:1 en el hero y los botones', async () => {
  const { contraste } = await cargarContraste();
  const v = variablesCss();
  const parejas = [
    ['título del hero sobre blanco', v['--tinta'], v['--blanco']],
    ['título del hero sobre --koob-50', v['--tinta'], v['--koob-50']],
    ['texto del hero sobre blanco', v['--tinta-suave'], v['--blanco']],
    ['texto del hero sobre --koob-50', v['--tinta-suave'], v['--koob-50']],
    ['chip', v['--koob-700'], v['--koob-100']],
    ['botón primario', v['--blanco'], v['--koob-700']],
    ['botón primario hover', v['--blanco'], v['--koob-900']],
    ['botón secundario', v['--koob-700'], v['--blanco']],
    ['botón secundario hover', v['--koob-700'], v['--koob-100']],
    ['botón WhatsApp', v['--tinta'], v['--whatsapp']],
    ['botón WhatsApp hover', v['--tinta'], '#22c25e'],
  ];
  for (const [nombre, texto, fondo] of parejas) {
    const r = contraste(texto, fondo);
    assert.ok(r >= 4.5, `${nombre}: ${texto} sobre ${fondo} = ${r.toFixed(2)}:1`);
  }
});

test('las reglas de los botones del hero usan los colores de la guía', () => {
  const regla = (sel) => {
    const m = css.match(new RegExp(`${sel.replace(/[.]/g, '\\.')}[^{]*\\{([^}]*)\\}`));
    assert.ok(m, `falta la regla ${sel}`);
    return m[1];
  };
  assert.match(regla('.btn-koob-primario,'), /background:\s*var\(--koob-700\);[\s\S]*color:\s*var\(--blanco\)/);
  assert.match(regla('.btn-koob-whatsapp,'), /background:\s*var\(--whatsapp\);[\s\S]*color:\s*var\(--tinta\)/);
  assert.match(regla('.chip'), /background:\s*var\(--koob-100\);[\s\S]*color:\s*var\(--koob-700\)/);
});

test('el foco del teclado es visible: no hay outline: none en enlaces genéricos', () => {
  assert.match(css, /:focus-visible\s*\{[^}]*outline:\s*3px solid var\(--tinta\)/);
  const base = css.match(/a:hover,\s*a:active,\s*a:focus\s*\{([^}]*)\}/);
  assert.ok(base && !/outline:\s*none/.test(base[1]));
});

test('no se tocan el formulario ni los scripts de envío', () => {
  assert.ok(html.includes('<form class="php-email-form" id="contactForm">'));
  assert.ok(html.includes('<script src="assets/js/formContact.js"></script>'));
  assert.ok(html.includes('<script src="assets/js/main.js"></script>'));
});
