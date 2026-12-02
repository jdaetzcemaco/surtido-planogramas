/**
 * datoPrueba.js  (infraestructura)
 * Marca en la tabla DatoPrueba lo que crea una request con el encabezado X-Corrida-Prueba (SIP-13).
 * La corrida llega por contextoSolicitud (la fija el middleware corridaPrueba). Solo usa el `trx`
 * recibido: la marca y la entidad se confirman o se revierten juntas.
 */

const { obtenerContexto } = require('../http/contextoSolicitud');

const TABLA_DATO_PRUEBA = 'DatoPrueba';
const VIOLACION_UNICIDAD = [2627, 2601];

function esViolacionUnicidad(err) {
  const numero = err?.number ?? err?.originalError?.info?.number;
  return VIOLACION_UNICIDAD.includes(numero);
}

function errorConflicto() {
  const err = new Error('El registro ya pertenece a otra corrida de prueba.');
  err.status = 409;
  err.code = 'CORRIDA_PRUEBA_CONFLICTO';
  return err;
}

/**
 * Registra (tabla, clave) en la corrida del contexto. Sin corrida en el contexto no hace nada.
 * @param {Function} trx transacción de Knex
 * @param {string} tabla uno de TABLAS (datoPrueba.entity)
 * @param {string|number} clave id como texto o SKU
 * @param {{ corridaPrueba?: { id: string, usuario: string } }} [contexto]
 * @returns {Promise<boolean>} true si registró
 */
async function registrarSiHayCorrida(trx, tabla, clave, contexto = obtenerContexto()) {
  const corrida = contexto?.corridaPrueba;
  if (!corrida) return false;
  try {
    await trx(TABLA_DATO_PRUEBA).insert({
      corrida: corrida.id, tabla, clave: String(clave), creado_por: corrida.usuario,
    });
  } catch (err) {
    if (esViolacionUnicidad(err)) throw errorConflicto();
    throw err;
  }
  return true;
}

/** Borra cualquier marca previa de la clave: tras un INSERT exitoso de la entidad es huérfana (C10). */
async function borrarMarcaHuerfana(trx, tabla, clave) {
  return trx(TABLA_DATO_PRUEBA).where({ tabla, clave: String(clave) }).del();
}

module.exports = { registrarSiHayCorrida, borrarMarcaHuerfana };
