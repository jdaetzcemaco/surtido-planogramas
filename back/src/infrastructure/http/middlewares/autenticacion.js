/**
 * autenticacion.js
 * Obtiene el JWT de CAO de la sesión del navegador (cookie con id + fila cifrada en SesionNavegador)
 * o del header `Authorization: Bearer` (según SESION_TRANSPORTE, ver config/env.js) y lo valida contra
 * CAO (infrastructure/cao/caoAuthClient.js). Si es válido deja el usuario en `req.usuario` y abre el
 * contexto de la solicitud con el token, que luego usa el exchange con CATI. Con el token ya validado
 * dispara el keepalive de CAO (sin esperar la respuesta): la sesión de CAO se extiende desde el back
 * mientras el usuario use la app.
 *
 * Reglas (H3b, DT-115; patrón de la opción B de Scraping):
 * - POST /auth/sesion (inicio de sesión) se autentica SIEMPRE con Bearer: el front entrega una vez el
 *   JWT recibido en /auth?token= y el back abre la sesión y responde con la cookie.
 * - Con la cookie se exige `X-SIP-Solicitud: 1` y, si SESION_ORIGENES está configurada y llega Origin,
 *   que sea uno de esos orígenes (CSRF). Sin eso: 403 sin consultar a CAO ni a la BD.
 * - SESION_TRANSPORTE=mixto acepta Bearer en el resto de rutas y, si viene, manda sobre la cookie
 *   (transición y Postman); `cookie` ignora el Bearer fuera del inicio de sesión.
 * - Cookie sin sesión válida (no existe, venció, CAO la rechaza): 401, se borra la fila y la cookie.
 * - Los headers que agrega la Static Web App (`X-MS-CLIENT-PRINCIPAL*`, `X-MS-AUTH-TOKEN`) nunca se usan
 *   para identidad.
 */

const env                      = require('../../../config/env');
const caoAuthClient            = require('../../cao/caoAuthClient');
const { ejecutarConContexto }  = require('../contextoSolicitud');
const { obtenerServicioSesion } = require('../sesionesNavegador');
const {
  HEADER_SOLICITUD,
  leerCookieSesion,
  borrarCookieSesion,
} = require('../cookieSesion');

function extraerBearer(req) {
  const [esquema, token] = (req.headers.authorization ?? '').split(' ');
  return esquema?.toLowerCase() === 'bearer' && token ? token : null;
}

function esInicioDeSesion(req) {
  return req.method === 'POST' && req.path === '/auth/sesion';
}

function error(status, code, mensaje) {
  const err = new Error(mensaje);
  err.status = status;
  err.code   = code;
  return err;
}

const noAutenticado = () => error(401, 'UNAUTHORIZED', 'Falta el token de sesión');

/** CSRF para peticiones con cookie: header propio obligatorio y Origin permitido si se configuró. */
function solicitudPermitida(req, origenes) {
  if (req.headers[HEADER_SOLICITUD] !== '1') return false;
  const origen = req.headers.origin;
  if (origenes.length && origen !== undefined && !origenes.includes(origen)) return false;
  return true;
}

/**
 * Decide de dónde sale la credencial, sin tocar CAO ni la BD.
 * Devuelve { bearer } | { idSesion } | { error }.
 */
function obtenerCredencial(req, { transporte, origenes = [] }) {
  const bearer = extraerBearer(req);

  if (esInicioDeSesion(req)) return bearer ? { bearer } : { error: noAutenticado() };

  // En modo mixto el Bearer manda si viene: el front nunca lo envía fuera del inicio de sesión, y así
  // Postman sigue funcionando aunque su jar haya guardado la cookie de un POST /auth/sesion.
  if (bearer && transporte === 'mixto') return { bearer };

  const idSesion = leerCookieSesion(req);
  if (idSesion) {
    if (!solicitudPermitida(req, origenes)) return { error: error(403, 'FORBIDDEN', 'Solicitud no permitida') };
    return { idSesion };
  }

  return { error: noAutenticado() };
}

function crearAutenticacion({
  transporte = () => env.sesion.transporte,
  origenes = () => env.sesion.origenes,
  sesiones = obtenerServicioSesion,
} = {}) {
  return async function autenticacion(req, res, next) {
    const credencial = obtenerCredencial(req, { transporte: transporte(), origenes: origenes() });
    if (credencial.error) return next(credencial.error);

    let token = credencial.bearer;
    let idSesionHash = null;
    if (credencial.idSesion) {
      let sesion;
      try {
        sesion = await sesiones().resolver(credencial.idSesion);
      } catch (err) {
        return next(Object.assign(error(503, 'SERVICE_UNAVAILABLE', 'No se pudo validar la sesión'), { cause: err }));
      }
      if (!sesion) {
        borrarCookieSesion(res);
        return next(noAutenticado());
      }
      ({ token, idHash: idSesionHash } = sesion);
    }

    try {
      req.usuario = await caoAuthClient.validarToken(token);
    } catch (err) {
      if (idSesionHash && err.status === 401) {
        borrarCookieSesion(res);
        sesiones().cerrarPorHash(idSesionHash).catch(() => undefined);
      }
      return next(err);
    }

    // Sin número de empleado no hay identidad para auditoría/evidencias: no hay sesión (S-07).
    if (!req.usuario?.numeroEmpleado) {
      if (idSesionHash) {
        borrarCookieSesion(res);
        sesiones().cerrarPorHash(idSesionHash).catch(() => undefined);
      }
      return next(error(401, 'UNAUTHORIZED', 'Sesión sin número de empleado'));
    }

    caoAuthClient.mantenerSesionActiva(token);

    ejecutarConContexto({ tokenCAO: token, usuario: req.usuario, idSesionHash }, () => next());
  };
}

module.exports = crearAutenticacion();
module.exports.crearAutenticacion = crearAutenticacion;
module.exports.obtenerCredencial  = obtenerCredencial;
