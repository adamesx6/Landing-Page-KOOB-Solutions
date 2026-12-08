# Guía de estilo KOOB Solutions (T1)

Versión «clara y aireada» del logo: fondos claros, mucho espacio en blanco, bordes redondeados y sombras suaves. Solo español. Esta guía se aplica sin consultar a diseño: usa las variables CSS de la sección 9.

> **Para Pedro (muestra al usuario antes de que Robert aplique):** vista de la paleta en [`paleta.html`](paleta.html). Los wireframes están en [`wireframes/`](wireframes/index.html).

## 1. Colores del logo (extraídos de `assets/img/LOGO.png`)

Obtenidos con `node scripts/extraer-paleta.mjs` (los dos únicos colores del logo):

| Color del logo | Hex | Dónde aparece |
|---|---|---|
| Negro | `#000000` | «KOOB», ratón y círculo |
| Turquesa | `#02A59D` | «Solutions» y arcos |

**Aviso de accesibilidad:** el turquesa original sobre blanco da 3.06:1, no llega a 4.5:1. Por eso se usa solo en elementos decorativos, iconos grandes y fondos (con texto oscuro encima). Para texto y botones con texto blanco se usa su versión oscura `--koob-700`.

## 2. Paleta propuesta

| Token | Hex | Uso |
|---|---|---|
| `--koob-500` | `#02A59D` | Turquesa del logo: arcos, iconos, barra de progreso, fondo de botón primario con texto oscuro, bordes de énfasis |
| `--koob-700` | `#00746E` | Turquesa para texto, enlaces y botón con texto blanco |
| `--koob-900` | `#005A55` | Hover/pulsado del botón primario |
| `--koob-100` | `#E3F5F3` | Fondo de chips, pasos completados, tarjeta destacada |
| `--koob-50` | `#F4FBFA` | Fondo de secciones alternas |
| `--tinta` | `#0B1F1E` | Negro del logo suavizado: títulos y texto principal |
| `--tinta-suave` | `#4A5C5B` | Texto secundario, ayudas |
| `--blanco` | `#FFFFFF` | Fondo base, tarjetas |
| `--borde` | `#CFE3E1` | Bordes de tarjetas (decorativo, no es texto) |
| `--borde-campo` | `#5F7473` | Borde de campos de formulario (≥3:1 sobre blanco, WCAG 1.4.11) |
| `--error` | `#B3261E` | Texto e icono de error |
| `--error-fondo` | `#FDECEA` | Fondo de mensaje de error |
| `--exito` | `#0B6B45` | Texto e icono de éxito |
| `--exito-fondo` | `#E6F6EE` | Fondo de mensaje de éxito |
| `--whatsapp` | `#25D366` | Botón de WhatsApp (siempre con texto `--tinta`, nunca blanco) |

## 3. Contrastes AA verificados

Mínimo 4.5:1 para texto. Se comprueban con `node scripts/contraste.mjs` (lo ejecuta `npm run ci` mediante las pruebas). La tabla se lee tal cual: **no cambies hex ni ratio sin ejecutar el script**.

| Pareja | Texto | Fondo | Contraste | Uso |
|---|---|---|---|---|
| Texto principal | `#0B1F1E` | `#FFFFFF` | 17.09:1 | Cuerpo y títulos |
| Texto principal en sección alterna | `#0B1F1E` | `#F4FBFA` | 16.29:1 | Secciones alternas |
| Texto principal en tarjeta destacada | `#0B1F1E` | `#E3F5F3` | 15.15:1 | Chips, pasos |
| Texto secundario | `#4A5C5B` | `#FFFFFF` | 7.06:1 | Ayudas |
| Texto secundario en sección alterna | `#4A5C5B` | `#F4FBFA` | 6.74:1 | Ayudas |
| Texto secundario en tarjeta destacada | `#4A5C5B` | `#E3F5F3` | 6.26:1 | Ayudas |
| Enlace | `#00746E` | `#FFFFFF` | 5.64:1 | Enlaces |
| Enlace en sección alterna | `#00746E` | `#F4FBFA` | 5.38:1 | Enlaces |
| Enlace en tarjeta destacada | `#00746E` | `#E3F5F3` | 5.00:1 | Chips, enlaces |
| Botón primario | `#FFFFFF` | `#00746E` | 5.64:1 | Texto del botón |
| Botón primario hover | `#FFFFFF` | `#005A55` | 8.10:1 | Hover y pulsado |
| Botón con turquesa del logo | `#0B1F1E` | `#02A59D` | 5.59:1 | Alternativa de énfasis |
| Botón WhatsApp | `#0B1F1E` | `#25D366` | 8.62:1 | WhatsApp |
| Texto sobre pie oscuro | `#FFFFFF` | `#0B1F1E` | 17.09:1 | Pie de página |
| Turquesa sobre pie oscuro | `#02A59D` | `#0B1F1E` | 5.59:1 | Enlaces del pie |
| Error | `#B3261E` | `#FFFFFF` | 6.54:1 | Mensajes de error |
| Error en su fondo | `#B3261E` | `#FDECEA` | 5.72:1 | Alerta de error |
| Éxito | `#0B6B45` | `#FFFFFF` | 6.56:1 | Mensajes de éxito |
| Éxito en su fondo | `#0B6B45` | `#E6F6EE` | 5.86:1 | Pantalla de éxito |

**Prohibido:** `#02A59D` como color de texto sobre blanco o `--koob-50`; texto blanco sobre `#02A59D` o `#25D366`; el color como única señal (los errores llevan icono y texto).

## 4. Tipografías

Se mantienen las de la web actual (Google Fonts): **Montserrat** para títulos y botones, **Open Sans** para el cuerpo. Fallback: `system-ui, sans-serif`.

| Rol | Familia | Móvil (375 px) | Escritorio (≥992 px) | Peso | Interlínea |
|---|---|---|---|---|---|
| Hero (h1) | Montserrat | 36 px | 56 px | 700 | 1.15 |
| Título de sección (h2) | Montserrat | 28 px | 40 px | 700 | 1.2 |
| Subtítulo de tarjeta (h3) | Montserrat | 20 px | 22 px | 600 | 1.3 |
| Cuerpo | Open Sans | 16 px | 18 px | 400 | 1.6 |
| Texto pequeño / ayuda | Open Sans | 14 px | 14 px | 400 | 1.5 |
| Botón | Montserrat | 16 px | 16 px | 600 | 1 |

Nunca menos de 14 px. Líneas de texto de máx. 70 caracteres.

## 5. Espaciados

Escala de 4 px: `--sp-1: 4px`, `--sp-2: 8px`, `--sp-3: 12px`, `--sp-4: 16px`, `--sp-5: 24px`, `--sp-6: 32px`, `--sp-7: 48px`, `--sp-8: 72px`, `--sp-9: 112px`.

- Padding vertical de sección: 72 px en móvil (`--sp-8`), 112 px en escritorio (`--sp-9`).
- Margen lateral del contenedor: 20 px en móvil; ancho máximo 1120 px centrado en escritorio.
- Padding de tarjeta: 24 px móvil, 32 px escritorio. Separación entre tarjetas: 24 px.
- Separación entre campos de formulario: 20 px; etiqueta a campo: 8 px.
- Objetivo táctil mínimo: 48 × 48 px.

## 6. Radios y sombras

| Token | Valor | Uso |
|---|---|---|
| `--radio-sm` | 8 px | Chips, campos pequeños |
| `--radio-md` | 14 px | Campos, botones |
| `--radio-lg` | 24 px | Tarjetas, contenedores del cotizador |
| `--radio-pill` | 999px | Botones de píldora, barra de progreso, botón flotante |

| Token | Valor | Uso |
|---|---|---|
| `--sombra-sm` | `0 1px 2px rgba(11,31,30,.06), 0 2px 8px rgba(11,31,30,.05)` | Tarjetas en reposo |
| `--sombra-md` | `0 8px 24px rgba(11,31,30,.08)` | Tarjetas en hover, cotizador |
| `--sombra-lg` | `0 16px 48px rgba(11,31,30,.12)` | Menús, modales |
| `--sombra-boton` | `0 6px 16px rgba(0,116,110,.28)` | Botón primario |

## 7. Botones y estados

Altura 48 px (móvil y escritorio), padding horizontal 24 px, radio `--radio-pill`, texto Montserrat 600.

| Variante | Fondo | Texto | Borde |
|---|---|---|---|
| Primario | `#00746E` | `#FFFFFF` | ninguno |
| Secundario | `#FFFFFF` | `#00746E` | 2 px `#00746E` |
| WhatsApp | `#25D366` | `#0B1F1E` | ninguno |
| Texto (enlace) | transparente | `#00746E`, subrayado | ninguno |

| Estado | Comportamiento |
|---|---|
| Reposo | Colores de la tabla; `--sombra-boton` solo en primario |
| Hover | Primario `#005A55`; secundario fondo `#E3F5F3`; WhatsApp un 8 % más oscuro; elevación de 1 px |
| Foco (teclado) | Anillo visible de 3 px `#0B1F1E` con 2 px de separación blanca (`outline: 3px solid #0B1F1E; outline-offset: 2px`). Nunca `outline: none` |
| Pulsado | Primario `#005A55`, sin sombra, desplazamiento 1 px abajo |
| Desactivado | Fondo `#CFE3E1`, texto `#4A5C5B`, sin sombra, `aria-disabled="true"`, cursor `not-allowed`. Es el único caso exento de contraste (WCAG 1.4.3); explica el motivo con un texto de ayuda cerca |
| Cargando | Texto «Enviando…» con rueda giratoria, botón desactivado, `aria-busy="true"` |

### Campos de formulario

- Etiqueta visible encima del campo (no solo placeholder), 14–16 px, `--tinta`. Los obligatorios llevan «(obligatorio)» en texto.
- Campo: alto 52 px, borde 1.5 px `--borde-campo`, radio 14 px, fondo blanco.
- Foco: borde 2 px `--koob-700` más el mismo anillo del botón.
- Error: borde 2 px `--error`, icono ⚠ y texto de error debajo, enlazado con `aria-describedby`; el campo lleva `aria-invalid="true"`.
- Casilla de consentimiento: 24 × 24 px, la etiqueta completa es clicable.

### Mensajes de error (qué decir)

Siempre: qué pasó y qué hacer. Ejemplos:
- Teléfono: «Escribe tu teléfono con 10 dígitos, por ejemplo 829-781-7899.»
- Correo: «Revisa el correo: falta la @ o el dominio.»
- Consentimiento: «Marca la casilla para que podamos escribirte por WhatsApp.»
- Envío fallido: «No pudimos enviar tu solicitud. Tus datos siguen aquí. Inténtalo de nuevo o escríbenos por WhatsApp.»

## 8. Componentes

- **Tarjeta:** fondo blanco, radio 24 px, `--sombra-sm`, borde 1 px `--borde`. Hover: `--sombra-md`.
- **Chip/etiqueta:** fondo `--koob-100`, texto `--koob-700`, radio píldora, 14 px.
- **Opción seleccionable (cotizador):** tarjeta con borde 2 px `--borde-campo`; seleccionada: borde 2 px `--koob-700`, fondo `--koob-100` y marca ✓ (no solo color). Se opera con teclado como grupo `radio`.
- **Barra de progreso:** pista `--koob-100`, relleno `--koob-500`, alto 8 px, radio píldora; siempre acompañada de «Paso 2 de 5» en texto (`role="progressbar"` con `aria-valuenow`).
- **Alerta:** fondo del estado, icono + texto, `role="alert"` (error) o `role="status"` (éxito/información).
- **Botón flotante de WhatsApp:** círculo de 56 px, `#25D366`, icono `#0B1F1E`, `--sombra-md`, fijo a 16 px del borde derecho e inferior (24 px en escritorio), `aria-label="Escribir por WhatsApp"`, enlace a `https://wa.me/18297817899`, `target="_blank" rel="noopener"`. No debe tapar el botón «Siguiente» del cotizador: en móvil se oculta en la pantalla del cotizador activo o se sube 72 px.

## 9. Variables CSS

```css
:root {
  --koob-500: #02a59d; --koob-700: #00746e; --koob-900: #005a55;
  --koob-100: #e3f5f3; --koob-50: #f4fbfa;
  --tinta: #0b1f1e; --tinta-suave: #4a5c5b; --blanco: #ffffff;
  --borde: #cfe3e1; --borde-campo: #5f7473;
  --error: #b3261e; --error-fondo: #fdecea;
  --exito: #0b6b45; --exito-fondo: #e6f6ee;
  --whatsapp: #25d366;
  --radio-sm: 8px; --radio-md: 14px; --radio-lg: 24px; --radio-pill: 999px;
  --sombra-sm: 0 1px 2px rgba(11,31,30,.06), 0 2px 8px rgba(11,31,30,.05);
  --sombra-md: 0 8px 24px rgba(11,31,30,.08);
  --sombra-lg: 0 16px 48px rgba(11,31,30,.12);
  --sombra-boton: 0 6px 16px rgba(0,116,110,.28);
}
```

## 10. Accesibilidad y adaptación

- Sin desplazamiento horizontal a 375 px: columnas apiladas, imágenes `max-width: 100%`, textos con `overflow-wrap: anywhere`.
- Puntos de corte: móvil < 768 px, tableta 768–991 px, escritorio ≥ 992 px.
- Todo operable con teclado, orden lógico, enlace «Saltar al contenido» al inicio.
- Respetar `prefers-reduced-motion`: sin animaciones de desplazamiento ni AOS.
- Imágenes con `alt`; iconos decorativos con `aria-hidden="true"`.

## 11. Wireframes

Índice en [`wireframes/index.html`](wireframes/index.html). Cada archivo contiene la versión móvil (375 px) y la de escritorio (1280 px):

| Archivo | Contenido |
|---|---|
| `wireframes/hero.html` | Hero «Software Factory / software a la medida» |
| `wireframes/servicios.html` | Servicios |
| `wireframes/cotizador.html` | Pasos 1–5, progreso, consentimiento, enviando, éxito (con «Continuar por WhatsApp»), errores de validación y de envío |
| `wireframes/contacto.html` | Contacto con WhatsApp 829-781-7899 e Instagram @koobsol, y estado de error |
| `wireframes/boton-whatsapp.html` | Botón flotante en móvil y escritorio |

Estados vacío y de error cubiertos: cotizador sin selección (botón «Siguiente» desactivado con ayuda), campos inválidos, error de envío con reintento y WhatsApp, y contacto con error. Textos exactos en los wireframes.

## 12. Comprobación

```
node scripts/contraste.mjs     # contrastes de la sección 3
npm run ci                     # pruebas incluidas (tests/design.test.js)
```
