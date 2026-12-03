/**
 * caoAuthClient.js
 * Valida el JWT de un usuario contra CAO (CemacoAllInOne) por introspección activa:
 *   GET {CAO_BASE_URL}/auth/validar_token?cod_modulo={CAO_COD_MODULO}
 *   Header Authorization: Bearer {jwt}
 * El login ocurre en otra aplicación; este backend nunca ve credenciales de usuario.
 *
 * Los tokens válidos se cachean en memoria un tiempo corto (TTL_VALIDACION_MS, acotado por el
 * `exp` del JWT) para no llamar a CAO en cada request de la misma pantalla.
 *
 * Además, cada request autenticado renueva la sesión en CAO (ventana deslizante) con:
 *   POST {CAO_BASE_URL}/auth/keepalive   → { nuevaExpiracion }
 * El keepalive no bloquea el request y se limita a uno por token cada INTERVALO_KEEPALIVE_MS.
 */

const env = require('../../config/env');

const TTL_VALIDACION_MS = 2 * 60 * 1000;
const cache = new Map(); // jwt → { usuario, expiraEn }

const INTERVALO_KEEPALIVE_MS = 60 * 1000;
const TIMEOUT_CAO_MS = 5000; // validar_token y keepalive; la misma señal cubre la lectura del cuerpo
const MENSAJE_CAO_NO_DISPONIBLE = 'No se pudo validar la sesión: CAO no está disponible';
const ultimoKeepAlive = new Map(); // jwt → timestamp del último keepalive enviado

function errorNoAutenticado(mensaje) {
  const err = new Error(mensaje);
  err.status = 401;
  err.code   = 'UNAUTHORIZED';
  return err;
}

// La causa va en `cause` (solo al log); nunca en `details` ni en el mensaje público.
function errorServicioNoDisponible(causa) {
  const err = new Error(MENSAJE_CAO_NO_DISPONIBLE, { cause: causa });
  err.status = 503;
  err.code   = 'SERVICE_UNAVAILABLE';
  return err;
}

function decodificarPayloadJwt(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

function primerValor(...valores) {
  return valores.find((v) => v !== undefined && v !== null && v !== '');
}

/**
 * Normaliza la respuesta de CAO a un usuario de la app. Forma confirmada de validar_token:
 *   { token, user: "100702", username: "NOMBRE COMPLETO",
 *     perfiles: [{ cod_perfil, perfil, permisos: ["PLA001", ...] }, ...],
 *     tiendas: [{ cod_tienda, nombre, cod_tipo }] }
 * Un usuario puede tener varios perfiles; sus permisos efectivos son la unión de todos.
 * `user` es el número de empleado y `username` el nombre completo (no un login). Los claims del
 * JWT solo completan lo que falte. No se conserva la respuesta cruda ni el token. El resultado se
 * congela porque es la misma referencia que vive en el caché.
 */
function mapearUsuario(cuerpo, claims) {
  const { token: _token, ...datos } = cuerpo ?? {};
  const c = claims ?? {};

  const numeroEmpleado = primerValor(datos.user, c.user, c.sub);
  const perfiles = Object.freeze((Array.isArray(datos.perfiles) ? datos.perfiles : []).map((p) =>
    Object.freeze({
      codigo:   p.cod_perfil,
      nombre:   p.perfil,
      permisos: Object.freeze(Array.isArray(p.permisos) ? [...p.permisos] : []),
    })));

  return Object.freeze({
    id:             numeroEmpleado,
    numeroEmpleado: numeroEmpleado != null ? String(numeroEmpleado) : undefined,
    usuario:        numeroEmpleado != null ? String(numeroEmpleado) : undefined,
    nombre:         primerValor(datos.username, c.username, c.name),
    correo:         primerValor(datos.correo, datos.email, c.correo, c.email),
    perfiles,
    // Permisos efectivos = unión de los permisos de todos los perfiles del usuario en el módulo.
    permisos:       Object.freeze([...new Set(perfiles.flatMap((p) => p.permisos))]),
    // Tiendas del usuario en CAO: se usan para filtrar por tienda (domain/compartido/permisos.js → puedeOperarTienda).
    tiendas:        Object.freeze((Array.isArray(datos.tiendas) ? datos.tiendas : []).map((t) =>
      Object.freeze({ cod_tienda: t?.cod_tienda, nombre: t?.nombre, cod_tipo: t?.cod_tipo }))),
  });
}

function respuestaIndicaInvalido(cuerpo) {
  const datos = cuerpo?.data ?? cuerpo;
  if (!datos || typeof datos !== 'object') return false;
  return [cuerpo?.success, cuerpo?.valido, cuerpo?.valid, datos.valido, datos.valid].includes(false);
}

async function consultarCao(token) {
  const url    = `${env.cao.baseUrl}/auth/validar_token?cod_modulo=${encodeURIComponent(env.cao.codModulo)}`;
  const signal = AbortSignal.timeout(TIMEOUT_CAO_MS);

  // Falla cerrada: timeout, corte o cuerpo ilegible es 503, nunca 401 (el front cerraría la sesión)
  // ni una autenticación con los claims sin verificar del JWT.
  let response;
  try {
    response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  } catch (err) {
    throw errorServicioNoDisponible(err);
  }

  // CAO responde 401 si el token falta/no es válido y 500 si viene malformado (observado);
  // ambos se tratan como sesión inválida. 502/503/504 sí son caída del servicio.
  if ([502, 503, 504].includes(response.status)) {
    throw errorServicioNoDisponible(new Error(`CAO status ${response.status}`));
  }
  if (!response.ok) {
    throw errorNoAutenticado('Sesión inválida o sin acceso al módulo');
  }

  let texto;
  try {
    texto = await response.text();
  } catch (err) {
    throw errorServicioNoDisponible(new Error(`cuerpo ilegible (${err.name})`));
  }
  let cuerpo;
  try {
    cuerpo = JSON.parse(texto);
  } catch (err) {
    throw errorServicioNoDisponible(new Error(`cuerpo ilegible (${err.name})`));
  }
  if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) {
    throw errorServicioNoDisponible(new Error('cuerpo de CAO no es un objeto'));
  }

  if (respuestaIndicaInvalido(cuerpo)) {
    throw errorNoAutenticado('Sesión inválida o sin acceso al módulo');
  }

  return cuerpo;
}

/**
 * Valida el JWT del usuario contra CAO y retorna el usuario normalizado.
 * Lanza 401 si el token no es válido y 503 si CAO no está disponible.
 * @param {string} token
 * @returns {Promise<object>}
 */
async function validarToken(token) {
  const ahora = Date.now();
  const enCache = cache.get(token);
  if (enCache && ahora < enCache.expiraEn) return enCache.usuario;
  cache.delete(token);

  // El `exp` del JWT no se revisa localmente: el keepalive renueva la sesión en CAO sin emitir un
  // token nuevo, así que el `exp` original no indica que la sesión venció. CAO decide.
  const claims  = decodificarPayloadJwt(token);
  const cuerpo  = await consultarCao(token);
  const usuario = mapearUsuario(cuerpo, claims);

  cache.set(token, { usuario, expiraEn: ahora + TTL_VALIDACION_MS });
  limpiarExpirados(ahora);

  return usuario;
}

function limpiarExpirados(ahora) {
  for (const [clave, entrada] of cache) {
    if (ahora >= entrada.expiraEn) cache.delete(clave);
  }
  for (const [clave, enviadoEn] of ultimoKeepAlive) {
    if (ahora - enviadoEn >= INTERVALO_KEEPALIVE_MS) ultimoKeepAlive.delete(clave);
  }
}

/**
 * Renueva la sesión del usuario en CAO. Nunca lanza: está pensado para dispararse sin `await`
 * desde el middleware. Si CAO responde 401 la sesión ya no es válida y se saca el token del
 * cache, para que el siguiente request lo revalide (y responda 401) en vez de esperar el TTL.
 * @param {string} token
 * @returns {Promise<void>}
 */
async function mantenerSesionActiva(token) {
  const ahora = Date.now();
  const enviadoEn = ultimoKeepAlive.get(token);
  if (enviadoEn && ahora - enviadoEn < INTERVALO_KEEPALIVE_MS) return;
  ultimoKeepAlive.set(token, ahora);

  try {
    const response = await fetch(`${env.cao.baseUrl}/auth/keepalive`, {
      method:  'POST',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal:  AbortSignal.timeout(TIMEOUT_CAO_MS),
    });

    if (response.status === 401) {
      cache.delete(token);
      ultimoKeepAlive.delete(token);
      return;
    }
    if (!response.ok) {
      ultimoKeepAlive.delete(token); // reintenta en el siguiente request
      console.warn(`[caoAuthClient] Keepalive de CAO respondió con status ${response.status}`);
    }
  } catch (err) {
    ultimoKeepAlive.delete(token);
    // Un timeout no es un 401: no se toca `cache`. Solo name/message, nunca el token.
    console.warn('[caoAuthClient] No se pudo enviar el keepalive a CAO:', err?.name, err?.message, err?.cause?.code);
  }
}

// mapearUsuario y TIMEOUT_CAO_MS se exportan solo para pruebas.
module.exports = { validarToken, mantenerSesionActiva, mapearUsuario, TIMEOUT_CAO_MS };
