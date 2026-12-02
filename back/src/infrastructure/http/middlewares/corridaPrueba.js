/**
 * corridaPrueba.js
 * Lee el encabezado X-Corrida-Prueba (UUID de la corrida de pruebas Postman) y lo deja en
 * `req.corridaPrueba` y en el contexto de la solicitud, para que los repositorios marquen en
 * DatoPrueba lo que la request cree (SIP-13). Solo se registra en routes/index.js, dentro de
 * `pruebasMontables(env)`: en cualquier otro caso el encabezado ni se lee.
 * Va después de `autenticacion` (necesita req.usuario).
 */

const { ejecutarConContexto, obtenerContexto } = require('../contextoSolicitud');
const { duenoCorrida, errorSinUsuario } = require('../../../domain/pruebas/datoPrueba.entity');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function errorCorridaInvalida() {
  const err = new Error('El encabezado X-Corrida-Prueba debe ser un UUID.');
  err.status = 400;
  err.code   = 'CORRIDA_PRUEBA_INVALIDA';
  return err; // sin eco del valor recibido
}

function corridaPrueba(req, res, next) {
  const valor = req.headers['x-corrida-prueba'];
  if (valor === undefined) return next();
  if (typeof valor !== 'string' || !UUID.test(valor)) return next(errorCorridaInvalida());

  const usuario = duenoCorrida(req.usuario);
  if (!usuario) return next(errorSinUsuario());

  const corrida = { id: valor.toLowerCase(), usuario };
  req.corridaPrueba = corrida;
  return ejecutarConContexto({ ...obtenerContexto(), corridaPrueba: corrida }, () => next());
}

module.exports = corridaPrueba;
module.exports.UUID = UUID;
