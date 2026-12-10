/*
 * Formulario de contacto (.php-email-form). Usa el módulo compartido
 * assets/js/quote-sender.js; aquí solo se leen los campos y se muestra el estado.
 * Los mensajes se muestran con textContent (nunca HTML).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else if (root.document && root.KoobQuoteSender) {
    api.setupContactForms(root.document, root.KoobQuoteSender.createQuoteSender());
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SENT_TEXT = 'Tu mensaje ha sido enviado. Gracias!';

  function fieldValue(form, name) {
    var el = form.querySelector('[name="' + name + '"]');
    return el && typeof el.value === 'string' ? el.value : '';
  }

  /** Convierte los campos del formulario en la entrada del módulo de envío. */
  function readContactForm(form) {
    return {
      name: fieldValue(form, 'nombre'),
      email: fieldValue(form, 'correo'),
      subject: fieldValue(form, 'asunto'),
      summary: fieldValue(form, 'mensaje'),
      phone: '',
      consent: false,
      website: fieldValue(form, 'website'),
    };
  }

  function show(el, visible) {
    if (!el) return;
    if (visible) el.classList.add('d-block');
    else el.classList.remove('d-block');
  }

  /** Envía un formulario y refleja el estado. Devuelve el resultado del módulo. */
  var sending = new WeakSet(); // evita envíos dobles mientras hay uno en curso

  function submitContactForm(form, sender) {
    if (sending.has(form)) return Promise.resolve({ ok: false, code: 'busy', message: '' });
    sending.add(form);
    var loading = form.querySelector('.loading');
    var errorBox = form.querySelector('.error-message');
    var sentBox = form.querySelector('.sent-message');

    show(errorBox, false);
    show(sentBox, false);
    show(loading, true); // visible mientras se envía

    return Promise.resolve()
      .then(function () { return sender.send(readContactForm(form)); })
      .catch(function () {
        return { ok: false, code: 'unexpected', message: 'No pudimos enviar tu mensaje. Inténtalo más tarde.' };
      })
      .then(function (result) {
        sending.delete(form);
        show(loading, false);
        if (result && result.ok) {
          if (sentBox) sentBox.textContent = SENT_TEXT;
          show(sentBox, true);
          if (typeof form.reset === 'function') form.reset();
        } else if (errorBox) {
          errorBox.textContent = (result && result.message) || 'No pudimos enviar tu mensaje.';
          show(errorBox, true);
        }
        return result;
      });
  }

  function setupContactForms(doc, sender) {
    var forms = doc.querySelectorAll('.php-email-form');
    Array.prototype.forEach.call(forms, function (form) {
      form.addEventListener('submit', function (event) {
        event.preventDefault();
        submitContactForm(form, sender);
      });
    });
  }

  return {
    readContactForm: readContactForm,
    submitContactForm: submitContactForm,
    setupContactForms: setupContactForms,
  };
});
