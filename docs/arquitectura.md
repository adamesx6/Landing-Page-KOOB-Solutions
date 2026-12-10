# Arquitectura: landing de KOOB Solutions

## Objetivo

Landing estática (HTML, CSS y JS, Bootstrap 5.2, sin framework ni build) que presenta a KOOB como «Software Factory» de «software a la medida». Incluye un cotizador por pasos. Solo español. La web no tiene backend propio; el único componente de servidor es un proxy en Cloudflare Worker.

Decisión: se elige la opción más simple que cumple. Un Worker pequeño guarda la clave de Sidobe, porque una clave en el navegador sería pública. EmailJS ya existe en la web y sirve de respaldo.

## Flujo del cotizador

1. El cliente completa los pasos: tipo de proyecto, alcance, plazo, presupuesto aproximado, datos de contacto y la casilla «Acepto que KOOB me escriba por WhatsApp».
2. La web arma un `summary` (resumen) y hace POST al proxy (`PROXY_URL`).
3. El proxy valida, consulta `POST /utilities/check-number` de Sidobe y, si el número tiene WhatsApp, envía el resumen con `POST /send-message` desde el número de KOOB (`sender_phone`, `is_async:false`, sin webhook). Ver `docs/sidobe-integracion.md`.
4. Si el proxy no puede enviar, la web usa EmailJS (una sola inicialización) con la plantilla actual: el resumen va en el campo de mensaje y no se crea plantilla nueva. El correo llega a KOOB, no al cliente.
5. Por eso la pantalla de éxito mantiene siempre el botón «Continuar por WhatsApp» (`https://wa.me/18297817899` con el resumen prellenado).

```
Web ──POST──> Worker ──check-number / send-message──> Sidobe ──> WhatsApp del cliente
  │               │
  └── respaldo ───┴─ (fallback, 5xx, 429, 401, 8 s, red caída) ──> EmailJS ──> correo a KOOB
```

## Contrato web ↔ proxy

Petición: `POST` con JSON a `PROXY_URL`.

```json
{"name": "...", "phone": "+18297817899", "email": "...", "summary": "...", "consent": true, "website": ""}
```

- `phone` en E.164. `website` es el honeypot: debe ir vacío.
- `summary` admite hasta **1000 caracteres** (tope fijado por la arquitectura; Sidobe no documenta un máximo). Si lo supera, el proxy responde `invalid`.

Respuesta: `{"status": "ok" | "fallback" | "invalid", "code"?: "..."}`.

| status | Significado | Acción de la web |
|---|---|---|
| `ok` | Sidobe envió el WhatsApp | Pantalla de éxito |
| `fallback` | El proxy no pudo enviar (el número no tiene WhatsApp, o Sidobe respondió `INVALID_DEVICE_WHATSAPP`) | Enviar por EmailJS |
| `fallback` con HTTP 429 y `code: "RATE_LIMITED"` | Se superó un límite de envío (IP, teléfono, o ya hay un mensaje reciente a ese número). Incluye `Retry-After` | Enviar por EmailJS (la web ya trata 429 como respaldo) |
| `invalid` | Los datos no pasan la validación (campos, consentimiento, honeypot, más de 1000 caracteres) | Mostrar el error de validación, **sin** respaldo |

### Reglas de respaldo (EmailJS)

La web usa EmailJS cuando:

- recibe `fallback`;
- el proxy responde 5xx, 429 o 401;
- pasan **8 s** sin respuesta (tiempo agotado);
- falla la red.

Con `invalid` no hay respaldo. Si Sidobe responde `INVALID_DEVICE_WHATSAPP`, el proxy lo registra en el log (hay que revisar o volver a registrar el número) y devuelve `fallback`.

## Seguridad

- La clave de Sidobe vive solo como secreto del Worker (`SIDOBE_SECRET_KEY`, cabecera `X-Secret-Key`). Nunca en el repo, la web ni las tarjetas.
- La URL del proxy se configura en `assets/js/config.js` (`PROXY_URL`, vacía por defecto).
- Honeypot, validación en cliente y servidor, `textContent` en lugar de `innerHTML`.
- CORS del proxy restringido al dominio de KOOB (configurable).
- Límite de envíos por IP (`CF-Connecting-IP`) y por teléfono, y un solo mensaje por número en una ventana configurable (10 min por defecto), con contadores en Cloudflare KV (`RATE_KV`). Si no hay almacén o falla, el proxy no envía nada y responde `fallback`. Cuerpo máximo 8 KB (413). Origen no permitido: 403. Detalle en `worker/README.md`.
- No se cargan scripts de CDN sin SRI al final.
- Las pruebas simulan Sidobe y nunca envían mensajes reales.

## Disposición de archivos

`worker/` (proxy y pruebas), `docs/` (arquitectura y Sidobe), `docs/design/` (estilo y wireframes), `assets/js/quote-sender.js` (envío compartido), `assets/js/config.js`, `assets/js/formContact.js` (contacto), `assets/js/quote.js` (cotizador).

## Tareas manuales del usuario

El equipo no despliega ni toca cuentas externas. Le toca al usuario:

1. Registrar el número de KOOB en https://console.sidobe.com/whatsapp-devices
2. Crear la clave en https://console.sidobe.com/developer-tools/credential y guardarla como secreto `SIDOBE_SECRET_KEY` del Worker.
3. Desplegar el Worker en Cloudflare y poner su URL en `PROXY_URL` (`assets/js/config.js`).
4. En EmailJS, limitar el dominio permitido y rotar la clave pública.
5. Revisar precios y límites de Sidobe antes de publicar el cotizador (no están documentados).

## Pendiente de definir

Con `PROXY_URL` vacía, el cotizador aún no tiene comportamiento definido; lo decidirá quien implemente el cotizador (lo razonable: ir directo a EmailJS).
