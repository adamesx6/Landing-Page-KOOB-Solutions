#!/usr/bin/env node
// Genera docs/design/wireframes/cotizador.html (cada estado en móvil y escritorio).
// Uso: node scripts/generar-cotizador.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SALIDA = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'docs/design/wireframes/cotizador.html');

const progreso = (n) => `<p class="lbl" style="margin:0">Paso ${n} de 5</p>
<div class="prog" role="progressbar" aria-valuemin="1" aria-valuemax="5" aria-valuenow="${n}" aria-label="Progreso del cotizador"><i style="width:${n * 20}%"></i></div>`;

const opciones = (lista, sel) => lista.map((t, i) =>
  `<div class="opc${i === sel ? ' sel' : ''}" role="radio" aria-checked="${i === sel}" tabindex="0"><span aria-hidden="true">${i === sel ? '✓' : '○'}</span> ${t}</div>`).join('');

const nav = (atras, sig, desactivado) => `<div class="nav2">${atras ? '<a class="btn s" href="#">Atrás</a>' : '<span></span>'}<a class="btn p" href="#"${desactivado ? ' aria-disabled="true"' : ''}>${sig}</a></div>`;

const campo = (l, v, extra = '', bad = '') => `<div class="campo"><label>${l}</label><div class="in${bad ? ' bad' : ''}"${bad ? ' aria-invalid="true"' : ''}>${v}</div>${extra}${bad ? `<p class="msg-err" role="alert">⚠ ${bad}</p>` : ''}</div>`;

const estados = [
  ['Paso 1: tipo de proyecto (estado vacío, sin selección)', `${progreso(1)}<h3>¿Qué quieres construir?</h3><div role="radiogroup" aria-label="Tipo de proyecto" style="margin-top:16px">${opciones(['Aplicación web', 'App móvil', 'Sistema a la medida', 'Otro / no estoy seguro'], -1)}</div><p class="ayuda">Elige una opción para continuar.</p>${nav(false, 'Siguiente', true)}`],
  ['Paso 1: con selección', `${progreso(1)}<h3>¿Qué quieres construir?</h3><div role="radiogroup" aria-label="Tipo de proyecto" style="margin-top:16px">${opciones(['Aplicación web', 'App móvil', 'Sistema a la medida', 'Otro / no estoy seguro'], 0)}</div>${nav(false, 'Siguiente')}`],
  ['Paso 2: alcance', `${progreso(2)}<h3>¿Qué tan grande es?</h3><div role="radiogroup" aria-label="Alcance" style="margin-top:16px">${opciones(['Algo sencillo (pocas pantallas)', 'Mediano (varios módulos)', 'Grande (varios equipos o sedes)'], 1)}</div>${nav(true, 'Siguiente')}`],
  ['Paso 3: plazo', `${progreso(3)}<h3>¿Para cuándo lo necesitas?</h3><div role="radiogroup" aria-label="Plazo" style="margin-top:16px">${opciones(['Lo antes posible', 'En 1 a 3 meses', 'Más de 3 meses', 'Sin fecha definida'], 1)}</div>${nav(true, 'Siguiente')}`],
  ['Paso 4: presupuesto aproximado', `${progreso(4)}<h3>¿Qué presupuesto tienes pensado?</h3><div role="radiogroup" aria-label="Presupuesto aproximado" style="margin-top:16px">${opciones(['Menos de RD$ 100,000', 'RD$ 100,000 a 300,000', 'Más de RD$ 300,000', 'Prefiero que me orienten'], 3)}</div><p class="ayuda">Es un aproximado, no te compromete.</p>${nav(true, 'Siguiente')}`],
  ['Paso 5: datos de contacto y consentimiento (vacío)', `${progreso(5)}<h3>¿Cómo te contactamos?</h3><div style="margin-top:16px">${campo('Nombre (obligatorio)', 'Tu nombre')}${campo('Teléfono con WhatsApp (obligatorio)', '829-781-7899', '<p class="ayuda">Ejemplo: 829-781-7899</p>')}${campo('Correo (opcional)', 'tu@correo.com')}</div><div class="chk"><i aria-hidden="true"></i><span>Acepto que KOOB me escriba por WhatsApp</span></div>${nav(true, 'Enviar solicitud', true)}<p class="ayuda">Marca la casilla para poder enviar.</p><p class="ayuda" aria-hidden="true">Campo oculto «website» (honeypot): fuera de pantalla, <code>tabindex="-1"</code>, <code>aria-hidden="true"</code>, nunca visible.</p>`],
  ['Paso 5: errores de validación (no se envía; el foco va al primer error)', `${progreso(5)}<div class="alerta e" role="alert"><span aria-hidden="true">⚠</span><p><strong>Revisa 2 campos</strong>Corrige lo marcado y vuelve a enviar.</p></div><div style="margin-top:16px">${campo('Nombre (obligatorio)', 'Ana Pérez')}${campo('Teléfono con WhatsApp (obligatorio)', '829-78', '', 'Escribe tu teléfono con 10 dígitos, por ejemplo 829-781-7899.')}</div><div class="chk"><i aria-hidden="true"></i><span>Acepto que KOOB me escriba por WhatsApp</span></div><p class="msg-err" role="alert">⚠ Marca la casilla para que podamos escribirte por WhatsApp.</p>${nav(true, 'Enviar solicitud')}`],
  ['Estado: enviando', `${progreso(5)}<h3>Enviando tu solicitud…</h3><p class="ayuda" role="status">Esto toma unos segundos. No cierres la página.</p><div class="nav2"><span></span><a class="btn p" href="#" aria-disabled="true" aria-busy="true"><span class="spin" aria-hidden="true"></span>Enviando…</a></div><p class="ayuda">Los botones y campos quedan bloqueados para evitar envíos duplicados. Máximo 8 s antes de usar el envío de respaldo.</p>`],
  ['Estado: éxito (siempre incluye «Continuar por WhatsApp»)', `<div class="alerta ok" role="status"><span aria-hidden="true">✓</span><p><strong>¡Listo, recibimos tu solicitud!</strong>Te escribiremos por WhatsApp al 829-781-7899 para confirmar los detalles.</p></div><div class="card" style="margin-top:16px"><h3>Resumen</h3><p class="ayuda">Aplicación web · Mediano · 1 a 3 meses · Prefiero que me orienten</p></div><div class="acc" style="display:flex;flex-direction:column;gap:12px;margin-top:24px"><a class="btn w" href="#">Continuar por WhatsApp</a><a class="btn s" href="#">Volver al inicio</a></div><p class="ayuda">«Continuar por WhatsApp» abre wa.me/18297817899 con el resumen prellenado. Se muestra también si el envío fue por correo de respaldo.</p>`],
  ['Estado: error de envío (fallaron el proxy y el respaldo)', `<div class="alerta e" role="alert"><span aria-hidden="true">⚠</span><p><strong>No pudimos enviar tu solicitud</strong>Tus datos siguen aquí. Inténtalo de nuevo o escríbenos por WhatsApp.</p></div><div class="acc" style="display:flex;flex-direction:column;gap:12px;margin-top:24px"><a class="btn p" href="#">Reintentar</a><a class="btn w" href="#">Escribir por WhatsApp</a></div><p class="ayuda">Los datos del formulario se conservan. El mensaje se muestra con <code>textContent</code>.</p>`],
];

const marco = (cl, cont) => `<div class="${cl}"><div class="sec"><div class="cot card">${cont}</div></div></div>`;
const bloques = estados.map(([t, c], i) => `<section aria-labelledby="e${i}"><h2 id="e${i}" style="font-size:20px;margin:16px auto 8px;max-width:1280px">${i + 1}. ${t}</h2>
<div class="par"><div><p class="etq">Móvil 375 px</p>${marco('movil', c)}</div><div><p class="etq">Escritorio 1280 px</p>${marco('escritorio', c)}</div></div></section>`).join('\n');

const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wireframe: cotizador por pasos</title><link rel="stylesheet" href="wire.css"></head>
<body>
<p class="nota"><a href="index.html">← Índice</a> · Cotizador por pasos: 5 pasos, barra de progreso con texto, casilla de consentimiento, estados enviando, éxito y error. Archivo generado con <code>node scripts/generar-cotizador.mjs</code>.</p>
<main>
${bloques}
</main></body></html>
`;
writeFileSync(SALIDA, html);
console.log('Generado', SALIDA, `(${estados.length} estados)`);
