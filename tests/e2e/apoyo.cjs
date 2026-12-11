// Utilidades compartidas por las pruebas de navegador (T7).
//
// index.html carga EmailJS con SRI (integrity sha384). Chromium bloquea cualquier cuerpo que no sea
// el archivo exacto, así que un EmailJS simulado ya no se puede inyectar tal cual:
// - seguridad.spec.cjs sirve los bytes reales del paquete npm (@emailjs/browser, instalado con
//   --no-save) para comprobar que el SRI y la CSP aceptan el script verdadero sin usar la red.
// - Las pruebas funcionales (front, contacto, quote) necesitan un EmailJS simulado que no envíe
//   nada: para ellas se sirve una copia de index.html sin el atributo integrity. El archivo del
//   repositorio no cambia; el SRI real lo cubren seguridad.spec.cjs y tests/security.test.js.
const fs = require('node:fs');

const EMAILJS_URL = /@emailjs\/browser@(\d+\.\d+\.\d+)\/dist\/email\.min\.js$/;

/** Bytes reales de dist/email.min.js de node_modules, o null si el paquete no está instalado. */
function emailjsReal() {
  try {
    const archivo = require.resolve('@emailjs/browser/dist/email.min.js');
    return fs.readFileSync(archivo);
  } catch {
    return null;
  }
}

/** Sirve index.html sin integrity en el script de EmailJS (solo en la página de la prueba). */
async function servirSinSriDeEmailjs(page) {
  await page.route(/\/(index\.html)?(\?.*)?$/, async (route) => {
    if (route.request().resourceType() !== 'document') return route.fallback();
    const res = await route.fetch();
    const html = (await res.text()).replace(
      /(<script[^>]*emailjs[^>]*?)\sintegrity="[^"]*"/i,
      '$1',
    );
    return route.fulfill({ response: res, body: html });
  });
}

module.exports = { EMAILJS_URL, emailjsReal, servirSinSriDeEmailjs };
