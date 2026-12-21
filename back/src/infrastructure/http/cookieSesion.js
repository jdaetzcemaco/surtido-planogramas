/**
 * cookieSesion.js
 * Cookie de sesión del navegador (H3b, DT-115). Lleva solo un id aleatorio de 32 bytes; el JWT de CAO
 * queda cifrado en el back (SesionNavegador, ver application/auth/sesionNavegador.service.js). El front
 * ya no tiene el token en localStorage y un XSS no puede leer la cookie (HttpOnly).
 *
 * Requiere que front y API compartan origen: backend enlazado de la Static Web App (plan Standard),
 * que sirve la API en `https://<swa>/api/*`, o el proxy de Vite en local. Con front y API en sitios
 * distintos la cookie sería de terceros y Safari/Chrome no la enviarían.
 *
 * - `__Host-`: el navegador la rechaza si no es Secure, si trae Domain o si Path no es `/`.
 *   Chrome y Firefox aceptan cookies Secure en http://localhost (desarrollo con el proxy de Vite).
 * - SameSite=Strict: no viaja en peticiones iniciadas por otro sitio (CSRF). Además, el middleware
 *   de autenticación exige el header HEADER_SOLICITUD (y, si se configuró, un Origin permitido) en
 *   toda petición autenticada con la cookie.
 * - Cookie de sesión del navegador (sin Max-Age): se borra al cerrar el navegador. El vencimiento real
 *   lo deciden la fila de SesionNavegador (inactividad y tope) y CAO en cada request.
 */

const NOMBRE_COOKIE = '__Host-sip_sesion';
const HEADER_SOLICITUD = 'x-sip-solicitud';

const OPCIONES_BASE = Object.freeze({ httpOnly: true, secure: true, sameSite: 'strict', path: '/' });

/** Valor de la cookie de sesión, o null. Parser mínimo: solo busca NOMBRE_COOKIE. */
function leerCookieSesion(req) {
  const encabezado = req.headers?.cookie;
  if (typeof encabezado !== 'string' || encabezado === '') return null;
  for (const parte of encabezado.split(';')) {
    const igual = parte.indexOf('=');
    if (igual === -1) continue;
    if (parte.slice(0, igual).trim() !== NOMBRE_COOKIE) continue;
    const valor = parte.slice(igual + 1).trim();
    return valor !== '' ? valor : null;
  }
  return null;
}

function escribirCookieSesion(res, idSesion) {
  res.cookie(NOMBRE_COOKIE, idSesion, OPCIONES_BASE);
}

function borrarCookieSesion(res) {
  res.clearCookie(NOMBRE_COOKIE, OPCIONES_BASE);
}

module.exports = {
  NOMBRE_COOKIE,
  HEADER_SOLICITUD,
  leerCookieSesion,
  escribirCookieSesion,
  borrarCookieSesion,
};
