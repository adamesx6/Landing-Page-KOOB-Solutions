#!/usr/bin/env node
// Calcula el hash SRI (sha384) del script de EmailJS que usa index.html.
// Descarga el archivo del CDN (necesita red). Con --write inserta integrity="..." en index.html.
// Uso: node scripts/sri-emailjs.mjs [--write]
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const index = join(resolve(dirname(fileURLToPath(import.meta.url)), '..'), 'index.html');
const html = readFileSync(index, 'utf8');
const tag = html.match(/<script[^>]*emailjs[^>]*>/i)?.[0];
const url = tag?.match(/src="([^"]+)"/)?.[1];
if (!url || !/@\d+\.\d+\.\d+\//.test(url)) {
  console.error('No hay script de EmailJS con versión exacta en index.html');
  process.exit(2);
}
const res = await fetch(url);
if (!res.ok) {
  console.error(`Descarga fallida: HTTP ${res.status}`);
  process.exit(1);
}
const hash = 'sha384-' + createHash('sha384').update(Buffer.from(await res.arrayBuffer())).digest('base64');
console.log(`${url}\n${hash}`);
if (process.argv.includes('--write')) {
  const nuevo = tag.replace(/\sintegrity="[^"]*"/, '').replace(/\scrossorigin=/, ` integrity="${hash}" crossorigin=`);
  writeFileSync(index, html.replace(tag, nuevo));
  console.log('index.html actualizado');
}
