/**
 * pruebasHabilitadas.js
 * Decide si se montan las rutas de soporte de pruebas y el encabezado X-Corrida-Prueba (SIP-13).
 * Función pura (recibe `env`; no importa env.js) y con lista permitida: nunca `!== 'production'`.
 */

const ENTORNOS_PRUEBAS = ['development', 'test'];

/**
 * @param {object} env configuración ya cargada (config/env.js)
 * @returns {boolean}
 */
function pruebasMontables(env) {
  return env?.pruebas?.habilitadas === true
    && ENTORNOS_PRUEBAS.includes(env.NODE_ENV)
    && Array.isArray(env.variablesInvalidas)
    && env.variablesInvalidas.length === 0;
}

module.exports = { pruebasMontables };
