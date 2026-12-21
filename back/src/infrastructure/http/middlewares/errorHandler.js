/**
 * errorHandler.js
 * Middleware de error global. Debe registrarse ÚLTIMO en app.js.
 * Convierte cualquier error a la forma estándar: { error: { code, message, details? } }.
 * Los 5xx NUNCA llevan `details` (ni en desarrollo): su causa va solo al log del servidor.
 * El handler nunca lanza: un status inválido se trata como 500 y `headersSent` se delega a Express.
 */

/**
 * Mapeo de nombres de error conocidos a códigos HTTP.
 * Los usecases lanzan errores con err.code y err.status para comunicar
 * situaciones de negocio sin acoplar el dominio a HTTP.
 */
const STATUS_MAP = {
  VALIDATION_ERROR:  400,
  UNAUTHORIZED:      401,
  FORBIDDEN:         403,
  NOT_FOUND:         404,
  CONFLICT:          409,
  UNPROCESSABLE:     422,
};

// Únicos códigos 5xx cuyo `message` es propio de la app y se puede mostrar al usuario.
// Un código 5xx nuevo con mensaje visible debe agregarse aquí.
const CODIGOS_5XX_PUBLICOS = new Set(['SERVICE_UNAVAILABLE', 'GATEWAY_TIMEOUT', 'EXPORTACION_EN_CURSO']);

function esJoi(err) {
  return Boolean(err.isJoi || err.name === 'ValidationError');
}

function resolverStatus(err) {
  if (Number.isInteger(err.status) && err.status >= 400 && err.status <= 599) return err.status;
  if (esJoi(err)) return 400;
  if (err.code && STATUS_MAP[err.code]) return STATUS_MAP[err.code];
  return 500;
}

/**
 * Forma pública de un error: { status, cuerpo }. Registra los 5xx (con su causa) en el log. La usan el
 * handler y los trabajos asíncronos (application/compartido/trabajosAsincronos.js), para que un error en
 * segundo plano se vea igual que uno síncrono.
 */
function respuestaDeError(err, req) {
  const e      = (err && typeof err === 'object') ? err : new Error(String(err));
  const status = resolverStatus(e);

  if (status >= 500) {
    // Solo status, code, método y ruta sin query; el error con su `cause` va por util.inspect.
    console.error('[errorHandler]', { status, code: e.code, metodo: req.method, ruta: `${req.baseUrl}${req.path}` }, e);
    const publico = CODIGOS_5XX_PUBLICOS.has(e.code);
    return {
      status: publico ? status : 500,
      cuerpo: {
        error: publico
          ? { code: e.code, message: e.message }
          : { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' },
      },
    };
  }

  // Errores de validación de Joi (sin status explícito)
  if (esJoi(e) && !Number.isInteger(e.status)) {
    return {
      status: 400,
      cuerpo: {
        error: {
          code:    'VALIDATION_ERROR',
          message: 'Datos de entrada inválidos',
          details: e.details?.map((d) => d.message) ?? [e.message],
        },
      },
    };
  }

  // 4xx: se arma campo por campo, nunca con spread del error.
  return {
    status,
    cuerpo: {
      error: {
        code:    e.code    || 'ERROR',
        message: e.message || 'Error inesperado',
        ...(e.details && { details: e.details }),
      },
    },
  };
}

module.exports = function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);
  const { status, cuerpo } = respuestaDeError(err, req);
  return res.status(status).json(cuerpo);
};
module.exports.respuestaDeError = respuestaDeError;
