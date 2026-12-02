/**
 * servicioNoDisponible.js
 * Modo degradado: si falta una variable obligatoria (ver config/env.js → variablesInvalidas) toda
 * /api/v1 responde 503 con un cuerpo genérico, antes de parsear el body y de validar el token.
 * La decisión se toma una sola vez al crear el middleware. No expone nombres de variables.
 */

function crearServicioNoDisponible(variablesInvalidas) {
  if (!variablesInvalidas || variablesInvalidas.length === 0) return (req, res, next) => next();

  return (req, res) => {
    res.status(503).json({
      error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible. Intenta más tarde.' },
    });
  };
}

module.exports = { crearServicioNoDisponible };
