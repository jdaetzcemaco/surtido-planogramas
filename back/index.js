/**
 * index.js — entry point del backend.
 * Solo responsable de arrancar el servidor HTTP.
 * La configuración de Express vive en src/infrastructure/http/app.js.
 */

const env = require('./src/config/env');
const app = require('./src/infrastructure/http/app');
const { mensajeVariablesInvalidas } = require('./src/config/variablesObligatorias');

const PORT = env.PORT;

// Variable obligatoria ausente: la app levanta igual y responde 503 (solo se loguea el nombre).
if (env.variablesInvalidas.length) console.error(mensajeVariablesInvalidas(env.variablesInvalidas));

app.listen(PORT, () => {
  console.log(`[server] escuchando en http://localhost:${PORT}`);
  console.log(`[server] entorno: ${env.NODE_ENV}`);
});
