// Pruebas de navegador (Playwright 1.65.2, solo Chromium). No forman parte de `npm run ci`.
// Instalar sin guardar en package.json:
//   npm install --no-save playwright@1.65.2 @playwright/test@1.65.2 @emailjs/browser@3.12.1
//   (@emailjs/browser: tests/e2e/seguridad.spec.cjs sirve sus bytes reales para comprobar el SRI sin red)
// Ejecutar: npx playwright test
const { defineConfig } = require('@playwright/test');

const PUERTO = 4173;

module.exports = defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.cjs',
  reporter: 'list',
  use: {
    baseURL: `http://127.0.0.1:${PUERTO}`,
  },
  // Un único proyecto chromium; las vistas móviles se prueban cambiando el viewport.
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    command: `python3 -m http.server ${PUERTO} --bind 127.0.0.1`,
    url: `http://127.0.0.1:${PUERTO}/index.html`,
    reuseExistingServer: true,
    stdout: 'ignore',
    stderr: 'ignore',
  },
});
