/**
 * trabajos.js
 * Adaptador HTTP de los trabajos asíncronos (H3b): `comoTrabajo` convierte un caso de uso largo en
 * POST → 202 { trabajoId, estado } y `consultarTrabajo` atiende GET /trabajos/:id.
 *
 * `preparar(req)` valida la entrada de forma síncrona (un 400 sigue saliendo en la misma respuesta) y
 * devuelve la función que hace el trabajo. Esa función corre en segundo plano dentro del contexto de la
 * solicitud (AsyncLocalStorage), así que el exchange con CATI sigue usando el token del usuario.
 */

const { crearRegistroTrabajos } = require('../../application/compartido/trabajosAsincronos');
const { respuestaDeError } = require('./middlewares/errorHandler');

const registroPorDefecto = crearRegistroTrabajos();

function comoTrabajo(preparar, registro = registroPorDefecto) {
  return async function trabajoAsincrono(req, res, next) {
    let ejecutar;
    let id;
    try {
      ejecutar = await preparar(req);
      id = registro.crear(String(req.usuario.numeroEmpleado));
    } catch (err) {
      return next(err);
    }

    // Copia mínima de la solicitud para el log de un 5xx (el objeto req ya no se usa después).
    const reqLog = { method: req.method, baseUrl: req.baseUrl, path: req.path };
    Promise.resolve()
      .then(ejecutar)
      .then(
        (resultado) => registro.completar(id, resultado),
        (err) => registro.fallar(id, respuestaDeError(err, reqLog)),
      );

    res.status(202).set('Cache-Control', 'no-store').json({ trabajoId: id, estado: 'en_curso' });
  };
}

function consultarTrabajo(registro = registroPorDefecto) {
  return function consultar(req, res, next) {
    const trabajo = registro.obtener(req.params.id, String(req.usuario.numeroEmpleado));
    if (!trabajo) {
      const err = new Error('El trabajo no existe o ya venció');
      err.status = 404;
      err.code = 'NOT_FOUND';
      return next(err);
    }
    res.set('Cache-Control', 'no-store');
    if (trabajo.estado === 'en_curso') return res.json({ estado: 'en_curso' });
    if (trabajo.estado === 'listo') return res.json({ estado: 'listo', resultado: trabajo.resultado });
    return res.json({ estado: 'error', status: trabajo.error.status, ...trabajo.error.cuerpo });
  };
}

module.exports = { comoTrabajo, consultarTrabajo, registroPorDefecto };
