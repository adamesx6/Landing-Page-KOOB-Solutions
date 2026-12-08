/*
 * Configuración pública de la web (sin secretos).
 *
 * PROXY_URL: URL del Cloudflare Worker que envía el WhatsApp por Sidobe.
 *   Vacía por defecto: si está vacía, los envíos van directo a EmailJS.
 *   La pone el usuario al desplegar el Worker (ver docs/arquitectura.md).
 *
 * EMAILJS: datos públicos del servicio y la plantilla que ya usaba el formulario
 *   de contacto. EmailJS está pensado para exponer esta clave pública; aun así,
 *   conviene limitar el dominio permitido en EmailJS y rotarla (tarea del usuario).
 *   La clave secreta de Sidobe NUNCA va aquí: vive solo en el Worker.
 */
(function (root) {
  'use strict';

  var config = Object.freeze({
    PROXY_URL: '',
    PROXY_TIMEOUT_MS: 8000,
    EMAILJS: Object.freeze({
      publicKey: 'user_ojMBkkLlijlxRCm8UuXjr',
      serviceId: 'service_7r3jb79',
      templateId: 'template_lbrk0xj',
    }),
  });

  if (typeof module === 'object' && module.exports) {
    module.exports = config;
  } else {
    root.KOOB_CONFIG = config;
  }
})(typeof self !== 'undefined' ? self : this);
