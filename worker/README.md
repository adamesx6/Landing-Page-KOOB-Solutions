# Proxy del cotizador (Cloudflare Worker → Sidobe)

Recibe el cotizador de la web y envía un WhatsApp al cliente desde el número de KOOB con el resumen para que lo confirme. La clave de Sidobe vive solo como secreto del Worker. Ver `docs/arquitectura.md` y `docs/sidobe-integracion.md`.

JavaScript, módulo ES, sin dependencias.

| Archivo | Qué es |
|---|---|
| `src/index.js` | El Worker |
| `test/worker.test.js` | Pruebas con Sidobe simulado (`fetch` falso) |
| `index.js` | Solo carga las pruebas para que funcione `node --test worker/` |
| `wrangler.toml` | Configuración del Worker (sin secretos) |

## Contrato

`POST` con `Content-Type: application/json`:

```json
{"name": "...", "phone": "+18095550123", "email": "...", "summary": "...", "consent": true, "website": ""}
```

Respuesta `{"status": "ok" | "fallback" | "invalid", "code"?: "..."}`:

| Caso | HTTP | Respuesta |
|---|---|---|
| WhatsApp enviado | 200 | `{"status":"ok"}` |
| Honeypot `website` lleno (no se envía nada) | 200 | `{"status":"ok"}` |
| Número sin WhatsApp | 200 | `{"status":"fallback"}` |
| Sidobe: 401, 429, 5xx, 503, `INVALID_DEVICE_WHATSAPP`, red caída o más de 3,5 s | 200 | `{"status":"fallback"}` |
| Falta `SIDOBE_SECRET_KEY` o `SENDER_PHONE` | 200 | `{"status":"fallback"}` |
| Límite superado (IP, teléfono o mensaje reciente al mismo número) | 429 | `{"status":"fallback","code":"RATE_LIMITED"}` y `Retry-After` |
| Sin almacén `RATE_KV` o el almacén falla | 200 | `{"status":"fallback"}` (no se envía nada) |
| Cuerpo inválido | 400 | `{"status":"invalid","code":"..."}` |
| Cuerpo de más de 8 KB | 413 | `invalid`, `BODY_TOO_LARGE` |
| `Content-Type` distinto de JSON | 415 | `invalid`, `UNSUPPORTED_MEDIA_TYPE` |
| Método distinto de POST/OPTIONS | 405 | `invalid`, `METHOD_NOT_ALLOWED` |
| Origen distinto de `ALLOWED_ORIGIN` | 403 | `invalid`, `ORIGIN_NOT_ALLOWED` |

Códigos de validación: `INVALID_JSON`, `INVALID_BODY`, `INVALID_NAME` (2–100 caracteres, una línea), `INVALID_PHONE` (E.164; se aceptan espacios, guiones, puntos, paréntesis y prefijo `00`), `INVALID_EMAIL` (opcional; máx. 254), `INVALID_SUMMARY`, `CONSENT_REQUIRED` (`consent` debe ser `true`), `MESSAGE_TOO_LONG` (el resumen o el mensaje final pasa de 1000 caracteres).

Flujo: valida → `POST /utilities/check-number` → si `data.is_registered` es `true`, `POST /send-message` con `phone`, `message`, `sender_phone` (de `SENDER_PHONE`) e `is_async:false`, cabecera `X-Secret-Key` (de `SIDOBE_SECRET_KEY`).

Las respuestas nunca incluyen la clave ni los mensajes de Sidobe. Los errores se registran con `console.error` (ruta, código HTTP y `error_code`), sin datos personales. `INVALID_DEVICE_WHATSAPP` deja un aviso claro en el log: hay que revisar o volver a registrar el número.

## Entorno

| Variable | Tipo | Dónde |
|---|---|---|
| `SIDOBE_SECRET_KEY` | **Secreto** | `wrangler secret put` (nunca en el repo) |
| `SENDER_PHONE` | Variable | `wrangler.toml` (`[vars]`), E.164 |
| `ALLOWED_ORIGIN` | Variable | `wrangler.toml` (`[vars]`), dominio de la web (varios separados por comas). Antes `ALLOWED_ORIGINS`, aún aceptado |
| `RATE_KV` | **Binding KV** | `wrangler.toml` (`[[kv_namespaces]]`) |
| `RATE_IP_MAX` / `RATE_IP_WINDOW_SECONDS` | Variable opcional | Envíos por IP por ventana (10 por 3600 s) |
| `RATE_PHONE_MAX` / `RATE_PHONE_WINDOW_SECONDS` | Variable opcional | Envíos por teléfono por ventana (3 por 86400 s) |
| `DEDUP_WINDOW_SECONDS` | Variable opcional | Un solo mensaje por número en esta ventana (600 s = 10 min) |

## Límites y antiabuso

- **CORS:** solo el origen de `ALLOWED_ORIGIN`; las respuestas llevan `Access-Control-Allow-Origin` igual a ese origen (nunca `*`) y `Vary: Origin`. `OPTIONS` válido -> 204; otro origen -> 403. Sin cabecera `Origin` (curl, servidores) no se rechaza por CORS, pero sí se aplican todos los límites.
- **Orden:** origen -> almacén -> límite por IP (`CF-Connecting-IP`) -> tamaño (8 KB) y validación -> límites por teléfono -> Sidobe. Un envío inválido no gasta el límite del teléfono.
- **Almacén:** interfaz `get(key)` / `put(key, value, ttlSeconds)` en `src/rate-limit.js`. `MemoryStore` (pruebas, reloj inyectable) y `KVStore` (Cloudflare KV, binding `RATE_KV`). Las claves guardan un hash SHA-256 de la IP y el teléfono, nunca el valor en claro.
- **Limitación conocida:** KV no es atómico ni inmediatamente consistente entre regiones; los límites son de mejor esfuerzo y una ráfaga muy concurrente podría colar algunos envíos extra. KV exige TTL mínimo de 60 s. Para garantía estricta, migrar a Durable Objects.
- Sin binding `RATE_KV` (o si KV falla) el proxy **no envía nada** y responde `fallback`.

### Configurar KV al desplegar

```bash
cd worker
npx wrangler kv namespace create RATE_KV   # copiar el id que devuelve
# pegar el id en wrangler.toml, bloque [[kv_namespaces]] (binding = "RATE_KV")
```

Para probar en local con `wrangler dev`, la clave va en `worker/.dev.vars` (ignorado por git). No subirlo nunca.

## Pruebas

```bash
node --test worker/      # solo el Worker
npm run ci               # todo el repo, incluye el Worker
```

Sidobe siempre se simula. Las pruebas usan una clave ficticia y comprueban que no aparece en ninguna respuesta, cabecera ni log.

## Pasos manuales del usuario

El equipo **no despliega ni tiene claves**. Estos pasos los hace el usuario:

1. Registrar el número de KOOB en https://console.sidobe.com/whatsapp-devices
2. Crear la clave en https://console.sidobe.com/developer-tools/credential
3. Crear el namespace KV `RATE_KV` y pegar su id en `wrangler.toml`. Revisar que `SENDER_PHONE` sea el número registrado y que `ALLOWED_ORIGIN` tenga el dominio real de la web.
4. Desde `worker/`, iniciar sesión y guardar la clave como secreto (la pide por consola; no se escribe en ningún archivo):
   ```bash
   npx wrangler login
   npx wrangler secret put SIDOBE_SECRET_KEY
   ```
5. Desplegar:
   ```bash
   npx wrangler deploy
   ```
6. Poner la URL del Worker en `PROXY_URL` (`assets/js/config.js`).
7. Revisar precios y límites de Sidobe antes de publicar el cotizador (no están documentados).
