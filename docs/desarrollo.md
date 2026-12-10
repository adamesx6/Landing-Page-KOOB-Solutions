# Desarrollo: cómo ejecutar, probar y verificar

La landing es estática (HTML, CSS y JS). No tiene paso de compilación ni dependencias de npm: `package.json` no declara `dependencies` ni `devDependencies`, así que no hace falta instalar nada.

Requisitos:

- Node.js 20 o superior (para las pruebas y las comprobaciones).
- Python 3 (solo para servir la carpeta en local).

## Comandos

| Acción | Comando | Dónde |
|---|---|---|
| Servir en local | `python3 -m http.server 8000` | Raíz del repo |
| Abrir la web | `http://localhost:8000/index.html` | Navegador |
| Pruebas | `npm test` | Raíz del repo |
| Comprobación del sitio | `npm run check` | Raíz del repo |
| Verificación completa (pruebas + comprobación) | `npm run ci` | Raíz del repo |
| Compilar | No aplica: se publican los archivos estáticos tal cual | — |

`npm run ci` debe terminar con código 0 antes de integrar cambios. Es la única verificación automática del repo: no sustituye la revisión manual en navegador y en móvil.

Para comprobar otra copia del HTML sin tocar `index.html`:

```bash
node scripts/check-site.mjs ruta/a/otro/index.html
```

## Qué comprueba `scripts/check-site.mjs`

1. Declaración `<!DOCTYPE html>` al inicio.
2. Existen `html`, `head`, `title` y `body`.
3. Las etiquetas principales (`header`, `footer`, `main`, `section`, `nav`) se abren y se cierran en orden.
4. Los `id` son únicos.
5. Los `href` y `src` relativos apuntan a archivos que existen. Los enlaces externos (`http:`, `https:`, `mailto:`, `tel:`...), las anclas `#...` y los de protocolo relativo `//...` no se comprueban.

Los comentarios HTML y el contenido de `<script>` y `<style>` se ignoran.

**Excepciones conocidas.** Hay una lista en `EXCEPCIONES_CONOCIDAS` (`scripts/check-site.mjs`). Un enlace de esa lista que falte produce un aviso, no un error:

- `assets/img/apple-touch-icon.png`: no existe en el repo. Lo arregla T6. Quitar la entrada de la lista al resolverlo.

Cualquier otro enlace local roto hace fallar la comprobación.

**Códigos de salida:** `0` correcto, `1` errores en el HTML, `2` uso incorrecto o archivo ilegible.

## Pruebas

- Viven en `tests/` y el nombre debe acabar en `.test.js` (`npm test` ejecuta `tests/*.test.js` con `node --test`).
- Las del proxy viven en `worker/test/` y también corren en `npm test` y `npm run ci`. Solas: `node --test worker/`. Simulan Sidobe; nunca envían mensajes reales. Ver `worker/README.md`.
- Las pruebas de `check-site` crean copias temporales de `index.html` con un enlace roto, un id repetido o una etiqueta sin cerrar, y comprueban que el script falla. No modifican el `index.html` del repo.
- Las pruebas de navegador (Chromium con Playwright) no forman parte de `npm run ci` en esta fase.
- Pruebas de navegador de la landing (T3): `tests/e2e/*.spec.cjs`, con `playwright.config.cjs` (un único proyecto chromium; las vistas móviles cambian el viewport). Comprueban a 375, 768 y 1280 px que no hay scroll horizontal ni errores de consola, el contraste del hero y sus botones, el teclado en el menú móvil y los filtros del portafolio. Google Fonts y EmailJS se simulan, así que no usan la red ni envían nada. Para ejecutarlas, sin tocar `package.json` y sin instalar navegadores:

  ```bash
  npm install --no-save playwright@1.65.2 @playwright/test@1.65.2
  npx playwright test
  ```

## Servir en local

Desde la raíz del repo:

```bash
python3 -m http.server 8000
```

Después, abrir `http://localhost:8000/index.html`.
