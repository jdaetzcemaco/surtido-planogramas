/**
 * auth.controller.js
 * Sesión del usuario autenticado vía CAO. El middleware de autenticación ya validó el token;
 * aquí se devuelve el usuario con una lista blanca de campos (nunca el objeto completo) más las
 * capacidades calculadas por el dominio, que el front usa para decidir modos y navegación.
 */

const { capacidades }         = require('../../domain/compartido/permisos');
const caoAuthClient           = require('../../infrastructure/cao/caoAuthClient');
const tokenManager            = require('../../infrastructure/cati/tokenManager');
const { obtenerContexto }     = require('../../infrastructure/http/contextoSolicitud');
const {
  leerCookieSesion,
  escribirCookieSesion,
  borrarCookieSesion,
} = require('../../infrastructure/http/cookieSesion');
const { obtenerServicioSesion } = require('../../infrastructure/http/sesionesNavegador');

function cuerpoSesion(u) {
  return {
    id:             u.id,
    numeroEmpleado: u.numeroEmpleado,
    usuario:        u.usuario,
    nombre:         u.nombre,
    correo:         u.correo,
    perfiles:       u.perfiles,
    permisos:       u.permisos,
    capacidades:    capacidades(u),
    tiendas:        u.tiendas,
  };
}

// GET /auth/sesion
function obtenerSesion(req, res) {
  res.json(cuerpoSesion(req.usuario));
}

// POST /auth/sesion — inicio de sesión (H3b). El middleware ya validó el Bearer con CAO; aquí se abre
// una sesión del navegador (id aleatorio en la cookie, JWT cifrado en SesionNavegador) y se devuelve el
// mismo cuerpo que GET /auth/sesion. Si el navegador traía la cookie de otra sesión, esa se cierra.
async function iniciarSesion(req, res, next) {
  try {
    const sesiones = obtenerServicioSesion();
    const token = obtenerContexto()?.tokenCAO;
    const anterior = leerCookieSesion(req);
    if (anterior) {
      const tokenAnterior = await sesiones.cerrar(anterior);
      if (tokenAnterior && tokenAnterior !== token) {
        caoAuthClient.revocarSesionLocal(tokenAnterior);
        tokenManager.olvidarSesion(tokenAnterior);
      }
    }
    const id = await sesiones.abrir(token, req.usuario.numeroEmpleado);
    escribirCookieSesion(res, id);
    res.set('Cache-Control', 'no-store');
    res.json(cuerpoSesion(req.usuario));
  } catch (err) {
    next(err);
  }
}

// POST /auth/keepalive — latido del front mientras la app está abierta. No hace nada por sí
// mismo: el middleware de autenticación ya validó el token y disparó la renovación de la sesión
// en CAO (caoAuthClient.mantenerSesionActiva). Si la sesión ya no es válida, responde 401 antes.
function mantenerSesion(req, res) {
  res.status(204).end();
}

// POST /auth/salir — logout del lado de SIP. CAO no tiene logout (P9 cerrada: el JWT se comparte entre
// las apps de Nova): el token deja de servir en este backend (lista de revocados hasta su vencimiento
// máximo en CAO), se olvida el accessToken de CATI asociado y, con la cookie (H3b), se borra la fila de
// SesionNavegador (vale en todas las instancias) y la cookie del navegador.
async function cerrarSesion(req, res, next) {
  try {
    const contexto = obtenerContexto();
    const token = contexto?.tokenCAO;
    caoAuthClient.revocarSesionLocal(token);
    tokenManager.olvidarSesion(token);
    if (contexto?.idSesionHash) await obtenerServicioSesion().cerrarPorHash(contexto.idSesionHash);
    borrarCookieSesion(res);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
}

module.exports = { obtenerSesion, iniciarSesion, mantenerSesion, cerrarSesion };
