/*
 * Cotizador por pasos (sección #cotizador). Es una solicitud, sin cálculo de precio.
 * Valida cada paso, muestra el progreso y envía con assets/js/quote-sender.js.
 * Todo texto dinámico se escribe con textContent (nunca innerHTML).
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else if (root.document && root.KoobQuoteSender) {
    api.setupQuote(root.document, root.KoobQuoteSender.createQuoteSender());
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TOTAL = 5;
  var WA_NUMBER = '18297817899';
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var CHOICES = [
    { name: 'tipo', msg: 'Elige qué quieres construir para continuar.' },
    { name: 'alcance', msg: 'Elige el alcance para continuar.' },
    { name: 'plazo', msg: 'Elige un plazo para continuar.' },
    { name: 'presupuesto', msg: 'Elige un presupuesto aproximado para continuar.' },
  ];
  var TEXT = {
    whatsapp: 'Enviado por WhatsApp, revisa tu mensaje para confirmar',
    email: 'Enviado por correo, te contactaremos',
    failed: 'Inténtalo de nuevo o escríbenos por WhatsApp.',
  };

  /** Teléfono a E.164. Acepta 10 dígitos (RD, +1), 1 + 10 dígitos o +código. '' si no es válido. */
  function normalizePhone(raw) {
    var text = String(raw || '').trim();
    var digits = text.replace(/\D/g, '');
    if (text.charAt(0) === '+') {
      return /^[1-9]\d{7,14}$/.test(digits) ? '+' + digits : '';
    }
    if (/^\d{10}$/.test(digits)) return '+1' + digits;
    if (/^1\d{10}$/.test(digits)) return '+' + digits;
    return '';
  }

  /** Valida un paso (1..5). Valores: {tipo, alcance, plazo, presupuesto, nombre, telefono, correo, consent}. */
  function validateStep(step, v) {
    var errors = {};
    if (step >= 1 && step <= 4) {
      var c = CHOICES[step - 1];
      if (!v[c.name]) errors[c.name] = c.msg;
    } else if (step === 5) {
      var name = String(v.nombre || '').trim();
      if (name.length < 2) errors.nombre = 'Escribe tu nombre (mínimo 2 letras).';
      else if (name.length > 100) errors.nombre = 'El nombre es demasiado largo.';
      if (!normalizePhone(v.telefono)) {
        errors.telefono = 'Escribe tu teléfono con 10 dígitos, por ejemplo 829-781-7899.';
      }
      var mail = String(v.correo || '').trim();
      if (!EMAIL.test(mail) || mail.length > 254) errors.correo = 'Escribe un correo válido, por ejemplo tu@correo.com.';
      if (v.consent !== true) errors.consentimiento = 'Marca la casilla para que podamos escribirte por WhatsApp.';
    }
    return errors;
  }

  /** Texto del resumen (máximo 1000 caracteres, tope del proxy). */
  function buildSummary(v) {
    var text = [
      'Hola, soy ' + String(v.nombre || '').trim() + '. Quiero una cotización con KOOB Solutions.',
      'Proyecto: ' + v.tipo,
      'Alcance: ' + v.alcance,
      'Plazo: ' + v.plazo,
      'Presupuesto aproximado: ' + v.presupuesto,
      'Teléfono: ' + normalizePhone(v.telefono),
      'Correo: ' + String(v.correo || '').trim(),
    ].join('\n');
    return text.length > 1000 ? text.slice(0, 1000) : text;
  }

  function whatsappUrl(summary) {
    return 'https://wa.me/' + WA_NUMBER + '?text=' + encodeURIComponent(summary);
  }

  function setupQuote(doc, sender) {
    var form = doc.getElementById('quoteForm');
    if (!form) return null;
    var $ = function (id) { return doc.getElementById(id); };
    var steps = Array.prototype.slice.call(form.querySelectorAll('.cot-paso'));
    var current = 1;
    var sending = false;

    function show(el, visible) { if (el) el.hidden = !visible; }

    function values() {
      var v = { consent: $('cot-consentimiento').checked };
      CHOICES.forEach(function (c) {
        var checked = form.querySelector('input[name="' + c.name + '"]:checked');
        v[c.name] = checked ? checked.value : '';
      });
      v.nombre = $('cot-nombre').value;
      v.telefono = $('cot-telefono').value;
      v.correo = $('cot-correo').value;
      v.website = $('cot-website').value;
      return v;
    }

    function showErrors(errors, focus) {
      var keys = Object.keys(errors);
      Array.prototype.forEach.call(form.querySelectorAll('[data-error-for]'), function (p) {
        var msg = errors[p.getAttribute('data-error-for')];
        p.textContent = msg || '';
        p.hidden = !msg;
      });
      Array.prototype.forEach.call(form.querySelectorAll('input[type="text"], input[type="tel"], input[type="email"]'), function (input) {
        if (errors[input.name]) input.setAttribute('aria-invalid', 'true');
        else input.removeAttribute('aria-invalid');
      });
      var general = $('cot-error-paso');
      general.textContent = keys.length ? (keys.length === 1 ? 'Revisa 1 campo.' : 'Revisa ' + keys.length + ' campos.') : '';
      general.hidden = !keys.length;
      if (focus && keys.length) {
        var first = form.querySelector('input[name="' + keys[0] + '"]');
        if (first && typeof first.focus === 'function') first.focus();
      }
    }

    function goTo(n) {
      current = n;
      steps.forEach(function (s) { s.hidden = Number(s.getAttribute('data-step')) !== n; });
      $('cot-paso-texto').textContent = 'Paso ' + n + ' de ' + TOTAL;
      $('cot-progreso').setAttribute('aria-valuenow', String(n));
      $('cot-barra').style.width = (n * 100 / TOTAL) + '%';
      show($('cot-atras'), n > 1);
      show($('cot-siguiente'), n < TOTAL);
      show($('cot-enviar'), n === TOTAL);
      showErrors({}, false);
    }

    // Al cambiar de paso con los botones, el foco pasa al primer control del paso nuevo:
    // si no, queda en un botón que se oculta (Siguiente en el paso 5, Atrás en el 1) y se pierde.
    function focusStep(n) {
      var step = form.querySelector('.cot-paso[data-step="' + n + '"]');
      if (!step) return;
      var target = step.querySelector('input[type="radio"]:checked') || step.querySelector('input:not([tabindex="-1"])');
      if (target && typeof target.focus === 'function') target.focus();
    }

    function panel(name) {
      show(form, name === 'form');
      show($('cot-enviando'), name === 'enviando');
      show($('cot-exito'), name === 'exito');
      show($('cot-fallo'), name === 'fallo');
    }

    function firstProblem() {
      var v = values();
      for (var n = 1; n <= TOTAL; n++) {
        var errors = validateStep(n, v);
        if (Object.keys(errors).length) return { step: n, errors: errors };
      }
      return null;
    }

    function submit() {
      if (sending) return Promise.resolve();
      var problem = firstProblem();
      if (problem) {
        // Con datos inválidos o sin consentimiento no sale ninguna petición.
        panel('form');
        goTo(problem.step);
        showErrors(problem.errors, true);
        return Promise.resolve();
      }
      var v = values();
      var summary = buildSummary(v);
      var link = whatsappUrl(summary);
      sending = true;
      panel('enviando');
      return Promise.resolve()
        .then(function () {
          return sender.send({
            name: v.nombre,
            phone: normalizePhone(v.telefono),
            email: v.correo,
            summary: summary,
            subject: 'Solicitud de cotización',
            consent: v.consent,
            website: v.website,
          });
        })
        .catch(function () { return { ok: false, code: 'unexpected' }; })
        .then(function (result) {
          sending = false;
          $('cot-resumen').textContent = summary;
          $('cot-whatsapp').setAttribute('href', link);
          $('cot-whatsapp-error').setAttribute('href', link);
          if (result && result.ok) {
            $('cot-exito-titulo').textContent = result.channel === 'whatsapp' ? TEXT.whatsapp : TEXT.email;
            panel('exito');
            $('cot-exito-titulo').focus();
          } else {
            $('cot-fallo-texto').textContent = ' ' + ((result && result.message) || TEXT.failed);
            panel('fallo');
            $('cot-reintentar').focus();
          }
          return result;
        });
    }

    $('cot-siguiente').addEventListener('click', function () {
      var errors = validateStep(current, values());
      if (Object.keys(errors).length) { showErrors(errors, true); return; }
      goTo(current + 1);
      focusStep(current);
    });
    $('cot-atras').addEventListener('click', function () {
      if (current > 1) { goTo(current - 1); focusStep(current); }
    });
    form.addEventListener('submit', function (e) { e.preventDefault(); submit(); });
    $('cot-reintentar').addEventListener('click', function () { submit(); });
    $('cot-editar').addEventListener('click', function () { panel('form'); goTo(TOTAL); focusStep(TOTAL); });

    goTo(1);
    return { goTo: goTo, submit: submit };
  }

  return {
    normalizePhone: normalizePhone,
    validateStep: validateStep,
    buildSummary: buildSummary,
    whatsappUrl: whatsappUrl,
    setupQuote: setupQuote,
  };
});
