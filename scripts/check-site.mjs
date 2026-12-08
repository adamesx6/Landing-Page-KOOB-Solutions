#!/usr/bin/env node
// Comprobaciones básicas de index.html (sin dependencias):
//  1. Estructura: doctype, etiquetas obligatorias y etiquetas principales bien anidadas.
//  2. Ids únicos.
//  3. Enlaces locales (href y src relativos) que apuntan a archivos existentes.
//
// Uso: node scripts/check-site.mjs [ruta/a/index.html]
// Códigos de salida: 0 = correcto, 1 = errores encontrados, 2 = uso incorrecto o archivo ilegible.

import { readFileSync, existsSync } from 'node:fs';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// Enlaces rotos que se conocen y se aceptan temporalmente. Solo se avisan; no hacen fallar la comprobación.
// Añadir aquí solo con motivo documentado y con un plan para resolverlos.
export const EXCEPCIONES_CONOCIDAS = [
  {
    ruta: 'assets/img/apple-touch-icon.png',
    motivo: 'Falta en el repositorio. Lo arregla T6.',
  },
];

// Etiquetas principales de la página que deben abrirse y cerrarse correctamente.
// A propósito no se comprueban todos los <div>: el alcance de esta comprobación es lo básico.
const ETIQUETAS_PRINCIPALES = new Set([
  'html', 'head', 'body', 'title', 'header', 'footer', 'main', 'section', 'nav',
]);

const ETIQUETAS_OBLIGATORIAS = ['html', 'head', 'title', 'body'];

// Sustituye comentarios y contenido de script/style por espacios, conservando saltos de línea.
// Así las posiciones y los números de línea no cambian.
function ocultarNoHtml(html) {
  const enBlanco = (texto) => texto.replace(/[^\n]/g, ' ');
  return html
    .replace(/<!--[\s\S]*?-->/g, enBlanco)
    .replace(/(<(script|style)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi,
      (_, abre, _tag, cuerpo, cierra) => abre + enBlanco(cuerpo) + cierra);
}

function numeroDeLinea(texto, indice) {
  let linea = 1;
  for (let i = 0; i < indice; i++) {
    if (texto.charCodeAt(i) === 10) linea++;
  }
  return linea;
}

function extraerAtributos(textoAtributos) {
  const atributos = {};
  const re = /([^\s=/"'<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(textoAtributos)) !== null) {
    atributos[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return atributos;
}

// Devuelve la lista de etiquetas (abre/cierra) con su posición, tras ocultar lo no HTML.
function extraerEtiquetas(htmlOculto) {
  const etiquetas = [];
  // Las comillas solo abren un valor justo después de "=", como en un navegador.
  // Una comilla suelta (p. ej. data-x="1"") no debe comerse el resto del documento.
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:=\s*"[^"]*"|=\s*'[^']*'|[^>])*?)>/g;
  let m;
  while ((m = re.exec(htmlOculto)) !== null) {
    etiquetas.push({
      cierra: m[1] === '/',
      nombre: m[2].toLowerCase(),
      atributos: m[1] === '/' ? {} : extraerAtributos(m[3]),
      indice: m.index,
    });
  }
  return etiquetas;
}

function esRutaLocal(valor) {
  if (valor === '') return false;
  if (valor.startsWith('#')) return false;
  if (valor.startsWith('//')) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(valor)) return false; // http:, https:, mailto:, tel:, data:, javascript:...
  return true;
}

function rutaSinQueryNiHash(valor) {
  const sinQuery = valor.split(/[?#]/)[0];
  try {
    return decodeURIComponent(sinQuery);
  } catch {
    return sinQuery;
  }
}

/**
 * Revisa el HTML indicado. Devuelve { errores, avisos } con mensajes en español.
 * @param {string} html contenido del documento
 * @param {string} carpetaBase carpeta desde la que se resuelven los enlaces locales
 */
export function revisarHtml(html, carpetaBase) {
  const errores = [];
  const avisos = [];
  const oculto = ocultarNoHtml(html);
  const etiquetas = extraerEtiquetas(oculto);

  if (!/^\s*<!doctype html>/i.test(html)) {
    errores.push('Falta la declaración <!DOCTYPE html> al inicio.');
  }

  // Etiquetas obligatorias presentes.
  const presentes = new Set(etiquetas.filter((e) => !e.cierra).map((e) => e.nombre));
  for (const obligatoria of ETIQUETAS_OBLIGATORIAS) {
    if (!presentes.has(obligatoria)) {
      errores.push(`Falta la etiqueta <${obligatoria}>.`);
    }
  }

  // Anidamiento de las etiquetas principales.
  const pila = [];
  for (const e of etiquetas) {
    if (!ETIQUETAS_PRINCIPALES.has(e.nombre)) continue;
    const linea = numeroDeLinea(oculto, e.indice);
    if (!e.cierra) {
      pila.push({ nombre: e.nombre, linea });
      continue;
    }
    const tope = pila[pila.length - 1];
    if (!tope) {
      errores.push(`Línea ${linea}: </${e.nombre}> sin apertura.`);
    } else if (tope.nombre !== e.nombre) {
      errores.push(`Línea ${linea}: se esperaba </${tope.nombre}> (abierta en la línea ${tope.linea}) y se encontró </${e.nombre}>.`);
      // Intenta recuperarse para no repetir el mismo error en cascada.
      const pos = pila.map((p) => p.nombre).lastIndexOf(e.nombre);
      if (pos !== -1) pila.length = pos;
    } else {
      pila.pop();
    }
  }
  for (const abierta of pila) {
    errores.push(`Línea ${abierta.linea}: <${abierta.nombre}> nunca se cierra.`);
  }

  // Ids únicos.
  const vistosId = new Map();
  for (const e of etiquetas) {
    if (e.cierra) continue;
    const id = e.atributos.id;
    if (id === undefined || id === '') continue;
    const linea = numeroDeLinea(oculto, e.indice);
    if (vistosId.has(id)) {
      errores.push(`Línea ${linea}: id duplicado "${id}" (ya usado en la línea ${vistosId.get(id)}).`);
    } else {
      vistosId.set(id, linea);
    }
  }

  // Enlaces locales (href y src).
  for (const e of etiquetas) {
    if (e.cierra) continue;
    for (const atributo of ['href', 'src']) {
      if (!(atributo in e.atributos)) continue;
      const valor = e.atributos[atributo].trim();
      if (!esRutaLocal(valor)) continue;
      const ruta = rutaSinQueryNiHash(valor);
      if (ruta === '') continue;
      const destino = join(carpetaBase, normalize(ruta.replace(/^\/+/, '')));
      if (existsSync(destino)) continue;

      const linea = numeroDeLinea(oculto, e.indice);
      const rutaNormal = normalize(ruta.replace(/^\/+/, '')).split('\\').join('/');
      const excepcion = EXCEPCIONES_CONOCIDAS.find((x) => x.ruta === rutaNormal);
      const mensaje = `Línea ${linea}: ${atributo}="${valor}" no existe.`;
      if (excepcion) {
        avisos.push(`${mensaje} Excepción conocida: ${excepcion.motivo}`);
      } else {
        errores.push(mensaje);
      }
    }
  }

  return { errores, avisos };
}

function main(argumentos) {
  const archivo = argumentos[0] ? resolve(argumentos[0]) : join(RAIZ, 'index.html');
  if (argumentos.length > 1) {
    console.error('Uso: node scripts/check-site.mjs [ruta/a/index.html]');
    return 2;
  }

  let html;
  try {
    html = readFileSync(archivo, 'utf8');
  } catch (error) {
    console.error(`No se pudo leer ${archivo}: ${error.message}`);
    return 2;
  }

  const { errores, avisos } = revisarHtml(html, dirname(archivo));

  for (const aviso of avisos) console.warn(`AVISO: ${aviso}`);
  for (const error of errores) console.error(`ERROR: ${error}`);

  if (errores.length > 0) {
    console.error(`check-site: ${errores.length} error(es) en ${archivo}.`);
    return 1;
  }
  console.log(`check-site: correcto (${archivo}).${avisos.length ? ` Avisos: ${avisos.length}.` : ''}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
