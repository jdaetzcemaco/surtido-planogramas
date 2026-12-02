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

const { puedeOperarAlgunaTienda, codigosTiendaDelUsuario, filtrarTiendasDelUsuario } = require('./permisos');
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

/** Código para el evento: el primer código normalizado no vacío en orden ascendente, o ''. */
function codigoParaEvento(codigos) {
  if (!Array.isArray(codigos)) return '';
  return codigos.map(normalizarCodigoCentro).filter((c) => c !== '').sort()[0] ?? '';
}

/**
 * Exige que el usuario pueda operar al menos una de las tiendas. Si no puede: registra el intento
 * (nunca rompe la petición) y, salvo en modo 'observar', lanza el error que construye `crearError`
 * (el mismo del recurso inexistente, para que el 404 sea indistinguible). Lista vacía no concede.
 * @param {object} acceso
 * @param {string[]} codigosTienda  códigos tomados de la BD, nunca de la URL
 * @param {() => Error} crearError
 */
function exigirAlgunaTiendaDelUsuario(acceso, codigosTienda, crearError) {
  if (!acceso?.usuario) throw crearError();
  if (puedeOperarAlgunaTienda(acceso.usuario, codigosTienda)) return;

  try {
    acceso.filtro?.registrar?.(eventoFueraDeTienda(acceso, codigoParaEvento(codigosTienda)));
  } catch {
    // el registro nunca rompe la petición
  }

  if (acceso.filtro?.modo !== MODOS_FILTRO_TIENDA.OBSERVAR) throw crearError();
}

/**
 * Exige que el usuario pueda operar la tienda (caso de una sola tienda).
 * @param {object} acceso
 * @param {string} codigoTienda  código de la tienda tomado de la BD, nunca de la URL
 * @param {() => Error} crearError
 */
function exigirTiendaDelUsuario(acceso, codigoTienda, crearError) {
  return exigirAlgunaTiendaDelUsuario(acceso, [codigoTienda], crearError);
}

/** Tiendas que el usuario ve en un listado: todas en 'observar'; las suyas en cualquier otro caso. No registra. */
function tiendasVisibles(acceso, tiendas) {
  if (acceso?.filtro?.modo === MODOS_FILTRO_TIENDA.OBSERVAR) return tiendas;
  return filtrarTiendasDelUsuario(acceso?.usuario, tiendas);
}

module.exports = { MODOS_FILTRO_TIENDA, eventoFueraDeTienda, exigirTiendaDelUsuario, exigirAlgunaTiendaDelUsuario, tiendasVisibles };
