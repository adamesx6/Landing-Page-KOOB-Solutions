# Seguridad del sitio y del proxy (T7)

Revisión de la landing, el cotizador y el proxy (Cloudflare Worker). Sin claves reales en este documento ni en el repositorio.

## Hallazgos

| # | Hallazgo | Riesgo | Estado |
|---|---|---|---|
| 1 | Script de EmailJS del CDN con `@3` (versión flotante) y sin `integrity`/`crossorigin` | Si el CDN o el paquete se comprometen, el atacante ejecuta código en la web y lee los datos del formulario | Corregido: versión exacta `3.12.1`, `integrity` sha384 y `crossorigin`. Una prueba de navegador comprueba que un script manipulado queda bloqueado |
| 2 | Sin CSP ni política de referrer | Un XSS o un recurso externo no estaría limitado | Corregido con meta (ver abajo) |
| 3 | El proxy dejaba pasar enlaces en `name` y `summary`. Un atacante podía llamar al proxy directamente (sin Origin) con un texto de phishing y un teléfono ajeno; el mensaje sale desde el número verificado de KOOB | Spam/phishing a números de terceros con la reputación de KOOB | Corregido: se rechazan URL y dominios (los correos del resumen se permiten) |
| 4 | CORS solo protege a navegadores; `curl` sin `Origin` pasa | Abuso programático | Mitigado por límites por IP/teléfono, 1 mensaje por número en 10 min, consentimiento obligatorio y validación. No se puede cerrar del todo sin captcha (ver riesgos) |
| 5 | Formulario y cotizador: salida con `textContent`, sin `innerHTML`, honeypot en ambos, consentimiento exigido en cliente y servidor | — | Correcto; una prueba lo vigila |
| 6 | Proxy: secretos solo en variables del Worker, claves de KV con SHA-256 (sin IP ni teléfono en claro), registros sin datos personales (solo ruta, HTTP y código de error), respuestas sin detalles de Sidobe, cuerpo máx. 8 KB, falla cerrado sin KV | — | Correcto; ya cubierto por pruebas |
| 7 | Enlaces `target="_blank"` del portafolio sin `rel="noopener"` | Menor (los navegadores modernos lo aplican por defecto) | Anotado, no cambiado |
| 8 | Clave pública de EmailJS en `assets/js/config.js` | Es pública por diseño, pero cualquiera puede usarla para enviar correos a KOOB | Pendiente del usuario |

## Correcciones

- `index.html`: `<meta name="referrer" content="strict-origin-when-cross-origin">` y CSP por meta:
  `default-src 'self'; script-src 'self' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://api.emailjs.com https://*.workers.dev; object-src 'none'; base-uri 'self'; form-action 'self'`.
  - No hay scripts ni manejadores en línea, por eso `script-src` no lleva `unsafe-inline`.
  - `style-src` lleva `unsafe-inline` porque la plantilla usa atributos `style` y las librerías fijan estilos por JS.
  - `connect-src` permite el proxy en `*.workers.dev`. Si el Worker usa un dominio propio, hay que añadirlo aquí.
  - Una etiqueta meta **no** admite `frame-ancestors`, `report-uri` ni `sandbox`, ni cabeceras como HSTS o `X-Content-Type-Options`.
- `index.html`: EmailJS fijado a `@emailjs/browser@3.12.1` con `integrity="sha384-VDbnsk/qjpIVHPQMkJiROI+vW/7cw0k8TFYVLUabm7EWoLEDwcXh09XQ6gQ86Y0B"`, `crossorigin="anonymous"` y `referrerpolicy="no-referrer"`. El hash se calculó con `scripts/sri-emailjs.mjs` sobre el archivo de jsDelivr y coincide con `dist/email.min.js` del paquete npm oficial. Si cambia la versión: `node scripts/sri-emailjs.mjs --write` y actualizar `SRI_EMAILJS` en `tests/security.test.js`.
- `worker/src/index.js`: `hasLink()` rechaza URL, `www.`, `wa.me`, acortadores y dominios comunes en nombre y resumen (código `INVALID_NAME`/`INVALID_SUMMARY`).
- `scripts/sri-emailjs.mjs`: calcula el hash SRI y, con `--write`, lo inserta en `index.html`.
- Pruebas: `tests/security.test.js` (sin `innerHTML`/`eval` en `assets/js` ni `worker`, CSP, EmailJS con versión exacta e `integrity` del hash esperado, sin scripts en línea, sin claves, este documento), `worker/test/worker.test.js` (enlaces), `worker/test/limites.test.js` (entradas límite: mensaje de 1000/1001 caracteres, nombre 2/100, teléfono 8/15 dígitos, correo 254/255, cuerpo de 8 KiB exactos y en bytes UTF-8, consentimiento no booleano, HTML literal, `__proto__`), `tests/e2e/seguridad.spec.cjs` (la página carga con la CSP y el EmailJS real sin bloqueos; un EmailJS manipulado queda bloqueado por SRI).
- Pruebas de navegador funcionales (`front`, `contacto`, `quote`): usan un EmailJS simulado que no envía nada; como el SRI lo bloquearía, `tests/e2e/apoyo.cjs` les sirve una copia de `index.html` sin `integrity` solo dentro de la prueba. El archivo real no cambia y el SRI lo cubren las pruebas anteriores.

## Riesgos y pendientes

### Tareas manuales del usuario

1. **Al actualizar EmailJS**, recalcular el hash con `node scripts/sri-emailjs.mjs --write` (necesita red), añadirlo a `SRI_EMAILJS` en `tests/security.test.js` y probar el formulario. Sin eso, el navegador bloquea el script y el respaldo por correo deja de funcionar.
2. **Restringir el dominio permitido en EmailJS** (panel de EmailJS, ajustes de seguridad: «dominio permitido» solo el dominio de KOOB) y activar un límite de envíos.
3. **Rotar la clave pública de EmailJS** (la actual está en el historial del repositorio) y actualizar `publicKey` en `assets/js/config.js`.
4. Registrar el número en Sidobe, guardar `SIDOBE_SECRET_KEY` como secreto del Worker, crear el namespace KV (`RATE_KV`) y poner su id en `wrangler.toml`; ajustar `ALLOWED_ORIGIN` al dominio real.
5. Si el Worker no está en `workers.dev`, ajustar `connect-src` de la CSP.
6. Revisar precios y límites de Sidobe antes de publicar el cotizador.

### Riesgos que quedan

- **Spam hacia números ajenos.** Los límites (10 por IP/hora, 3 por teléfono/día, 1 por número cada 10 min) reducen pero no impiden que un atacante con muchas IP escriba a muchos números distintos desde el número de KOOB. Recomendación: añadir Cloudflare Turnstile (gratuito) validado en el Worker, o reglas de Rate Limiting de Cloudflare delante del Worker; vigilar el consumo en Sidobe.
- Los contadores en KV son de mejor esfuerzo (no atómicos); para garantía estricta, Durable Objects.
- El honeypot responde `ok` sin enviar: un bot no recibe pistas, pero un humano con el campo lleno (autocompletado agresivo) no sabría que no se envió. El campo usa `autocomplete="off"`.
- Sin cabeceras HTTP (hosting estático): HSTS, `X-Content-Type-Options`, `frame-ancestors` (clickjacking) solo se pueden poner en el hosting o delante (Cloudflare). Anotado para quien despliegue.
- Librerías copiadas a mano en `assets/vendor` (Bootstrap 5.2.0, Swiper 8.3.1…) sin gestor de versiones: no se pudo ejecutar `npm audit` (no hay `package.json` de dependencias). Conviene revisar sus avisos conocidos y actualizar.
- Enlaces de `myportfolio.com` y redes sociales fuera de control del equipo.
