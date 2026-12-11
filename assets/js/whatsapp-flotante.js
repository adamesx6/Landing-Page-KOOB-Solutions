/*
 * Botón flotante de WhatsApp (T5).
 * En móvil (< 768 px) el botón sube mientras el cotizador está en pantalla,
 * para no tapar el botón «Siguiente». Sin dependencias.
 * Si el navegador no tiene IntersectionObserver, el botón se queda en su sitio.
 */
(function () {
  'use strict';

  var boton = document.getElementById('whatsapp-flotante');
  var cotizador = document.getElementById('cotizador');
  if (!boton || !cotizador || !('IntersectionObserver' in window) || !window.matchMedia) return;

  var movil = window.matchMedia('(max-width: 767px)');
  var visible = false;

  function actualizar() {
    boton.classList.toggle('whatsapp-flotante--elevado', movil.matches && visible);
  }

  new IntersectionObserver(function (entradas) {
    visible = entradas.some(function (entrada) { return entrada.isIntersecting; });
    actualizar();
  }).observe(cotizador);

  if (movil.addEventListener) movil.addEventListener('change', actualizar);
  actualizar();
})();
