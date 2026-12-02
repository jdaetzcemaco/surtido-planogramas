/**
 * variablesObligatorias.js
 * Lectura de variables de entorno obligatorias SIN valor por defecto. Funciones puras: reciben la
 * fuente (env.js pasa process.env) y no leen process.env ni dotenv, para poder probarlas aisladas.
 */

/**
 * Lee una variable obligatoria con un conjunto cerrado de valores. Se normaliza (trim + minúsculas)
 * antes de comparar. Nunca devuelve un valor por defecto.
 * @param {string} nombre
 * @param {string[]} validos
 * @param {object} fuente
 * @returns {string|null} el valor válido normalizado, o null si falta o es inválido
 */
function leerObligatoriaEnumerada(nombre, validos, fuente) {
  const valor = String(fuente?.[nombre] ?? '').trim().toLowerCase();
  return validos.includes(valor) ? valor : null;
}

/**
 * Igual que leerObligatoriaEnumerada pero EXACTA: sin trim ni minúsculas. Para NODE_ENV, que Express
 * y otras librerías leen crudo de process.env: `Production` o ` production ` deben ser inválidas.
 * @param {string} nombre
 * @param {string[]} validos
 * @param {object} fuente
 * @returns {string|null}
 */
function leerObligatoriaExacta(nombre, validos, fuente) {
  const valor = fuente?.[nombre];
  return typeof valor === 'string' && validos.includes(valor) ? valor : null;
}

/** Texto del log de arranque. Solo nombres de variables: nunca sus valores. */
function mensajeVariablesInvalidas(nombres) {
  return `[config] Variables obligatorias ausentes o inválidas: ${nombres.join(', ')}. La API responde 503.`;
}

module.exports = { leerObligatoriaEnumerada, leerObligatoriaExacta, mensajeVariablesInvalidas };
