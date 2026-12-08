const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const RAIZ = path.join(__dirname, '..');
const SCRIPT = path.join(RAIZ, 'scripts', 'check-site.mjs');
const INDEX = path.join(RAIZ, 'index.html');

// Ejecuta el script de comprobación sobre un archivo y devuelve código y salida.
function comprobar(archivo) {
  const r = spawnSync(process.execPath, [SCRIPT, ...(archivo ? [archivo] : [])], { encoding: 'utf8' });
  return { codigo: r.status, salida: r.stdout + r.stderr };
}

// Crea una carpeta temporal con una copia de index.html modificada por `cambiar`.
// `assets` se enlaza al real para que los enlaces válidos sigan existiendo.
function copiaDeIndex(cambiar) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'koob-check-'));
  const html = cambiar(fs.readFileSync(INDEX, 'utf8'));
  fs.writeFileSync(path.join(dir, 'index.html'), html, 'utf8');
  fs.symlinkSync(path.join(RAIZ, 'assets'), path.join(dir, 'assets'), 'junction');
  return { dir, archivo: path.join(dir, 'index.html') };
}

// Sustituye la primera aparición de `buscar`; falla si no existe para que la prueba no sea falsa.
function reemplazarUna(buscar, por) {
  return (html) => {
    assert.ok(html.includes(buscar), `no se encontró en index.html: ${buscar}`);
    return html.replace(buscar, por);
  };
}

test('index.html real pasa la comprobación y avisa de la excepción conocida', () => {
  const { codigo, salida } = comprobar(INDEX);
  assert.strictEqual(codigo, 0, salida);
  assert.match(salida, /correcto/);
  assert.match(salida, /apple-touch-icon\.png/);
});

test('un href local roto hace fallar la comprobación', () => {
  const copia = copiaDeIndex(reemplazarUna('assets/css/style.css"', 'assets/css/no-existe.css"'));
  try {
    const { codigo, salida } = comprobar(copia.archivo);
    assert.notStrictEqual(codigo, 0);
    assert.match(salida, /no-existe\.css/);
  } finally {
    fs.rmSync(copia.dir, { recursive: true, force: true });
  }
});

test('un src local roto hace fallar la comprobación', () => {
  const copia = copiaDeIndex(reemplazarUna('assets/img/LOGO.png"', 'assets/img/NO-EXISTE.png"'));
  try {
    const { codigo, salida } = comprobar(copia.archivo);
    assert.notStrictEqual(codigo, 0);
    assert.match(salida, /NO-EXISTE\.png/);
  } finally {
    fs.rmSync(copia.dir, { recursive: true, force: true });
  }
});

test('un id duplicado hace fallar la comprobación', () => {
  const copia = copiaDeIndex(reemplazarUna('id="about"', 'id="services"'));
  try {
    const { codigo, salida } = comprobar(copia.archivo);
    assert.notStrictEqual(codigo, 0);
    assert.match(salida, /id duplicado "services"/);
  } finally {
    fs.rmSync(copia.dir, { recursive: true, force: true });
  }
});

test('una etiqueta principal sin cerrar hace fallar la comprobación', () => {
  const copia = copiaDeIndex(reemplazarUna('</section>', ''));
  try {
    const { codigo, salida } = comprobar(copia.archivo);
    assert.notStrictEqual(codigo, 0);
    assert.match(salida, /section/);
  } finally {
    fs.rmSync(copia.dir, { recursive: true, force: true });
  }
});

test('falta el doctype y el script lo detecta', () => {
  const copia = copiaDeIndex((html) => html.replace(/<!DOCTYPE[^>]*>/i, ''));
  try {
    const { codigo, salida } = comprobar(copia.archivo);
    assert.notStrictEqual(codigo, 0);
    assert.match(salida, /DOCTYPE/);
  } finally {
    fs.rmSync(copia.dir, { recursive: true, force: true });
  }
});

test('enlaces externos, anclas, mailto y protocolo relativo no se comprueban como archivos', async () => {
  const { revisarHtml } = await import('../scripts/check-site.mjs');
  const html = [
    '<!DOCTYPE html><html><head><title>t</title></head><body>',
    '<a href="#contacto">a</a>',
    '<a href="https://ejemplo.com/pagina">b</a>',
    '<a href="mailto:alguien@ejemplo.com">c</a>',
    '<img src="//cdn.ejemplo.com/x.png" alt="">',
    '<!-- <a href="falta-en-comentario.html">d</a> -->',
    '</body></html>',
  ].join('\n');
  const { errores, avisos } = revisarHtml(html, RAIZ);
  assert.deepStrictEqual(errores, []);
  assert.deepStrictEqual(avisos, []);
});

test('un archivo que no existe devuelve código 2', () => {
  const { codigo } = comprobar(path.join(RAIZ, 'no-existe.html'));
  assert.strictEqual(codigo, 2);
});

test('package.json no declara dependencias', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'package.json'), 'utf8'));
  assert.strictEqual(pkg.dependencies, undefined);
  assert.strictEqual(pkg.devDependencies, undefined);
});
