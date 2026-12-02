/**
 * accesoTienda.js
 * Puerto del filtro por tienda del usuario (SIP-05/06/07). Dominio puro: el modo y el registro
 * llegan inyectados en `acceso` (lo arma application/compartido/accesoTienda.js); el dominio no lee
 * env ni Express.
 *
 * acceso = { usuario, filtro: { modo, registrar }, contexto: { metodo, ruta } }
 *
 * Falla cerrado: `acceso`, `filtro` o `usuario` ausentes, o un modo distinto de 'observar'
 * (igualdad estricta), se comportan como 'bloquear'.
 */

const { puedeOperarTienda, codigosTiendaDelUsuario, filtrarTiendasDelUsuario } = require('./permisos');
const { normalizarCodigoCentro } = require('./codigoTienda');

const MODOS_FILTRO_TIENDA = Object.freeze({ OBSERVAR: 'observar', BLOQUEAR: 'bloquear' });

/**
 * Evento de registro: solo número de empleado, códigos normalizados, método y ruta-plantilla.
 * Nunca nombre, correo ni el objeto usuario.
 */
function eventoFueraDeTienda(acceso, codigoTienda) {
  return {
    numeroEmpleado:  String(acceso.usuario.numeroEmpleado ?? ''),
    codTiendaPedida: normalizarCodigoCentro(codigoTienda),
    tiendasUsuario:  codigosTiendaDelUsuario(acceso.usuario),
    metodo:          acceso.contexto?.metodo,
    ruta:            acceso.contexto?.ruta,
    modo:            acceso.filtro?.modo ?? MODOS_FILTRO_TIENDA.BLOQUEAR,
  };
}

/**
 * Exige que el usuario pueda operar la tienda. Si no puede: registra el intento (nunca rompe la
 * petición) y, salvo en modo 'observar', lanza el error que construye `crearError` (el mismo del
 * recurso inexistente, para que el 404 sea indistinguible).
 * @param {object} acceso
 * @param {string} codigoTienda  código de la tienda tomado de la BD, nunca de la URL
 * @param {() => Error} crearError
 */
function exigirTiendaDelUsuario(acceso, codigoTienda, crearError) {
  if (!acceso?.usuario) throw crearError();
  if (puedeOperarTienda(acceso.usuario, codigoTienda)) return;

  try {
    acceso.filtro?.registrar?.(eventoFueraDeTienda(acceso, codigoTienda));
  } catch {
    // el registro nunca rompe la petición
  }

  if (acceso.filtro?.modo !== MODOS_FILTRO_TIENDA.OBSERVAR) throw crearError();
}

/** Tiendas que el usuario ve en un listado: todas en 'observar'; las suyas en cualquier otro caso. No registra. */
function tiendasVisibles(acceso, tiendas) {
  if (acceso?.filtro?.modo === MODOS_FILTRO_TIENDA.OBSERVAR) return tiendas;
  return filtrarTiendasDelUsuario(acceso?.usuario, tiendas);
}

module.exports = { MODOS_FILTRO_TIENDA, eventoFueraDeTienda, exigirTiendaDelUsuario, tiendasVisibles };
