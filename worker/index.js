// Punto de entrada de `node --test worker/`.
// En Node 22, pasar un directorio a `node --test` ejecuta su index.js en lugar de buscar pruebas,
// así que aquí se cargan todas. El código del Worker está en src/index.js (ver wrangler.toml).
import './test/worker.test.js';
import './test/rate-limit.test.js';
