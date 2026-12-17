// Proxy del cotizador de KOOB hacia Sidobe (Cloudflare Worker, módulo ES, sin dependencias).
//
// Contrato (docs/arquitectura.md):
//   POST JSON {name, phone, email, summary, consent, website}
//   -> {status: 'ok' | 'fallback' | 'invalid', code?}
//
// Entorno:
//   SIDOBE_SECRET_KEY  secreto del Worker (`wrangler secret put`). Nunca en el repo.
//   SENDER_PHONE       número de KOOB registrado en Sidobe, en E.164.
//   ALLOWED_ORIGIN     origen permitido para CORS (uno o varios separados por comas). Se acepta también el
//                      nombre antiguo ALLOWED_ORIGINS.
//   RATE_KV            binding de Cloudflare KV con los contadores de límites (ver rate-limit.js).
//   RATE_IP_MAX, RATE_IP_WINDOW_SECONDS, RATE_PHONE_MAX, RATE_PHONE_WINDOW_SECONDS, DEDUP_WINDOW_SECONDS
//                      opcionales: ajustan los límites de envío.
//
// Las respuestas nunca incluyen la clave ni detalles de Sidobe: solo status y, en `invalid`, un código propio.

import { KVStore, checkIp, checkPhone, limitsFromEnv } from './rate-limit.js';

export const SIDOBE_BASE = 'https://api.sidobe.com/wa/v1';
export const MAX_MESSAGE = 1000;
export const MAX_BODY_BYTES = 8 * 1024;
// Dos llamadas seguidas a Sidobe deben caber en los 8 s que espera la web.
export const SIDOBE_TIMEOUT_MS = 3500;

const LIMITS = { name: 100, email: 254, website: 200 };
const E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[A-Za-z]{2,}$/;
// Controles excepto \t y \n (permitidos solo en el resumen).
const CONTROL = /[\u0000-\u0008\u000B-\u001F\u007F]/;
const CONTROL_OR_NEWLINE = /[\u0000-\u001F\u007F]/;
// Enlaces: el mensaje sale desde el número de KOOB hacia un tercero, así que no se aceptan URL (phishing).
// Los correos del resumen son legítimos: se quitan antes de buscar enlaces.
const EMAIL_IN_TEXT = /[^\s@<>]+@[^\s@<>]+\.[A-Za-z]{2,}/g;
const LINK = /(?:[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:wa\.me|t\.me|bit\.ly|tinyurl\.com)\b|\b[a-z0-9-]+\.(?:com|net|org|io|me|co|do|app|xyz|top|info|link|ly|site|online|club|click)\b)/i;

/** true si el texto contiene algo parecido a un enlace (ignorando direcciones de correo). */
export function hasLink(text) {
  return LINK.test(String(text).replace(EMAIL_IN_TEXT, ' '));
}

/** Normaliza un teléfono a E.164 o devuelve null. Acepta espacios, guiones, puntos, paréntesis y prefijo 00. */
export function normalizePhone(value) {
  if (typeof value !== 'string' || value.length > 32) return null;
  let p = value.trim().replace(/[\s\-.()]/g, '');
  if (p.startsWith('00')) p = '+' + p.slice(2);
  return E164.test(p) ? p : null;
}

/** Arma el mensaje de WhatsApp que el cliente debe confirmar. */
export function buildMessage(name, summary) {
  return `Hola ${name}, somos KOOB Solutions. Recibimos tu solicitud de cotización:\n\n` +
    `${summary}\n\n` +
    'Responde «Confirmo» a este mensaje si los datos son correctos, o dinos qué cambiar.';
}

/**
 * Valida el cuerpo ya parseado. Devuelve {ok:true, data} o {ok:false, code}.
 * No comprueba el honeypot: eso se hace antes.
 */
export function validateBody(body) {
  const { name, phone, email, summary, consent } = body;

  if (typeof name !== 'string') return { ok: false, code: 'INVALID_NAME' };
  const cleanName = name.trim();
  if (cleanName.length < 2 || cleanName.length > LIMITS.name || CONTROL_OR_NEWLINE.test(cleanName) || hasLink(cleanName)) {
    return { ok: false, code: 'INVALID_NAME' };
  }

  const cleanPhone = normalizePhone(phone);
  if (!cleanPhone) return { ok: false, code: 'INVALID_PHONE' };

  let cleanEmail = '';
  if (email !== undefined && email !== null) {
    if (typeof email !== 'string') return { ok: false, code: 'INVALID_EMAIL' };
    cleanEmail = email.trim();
    if (cleanEmail && (cleanEmail.length > LIMITS.email || !EMAIL.test(cleanEmail))) {
      return { ok: false, code: 'INVALID_EMAIL' };
    }
  }

  if (typeof summary !== 'string') return { ok: false, code: 'INVALID_SUMMARY' };
  const cleanSummary = summary.replace(/\r\n?/g, '\n').trim();
  if (!cleanSummary || CONTROL.test(cleanSummary) || hasLink(cleanSummary)) return { ok: false, code: 'INVALID_SUMMARY' };
  if (cleanSummary.length > MAX_MESSAGE) return { ok: false, code: 'MESSAGE_TOO_LONG' };

  if (consent !== true) return { ok: false, code: 'CONSENT_REQUIRED' };

  const message = buildMessage(cleanName, cleanSummary);
  if (message.length > MAX_MESSAGE) return { ok: false, code: 'MESSAGE_TOO_LONG' };

  return { ok: true, data: { name: cleanName, phone: cleanPhone, email: cleanEmail, message } };
}

function allowedOrigins(env) {
  return String(env.ALLOWED_ORIGIN || env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsHeaders(origin, env) {
  if (!origin || !allowedOrigins(env).includes(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(payload, httpStatus, cors) {
  return new Response(JSON.stringify(payload), {
    status: httpStatus,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...cors,
    },
  });
}

const OK = { status: 'ok' };
const RATE_LIMITED = { status: 'fallback', code: 'RATE_LIMITED' };
const FALLBACK = { status: 'fallback' };
const invalid = (code) => ({ status: 'invalid', code });

/**
 * Llama a Sidobe. Devuelve {ok, httpStatus, body} o {ok:false, network:true} si falla la red o el tiempo.
 * Nunca lanza.
 */
async function callSidobe(fetchImpl, path, secret, payload, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${SIDOBE_BASE}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Secret-Key': secret },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    let body = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { ok: res.ok, httpStatus: res.status, body };
  } catch {
    return { ok: false, network: true };
  } finally {
    clearTimeout(timer);
  }
}

// Registra el fallo sin datos personales ni la clave: solo la ruta, el código HTTP y el error_code de Sidobe.
function logFailure(path, result) {
  const errorCode = result.body && typeof result.body.error_code === 'string'
    ? result.body.error_code.slice(0, 64)
    : undefined;
  if (errorCode === 'INVALID_DEVICE_WHATSAPP') {
    console.error(`[sidobe] INVALID_DEVICE_WHATSAPP en ${path}: revisar o volver a registrar el número de KOOB en la consola de Sidobe.`);
    return;
  }
  if (result.network) {
    console.error(`[sidobe] error de red o tiempo agotado en ${path}`);
    return;
  }
  console.error(`[sidobe] fallo en ${path}: HTTP ${result.httpStatus}${errorCode ? ` ${errorCode}` : ''}`);
}

/** Crea el manejador. `deps.fetch` permite simular Sidobe en las pruebas. */
export function createHandler(deps = {}) {
  const timeoutMs = deps.timeoutMs ?? SIDOBE_TIMEOUT_MS;
  const nowFn = deps.now ?? Date.now;

  return async function handle(request, env = {}) {
    const fetchImpl = deps.fetch ?? globalThis.fetch;
    const origin = request.headers.get('Origin');
    const cors = corsHeaders(origin, env);

    // Un navegador desde un origen no permitido no pasa. Sin Origin (curl, servidor) se permite: CORS no es autenticación.
    if (origin && !cors['Access-Control-Allow-Origin']) {
      return json(invalid('ORIGIN_NOT_ALLOWED'), 403, {});
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== 'POST') {
      return json(invalid('METHOD_NOT_ALLOWED'), 405, { ...cors, Allow: 'POST, OPTIONS' });
    }

    const contentType = request.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().startsWith('application/json')) {
      return json(invalid('UNSUPPORTED_MEDIA_TYPE'), 415, cors);
    }

    // Almacén de contadores: sin él no se envía nada (falla cerrado, para que no sirva de vía de spam).
    const store = deps.store ?? (env.RATE_KV ? new KVStore(env.RATE_KV) : null);
    if (!store) {
      console.error('[config] falta el binding RATE_KV: no se envía ningún mensaje');
      return json(FALLBACK, 200, cors);
    }
    const limits = limitsFromEnv(env);
    const rateLimited = (retryAfter) => json(RATE_LIMITED, 429, { ...cors, 'Retry-After': String(retryAfter) });

    // Límite por IP, antes de leer el cuerpo.
    try {
      const ipCheck = await checkIp(store, request.headers.get('CF-Connecting-IP'), limits, nowFn());
      if (!ipCheck.allowed) return rateLimited(ipCheck.retryAfter);
    } catch {
      console.error('[rate-limit] error del almacén de contadores (IP)');
      return json(FALLBACK, 200, cors);
    }

    const declared = Number(request.headers.get('Content-Length') || 0);
    if (declared > MAX_BODY_BYTES) return json(invalid('BODY_TOO_LARGE'), 413, cors);

    let raw;
    try {
      raw = await request.text();
    } catch {
      return json(invalid('INVALID_BODY'), 400, cors);
    }
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) {
      return json(invalid('BODY_TOO_LARGE'), 413, cors);
    }

    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      return json(invalid('INVALID_JSON'), 400, cors);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json(invalid('INVALID_BODY'), 400, cors);
    }

    // Honeypot: si viene lleno se responde ok sin enviar nada, para no dar pistas al bot.
    const { website } = body;
    if (website !== undefined && website !== null && website !== '') {
      if (typeof website !== 'string' || website.trim() !== '') return json(OK, 200, cors);
    }

    const result = validateBody(body);
    if (!result.ok) return json(invalid(result.code), 400, cors);
    const { phone, message } = result.data;

    const secret = env.SIDOBE_SECRET_KEY;
    const sender = normalizePhone(env.SENDER_PHONE);
    if (typeof secret !== 'string' || !secret || !sender) {
      console.error('[config] falta SIDOBE_SECRET_KEY o SENDER_PHONE no es E.164');
      return json(FALLBACK, 200, cors);
    }

    // Límites por teléfono y un solo mensaje por número dentro de la ventana.
    try {
      const phoneCheck = await checkPhone(store, phone, limits, nowFn());
      if (!phoneCheck.allowed) return rateLimited(phoneCheck.retryAfter);
    } catch {
      console.error('[rate-limit] error del almacén de contadores (teléfono)');
      return json(FALLBACK, 200, cors);
    }

    // 1. ¿El número tiene WhatsApp?
    const check = await callSidobe(fetchImpl, '/utilities/check-number', secret, { phone }, timeoutMs);
    if (!check.ok || !check.body || check.body.is_success === false) {
      logFailure('/utilities/check-number', check);
      return json(FALLBACK, 200, cors);
    }
    if (!check.body.data || check.body.data.is_registered !== true) {
      return json(FALLBACK, 200, cors);
    }

    // 2. Enviar el resumen desde el número de KOOB.
    const sent = await callSidobe(fetchImpl, '/send-message', secret, {
      phone,
      message,
      sender_phone: sender,
      is_async: false,
    }, timeoutMs);
    if (!sent.ok || !sent.body || sent.body.is_success !== true) {
      logFailure('/send-message', sent);
      return json(FALLBACK, 200, cors);
    }
    if (sent.body.data && sent.body.data.status === 'FAILED') {
      console.error('[sidobe] /send-message devolvió status FAILED');
      return json(FALLBACK, 200, cors);
    }

    return json(OK, 200, cors);
  };
}

const handle = createHandler();

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
