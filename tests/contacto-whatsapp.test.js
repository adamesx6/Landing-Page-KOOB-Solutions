// T5: contacto por WhatsApp e Instagram en el footer (sección Contacto) y botón flotante de WhatsApp.
// Comprueba index.html, el módulo del flotante y los estilos. El comportamiento en Chromium está en tests/e2e/contacto.spec.cjs.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(RAIZ, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(RAIZ, 'assets', 'css', 'style.css'), 'utf8');
const js = fs.readFileSync(path.join(RAIZ, 'assets', 'js', 'whatsapp-flotante.js'), 'utf8');
const cargarContraste = () => import(path.join(RAIZ, 'scripts', 'contraste.mjs'));

// Contenido del <footer id="footer">, que es la sección Contacto de la página.
function footer() {
  const inicio = html.indexOf('<footer id="footer"');
  assert.ok(inicio >= 0, 'falta el footer #footer');
  return html.slice(inicio, html.indexOf('</footer>', inicio));
}

// Etiqueta <a> completa que contiene el texto o el id indicado.
function enlace(bloque, marcador) {
  const re = /<a\b[^>]*>[\s\S]*?<\/a>/g;
  const encontrados = bloque.match(re) || [];
  const hallado = encontrados.find((a) => a.includes(marcador));
  assert.ok(hallado, `no hay ningún enlace con «${marcador}»`);
  return hallado;
}

test('la sección Contacto (footer) enlaza WhatsApp 829-781-7899 e Instagram @koobsol con iconos', () => {
  const f = footer();
  const wa = enlace(f, 'https://wa.me/18297817899');
  assert.match(wa, />WhatsApp 829-781-7899<\/a>/);
  assert.match(wa, /target="_blank"/);
  assert.match(wa, /rel="noopener noreferrer"/);
  assert.match(f, /<i class="bi bi-whatsapp" aria-hidden="true"><\/i>\s*<a href="https:\/\/wa\.me\/18297817899"/);

  const ig = enlace(f, 'https://instagram.com/koobsol');
  assert.match(ig, />Instagram @koobsol<\/a>/);
  assert.match(ig, /target="_blank"/);
  assert.match(ig, /rel="noopener noreferrer"/);
  assert.match(f, /<i class="bi bi-instagram" aria-hidden="true"><\/i>\s*<a href="https:\/\/instagram\.com\/koobsol"/);
});

test('el botón flotante abre wa.me con un mensaje prellenado y se identifica para lectores de pantalla', () => {
  const m = html.match(/<a id="whatsapp-flotante"[^>]*>/);
  assert.ok(m, 'falta el botón #whatsapp-flotante');
  const etiqueta = m[0];
  const href = etiqueta.match(/href="([^"]+)"/)[1];
  assert.ok(href.startsWith('https://wa.me/18297817899?text='), href);
  const texto = decodeURIComponent(href.slice('https://wa.me/18297817899?text='.length));
  assert.match(texto, /^Hola/, 'el mensaje prellenado debe ser un saludo');
  assert.ok(texto.length <= 1000, 'el mensaje cabe en el tope de 1000 caracteres');
  assert.match(etiqueta, /aria-label="Escribir por WhatsApp"/);
  assert.match(etiqueta, /target="_blank"/);
  assert.match(etiqueta, /rel="noopener noreferrer"/);
  assert.match(html, /<a id="whatsapp-flotante"[^>]*>\s*<i class="bi bi-whatsapp" aria-hidden="true"><\/i><\/a>/);
});

test('el botón flotante va antes de «volver arriba» (apilado en CSS) y el script se carga tras quote.js', () => {
  const posFlotante = html.indexOf('id="whatsapp-flotante"');
  const posVolver = html.indexOf('class="back-to-top');
  assert.ok(posFlotante > 0 && posVolver > posFlotante, 'el flotante debe ir antes de .back-to-top en el DOM');
  const posQuote = html.indexOf('src="assets/js/quote.js"');
  const posScript = html.indexOf('src="assets/js/whatsapp-flotante.js"');
  const posMain = html.indexOf('src="assets/js/main.js"');
  assert.ok(posScript > posQuote && posScript < posMain, 'whatsapp-flotante.js debe cargarse entre quote.js y main.js');
});

test('el módulo del flotante: sin innerHTML, sin dependencias y solo cambia una clase', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/.test(js), 'uso de API peligrosa');
  assert.ok(!/<script|https?:\/\//.test(js), 'no debe cargar ni referenciar recursos externos');
  assert.match(js, /getElementById\('whatsapp-flotante'\)/);
  assert.match(js, /getElementById\('cotizador'\)/);
  assert.match(js, /classList\.toggle\('whatsapp-flotante--elevado'/);
  assert.match(js, /matchMedia\('\(max-width: 767px\)'\)/);
});

test('las clases y los ids que usa el módulo existen en el HTML y en el CSS', () => {
  assert.match(html, /id="cotizador"/);
  assert.match(html, /id="cot-siguiente"/);
  assert.match(css, /\.whatsapp-flotante--elevado\s*\{/);
  assert.match(css, /\.whatsapp-flotante\s*\{/);
  assert.match(css, /\.whatsapp-flotante--elevado ~ \.back-to-top\s*\{/);
});

test('el botón flotante cumple su tamaño y la guía: 56 px, 16 px al borde y 24 px en escritorio', () => {
  const regla = (sel) => {
    const m = css.match(new RegExp(`${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`));
    assert.ok(m, `falta la regla ${sel}`);
    return m[1];
  };
  const base = regla('.whatsapp-flotante');
  assert.match(base, /width:\s*56px/);
  assert.match(base, /height:\s*56px/);
  assert.match(base, /right:\s*var\(--sp-4\)/);
  assert.match(base, /bottom:\s*var\(--sp-4\)/);
  assert.match(base, /background:\s*var\(--whatsapp\)/);
  assert.match(base, /color:\s*var\(--tinta\)/);
  assert.match(css, /@media \(min-width: 992px\)\s*\{\s*\.whatsapp-flotante\s*\{\s*right:\s*var\(--sp-5\)/);
  assert.match(css, /\.whatsapp-flotante:focus-visible\s*\{\s*outline:\s*3px solid var\(--tinta\)/);
});

test('los enlaces de texto del footer tienen contraste ≥ 4.5:1 sobre su fondo', async () => {
  const { contraste } = await cargarContraste();
  const fondo = '#f5f8fd'; // #footer .footer-top
  const r = contraste('#00746e', fondo);
  assert.ok(r >= 4.5, `enlace de contacto: ${r.toFixed(2)}:1`);
  const rHover = contraste('#005a55', fondo);
  assert.ok(rHover >= 4.5, `enlace de contacto en hover: ${rHover.toFixed(2)}:1`);
});

test('el fondo del flotante y su icono cumplen la guía (8.62:1 según la tabla de contrastes)', async () => {
  const { contraste } = await cargarContraste();
  const r = contraste('#0b1f1e', '#25d366');
  assert.ok(r >= 4.5, `botón WhatsApp: ${r.toFixed(2)}:1`);
});
