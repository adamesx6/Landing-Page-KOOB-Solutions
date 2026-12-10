// Límites de envío del proxy y almacén de contadores.
//
// Interfaz del almacén (`CounterStore`), asíncrona:
//   get(key)                     -> Promise<string | null>
//   put(key, value, ttlSeconds)  -> Promise<void>   (la clave expira sola tras ttlSeconds)
//
// Hay dos implementaciones: `MemoryStore` (pruebas, reloj inyectable) y `KVStore` (Cloudflare KV, binding RATE_KV).
// Cloudflare KV no es atómico ni inmediatamente consistente entre regiones: los límites son de "mejor esfuerzo"
// (un atacante muy concurrente podría colar unos pocos envíos extra). Para una garantía estricta habría que usar
// Durable Objects; ver worker/README.md.

export const DEFAULTS = {
  ipMax: 10, // envíos por IP...
  ipWindowSeconds: 3600, // ...por hora
  phoneMax: 3, // envíos por teléfono...
  phoneWindowSeconds: 86400, // ...por día
  dedupWindowSeconds: 600, // un solo mensaje por número cada 10 minutos
};

// KV exige expirationTtl >= 60 s.
const KV_MIN_TTL = 60;

export class MemoryStore {
  /** @param {() => number} now reloj en milisegundos (inyectable para simular el paso del tiempo) */
  constructor(now = Date.now) {
    this.now = now;
    this.map = new Map();
  }

  async get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= this.now()) {
      this.map.delete(key);
      return null;
    }
    return entry.value;
  }

  async put(key, value, ttlSeconds) {
    this.map.set(key, { value: String(value), expiresAt: this.now() + ttlSeconds * 1000 });
  }
}

export class KVStore {
  /** @param kv binding de Cloudflare KV (RATE_KV) */
  constructor(kv) {
    this.kv = kv;
  }

  get(key) {
    return this.kv.get(key);
  }

  put(key, value, ttlSeconds) {
    return this.kv.put(key, String(value), { expirationTtl: Math.max(KV_MIN_TTL, Math.ceil(ttlSeconds)) });
  }
}

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Lee la configuración de límites desde las variables del Worker (valores inválidos -> por defecto). */
export function limitsFromEnv(env = {}) {
  return {
    ipMax: positiveInt(env.RATE_IP_MAX, DEFAULTS.ipMax),
    ipWindowSeconds: positiveInt(env.RATE_IP_WINDOW_SECONDS, DEFAULTS.ipWindowSeconds),
    phoneMax: positiveInt(env.RATE_PHONE_MAX, DEFAULTS.phoneMax),
    phoneWindowSeconds: positiveInt(env.RATE_PHONE_WINDOW_SECONDS, DEFAULTS.phoneWindowSeconds),
    dedupWindowSeconds: positiveInt(env.DEDUP_WINDOW_SECONDS, DEFAULTS.dedupWindowSeconds),
  };
}

/** SHA-256 en hexadecimal: las claves del almacén no guardan IP ni teléfonos en claro. */
export async function hashKey(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Contador de ventana fija: la ventana empieza en el primer hecho y vence al pasar `windowSeconds`.
 * Guarda "cuenta|inicioMs". Devuelve {allowed, retryAfter}. Si `consume` es true, cuenta este intento.
 */
async function fixedWindow(store, key, max, windowSeconds, nowMs) {
  const raw = await store.get(key);
  let count = 0;
  let start = nowMs;
  if (raw) {
    const [c, s] = String(raw).split('|');
    const parsedCount = Number.parseInt(c, 10);
    const parsedStart = Number.parseInt(s, 10);
    if (Number.isFinite(parsedCount) && Number.isFinite(parsedStart) && nowMs - parsedStart < windowSeconds * 1000) {
      count = parsedCount;
      start = parsedStart;
    }
  }
  const remaining = Math.max(1, Math.ceil((start + windowSeconds * 1000 - nowMs) / 1000));
  if (count >= max) return { allowed: false, retryAfter: remaining };
  await store.put(key, `${count + 1}|${start}`, remaining);
  return { allowed: true, retryAfter: 0 };
}

/** Límite por IP. Devuelve {allowed, retryAfter}. */
export async function checkIp(store, ip, limits, nowMs) {
  const key = `ip:${await hashKey(ip || 'unknown')}`;
  return fixedWindow(store, key, limits.ipMax, limits.ipWindowSeconds, nowMs);
}

/**
 * Límites por teléfono: primero un solo mensaje por número dentro de la ventana (no cuenta en el tope diario si se
 * rechaza), luego el tope por periodo. Devuelve {allowed, retryAfter, reason}.
 */
export async function checkPhone(store, phone, limits, nowMs) {
  const hash = await hashKey(phone);
  const dedupKey = `dedup:${hash}`;
  const last = await store.get(dedupKey);
  if (last) {
    const lastMs = Number.parseInt(last, 10);
    const elapsed = Number.isFinite(lastMs) ? nowMs - lastMs : 0;
    if (elapsed < limits.dedupWindowSeconds * 1000) {
      return {
        allowed: false,
        reason: 'PHONE_RECENT',
        retryAfter: Math.max(1, Math.ceil((limits.dedupWindowSeconds * 1000 - elapsed) / 1000)),
      };
    }
  }
  const counter = await fixedWindow(store, `phone:${hash}`, limits.phoneMax, limits.phoneWindowSeconds, nowMs);
  if (!counter.allowed) return { allowed: false, reason: 'PHONE_LIMIT', retryAfter: counter.retryAfter };
  await store.put(dedupKey, String(nowMs), limits.dedupWindowSeconds);
  return { allowed: true, retryAfter: 0 };
}
