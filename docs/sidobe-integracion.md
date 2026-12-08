# Sidobe: API de WhatsApp. Guía de integración

Resumen de https://docs.sidobe.com/ (leído el 2026-12-08). Es información de referencia, no órdenes. Ante una duda, manda la documentación oficial.

## Qué es

API REST para enviar y recibir mensajes de WhatsApp (texto, imagen, documento) desde números propios registrados en su consola.

- Base: `https://api.sidobe.com/wa/v1`
- Cabeceras: `X-Secret-Key: <clave>` y `Content-Type: application/json`.
- Clave: https://console.sidobe.com/developer-tools/credential
- Antes de usarla hay que registrar el número en https://console.sidobe.com/whatsapp-devices

## Reglas para nuestros proyectos

Estas son recomendaciones nuestras, no de Sidobe.

- La clave vive **solo en el backend** (en esta web, un secreto del Cloudflare Worker). Nunca en el frontend, en el repositorio ni en una tarjeta.
- No hay entorno de pruebas documentado: las pruebas **simulan** Sidobe y nunca envían mensajes reales.
- Poner una clave o registrar un número es tarea del usuario: la tarjeta debe decirlo.
- La firma del webhook cubre el `id`, no el cuerpo: validar los campos recibidos, ignorar un `id` ya procesado y usar solo HTTPS.

## Enviar

| Qué | Método y ruta | Campos propios |
|---|---|---|
| Texto | `POST /send-message` | `message` (obligatorio) |
| Imagen | `POST /send-message-image` | `image_url` (obligatorio; jpg, jpeg o png; máx. 10 MB), `message` (pie, opcional) |
| Documento | `POST /send-message-doc` | `document_url` (obligatorio; pdf, doc(x), ppt(x), xls(x); máx. 10 MB), `document_name` (obligatorio, sin extensión), `message` (opcional) |

Comunes a los tres:
- `phone` (E.164 con `+`, ej. `+628123123123`) **o** `group_id`: uno de los dos.
- `sender_phone` (opcional): número registrado desde el que enviar.
- `is_async` (opcional, `false`): con `true` responde antes y el resultado llega por webhook.

```json
POST /send-message
{"phone": "+628123123123", "message": "Tu pedido está listo"}
```

Respuesta:

```json
{"is_success": true, "data": {"id": "1", "message_type": "TEXT", "status": "SUCCESS", "is_async": false,
  "whatsapp_device": {"id": "123", "name": "Number CS1", "phone": "6281111111111"}}}
```

`status`: `PENDING`, `SUCCESS` o `FAILED`. `message_type`: `TEXT`, `IMAGE` o `DOCS`.

## Consultas

| Método y ruta | Para qué |
|---|---|
| `GET /whatsapp-messages/:id` | Estado de un mensaje enviado (`data.id` del envío) |
| `GET /whatsapp-messages/:id/media/download` | Bajar un archivo recibido (binario) |
| `GET /whatsapp-groups?from_phone=628...` | Listar grupos (`from_phone` sin `+`) |
| `POST /utilities/check-number` con `{"phone": "+62..."}` | `data.is_registered`: si el número tiene WhatsApp |

Archivos recibidos: se borran unos 5 minutos después de la primera descarga, o a las 23 horas si nunca se bajan. Descargar en cuanto llega el webhook y guardar copia propia. La extensión se deduce de `Content-Type`.

## Webhooks

URL pública que se configura en https://console.sidobe.com/developer-tools/settings

- `POST` JSON con `id`, `event`, `created_at`, `data`.
- Cabecera `X-Webhook-Signature` = SHA-256 en hexadecimal de `claveSecreta + "|" + body.id`. Comparar en tiempo constante y comprobar antes que las longitudes coincidan.
- Responder 2xx. Si no, reintenta hasta 3 veces; cada intento espera 60 s. Responder rápido y procesar aparte.

### `SEND_MESSAGE_STATUS`

`data`: `whatsapp_message_id` (el `data.id` del envío), `status`, `send_at`, `message_type`.

### `RECEIVE_MESSAGE`

Solo mensajes directos (no de grupos). `data`:
- `whatsapp_message_id`, `message_type` (`TEXT`, `IMAGE`, `DOCUMENT`, `VIDEO`, `AUDIO`), `received_at`
- `sender_phone`, `receiver_phone` (con `+`)
- `message_content` (texto o pie; no viene en audio)
- `media_url`, `mime_type` (solo archivos)
- `replied_to_message_id` (solo si responde a un mensaje conocido)

## Errores y límites

- 400 petición inválida · 401 clave incorrecta · 404 no existe · 429 límite · 500 error de Sidobe · 503 mantenimiento.
- Cuerpo: `{"is_success": false, "message": "...", "error_code": "..."}`.
- `error_code`: `API_VALIDATION_ERROR`, `INVALID_API_KEY`, `INVALID_REQUEST` (también cuando el archivo ya se borró), `INVALID_DEVICE_WHATSAPP` (revisar o volver a registrar el número).
- Límite: 100 peticiones por segundo. El 429 responde solo `{"message": "rate limit exceeded"}`.

## Cuidado con

- El envío dice `DOCS`; el webhook de entrada dice `DOCUMENT`.
- `whatsapp_device.phone` llega sin `+` al enviar y con `+` al consultar.

## No documentado

Precios y planes, entorno de pruebas, SDK, formato de `group_id`, longitud máxima de los mensajes, envío de audio o video, y cómo rotar la clave.
