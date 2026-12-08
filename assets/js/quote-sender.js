/*
 * Módulo de envío compartido por el formulario de contacto y el cotizador.
 *
 * Flujo (ver docs/arquitectura.md, «Contrato web ↔ proxy»):
 *   1. Honeypot lleno → no se hace ninguna petición.
 *   2. Validación en el borde (nombre, correo, resumen y teléfono E.164).
 *   3. Si hay PROXY_URL y el envío puede ir por WhatsApp (teléfono + consentimiento
 *      + resumen de hasta 1000 caracteres), POST JSON al proxy con tope de 8 s.
 *        - {status:'ok'}       → enviado por WhatsApp.
 *        - {status:'invalid'}  → error de validación, SIN respaldo.
 *        - 'fallback', 5xx, 429, 401, tiempo agotado, error de red o respuesta
 *          desconocida → respaldo por EmailJS.
 *   4. Respaldo: EmailJS con el servicio y la plantilla existentes; el resumen
 *      completo va en el campo «mensaje» de la plantilla.
 *
 * Resultado: {ok:true, channel:'whatsapp'|'email'} o {ok:false, code, message}.
 * El módulo no toca el DOM ni muestra nada: eso lo hace quien lo usa.
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.KoobQuoteSender = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_TIMEOUT_MS = 8000;
  var MAX_SUMMARY = 1000; // tope del proxy (docs/arquitectura.md)
  var MAX_NAME = 100;
  var MAX_EMAIL = 254;
  var E164 = /^\+[1-9]\d{7,14}$/;
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  var COMPANY_NAME = 'KOOB Solutions';
  var COMPANY_EMAIL = 'info@koobsolutions.com';
  var DEFAULT_SUBJECT = 'Solicitud desde la web';

  var MESSAGES = {
    validation: 'Revisa los datos del formulario: nombre, correo y mensaje son obligatorios.',
    phone: 'El teléfono debe tener formato internacional, por ejemplo +18297817899.',
    invalid: 'No pudimos procesar tu solicitud. Revisa los datos e inténtalo de nuevo.',
    email_failed: 'No pudimos enviar tu solicitud. Inténtalo más tarde o escríbenos por WhatsApp.',
    rejected: 'No pudimos enviar tu solicitud.',
    config: 'El envío no está configurado.',
  };

  // Instancias de EmailJS ya inicializadas: garantiza una sola inicialización.
  var initialized = new WeakSet();

  function asText(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  /** Normaliza y valida los datos de entrada. Devuelve {data} o {error}. */
  function normalize(input) {
    var src = input && typeof input === 'object' ? input : {};
    var data = {
      name: asText(src.name),
      phone: asText(src.phone).replace(/[\s()-]/g, ''),
      email: asText(src.email),
      summary: asText(src.summary),
      subject: asText(src.subject),
      consent: src.consent === true,
      website: typeof src.website === 'string' ? src.website : '',
    };

    if (!data.name || data.name.length > MAX_NAME ||
        !data.email || data.email.length > MAX_EMAIL || !EMAIL.test(data.email) ||
        !data.summary) {
      return { error: fail('validation') };
    }
    if (data.phone && !E164.test(data.phone)) {
      return { error: fail('validation', MESSAGES.phone) };
    }
    return { data: data };
  }

  function fail(code, message, extra) {
    var result = { ok: false, code: code, message: message || MESSAGES[code] || MESSAGES.rejected };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) result[k] = extra[k];
      }
    }
    return result;
  }

  function canUseWhatsApp(proxyUrl, data) {
    return Boolean(proxyUrl) && data.consent && Boolean(data.phone) && data.summary.length <= MAX_SUMMARY;
  }

  /**
   * Llama al proxy. Devuelve 'ok', 'invalid' (con code) o 'fallback'.
   * Nunca lanza: cualquier fallo de red o tiempo agotado se traduce en 'fallback'.
   */
  function callProxy(deps, data) {
    var controller = typeof deps.AbortController === 'function' ? new deps.AbortController() : null;
    var timer = null;
    var timedOut = false;

    var timeout = new Promise(function (resolve) {
      timer = deps.setTimeout(function () {
        timedOut = true;
        if (controller) controller.abort();
        resolve({ status: 'fallback', reason: 'timeout' });
      }, deps.timeoutMs);
    });

    var body = JSON.stringify({
      name: data.name,
      phone: data.phone,
      email: data.email,
      summary: data.summary,
      consent: data.consent,
      website: data.website,
    });

    var request = Promise.resolve()
      .then(function () {
        return deps.fetch(deps.proxyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: body,
          signal: controller ? controller.signal : undefined,
        });
      })
      .then(function (res) {
        var status = res && typeof res.status === 'number' ? res.status : 0;
        if (status === 401 || status === 429 || status >= 500) {
          return { status: 'fallback', reason: 'http_' + status };
        }
        return Promise.resolve()
          .then(function () { return res.json(); })
          .then(function (json) {
            var s = json && json.status;
            if (s === 'ok' && status >= 200 && status < 300) return { status: 'ok' };
            if (s === 'invalid') {
              return { status: 'invalid', code: typeof json.code === 'string' ? json.code : undefined };
            }
            return { status: 'fallback', reason: s === 'fallback' ? 'proxy' : 'unexpected' };
          }, function () {
            return { status: 'fallback', reason: 'bad_json' };
          });
      })
      .catch(function () {
        return { status: 'fallback', reason: timedOut ? 'timeout' : 'network' };
      });

    return Promise.race([request, timeout]).then(function (outcome) {
      deps.clearTimeout(timer);
      return outcome;
    });
  }

  function sendEmail(deps, data) {
    var cfg = deps.emailConfig;
    var emailjs = deps.emailjs;
    if (!emailjs || typeof emailjs.send !== 'function' || !cfg || !cfg.serviceId || !cfg.templateId) {
      return Promise.resolve(fail('config'));
    }
    initEmailOnce(emailjs, cfg.publicKey);

    // Mismos nombres de campo que la plantilla existente (formulario de contacto).
    var params = {
      nombre: data.name,
      correo: data.email,
      asunto: data.subject || DEFAULT_SUBJECT,
      mensaje: data.summary,
      nombreEmpresa: COMPANY_NAME,
      correoEmpresa: COMPANY_EMAIL,
    };

    return Promise.resolve()
      .then(function () { return emailjs.send(cfg.serviceId, cfg.templateId, params); })
      .then(function () {
        return { ok: true, channel: 'email' };
      }, function () {
        return fail('email_failed');
      });
  }

  // Única inicialización de EmailJS de toda la web.
  function initEmailOnce(emailjs, publicKey) {
    if (initialized.has(emailjs)) return;
    if (typeof emailjs.init === 'function' && publicKey) emailjs.init(publicKey);
    initialized.add(emailjs);
  }

  /**
   * Crea un emisor. Todas las dependencias se pueden inyectar (pruebas).
   * @param {object} [options]
   * @param {object} [options.config]  objeto tipo KOOB_CONFIG ({PROXY_URL, PROXY_TIMEOUT_MS, EMAILJS})
   * @param {Function} [options.fetch]
   * @param {object} [options.emailjs]
   */
  function createQuoteSender(options) {
    var opts = options || {};
    var g = typeof globalThis !== 'undefined' ? globalThis : {};
    var config = opts.config || g.KOOB_CONFIG || {};
    var timeoutMs = Number(config.PROXY_TIMEOUT_MS);

    function deps() {
      return {
        proxyUrl: typeof config.PROXY_URL === 'string' ? config.PROXY_URL.trim() : '',
        timeoutMs: timeoutMs > 0 ? timeoutMs : DEFAULT_TIMEOUT_MS,
        emailConfig: config.EMAILJS,
        fetch: opts.fetch || (typeof g.fetch === 'function' ? g.fetch.bind(g) : null),
        emailjs: opts.emailjs || g.emailjs,
        AbortController: opts.AbortController || g.AbortController,
        // Se leen en cada envío para respetar relojes simulados.
        setTimeout: opts.setTimeout || function (fn, ms) { return setTimeout(fn, ms); },
        clearTimeout: opts.clearTimeout || function (id) { return clearTimeout(id); },
      };
    }

    function send(input) {
      var src = input && typeof input === 'object' ? input : {};
      // Honeypot: un humano no ve el campo. Si viene lleno, no se envía nada.
      if (typeof src.website === 'string' && src.website.trim() !== '') {
        return Promise.resolve(fail('honeypot', MESSAGES.rejected));
      }

      var checked = normalize(src);
      if (checked.error) return Promise.resolve(checked.error);
      var data = checked.data;
      var d = deps();

      if (!canUseWhatsApp(d.proxyUrl, data) || typeof d.fetch !== 'function') {
        return sendEmail(d, data);
      }

      return callProxy(d, data).then(function (outcome) {
        if (outcome.status === 'ok') return { ok: true, channel: 'whatsapp' };
        if (outcome.status === 'invalid') {
          return fail('invalid', MESSAGES.invalid, outcome.code ? { proxyCode: outcome.code } : null);
        }
        return sendEmail(d, data);
      });
    }

    return { send: send };
  }

  return {
    createQuoteSender: createQuoteSender,
    MAX_SUMMARY: MAX_SUMMARY,
    DEFAULT_TIMEOUT_MS: DEFAULT_TIMEOUT_MS,
    MESSAGES: MESSAGES,
  };
});
