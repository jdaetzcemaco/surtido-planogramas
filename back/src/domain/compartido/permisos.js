/**
 * permisos.js
 * Permisos CAO del módulo PLANOGRAMA (SIP) y las reglas de acceso derivadas. Dominio puro: sin
 * Express ni infraestructura.
 *
 * Reglas:
 *  - A (analista, transitoria): el usuario tiene TODOS los permisos PLA001–PLA008. Se usa para las
 *    acciones que CAO aún no tiene como permiso propio. Se reemplaza por el código de cada permiso
 *    cuando IT CAO los cree (DT-11).
 *  - I (lectura compartida): PLA009 o PLA010 o la regla A. Vistas del implementador.
 *  - C (contenido de la versión): PLA005 o PLA006, siempre junto con A (se arma en las rutas).
 * Todas las funciones fallan cerrado: ante datos ausentes o con forma inesperada responden false.
 */

const { normalizarCodigoCentro } = require('./codigoTienda');

const PERMISOS = Object.freeze({
  EDITAR_ESTRUCTURA: 'PLA001',
  CREAR_PLANOGRAMA:  'PLA002',
  EDITAR_PLANOGRAMA: 'PLA003',
  CREAR_VERSION:     'PLA004',
  EDITAR_VERSION:    'PLA005',
  EDITAR_LIENZO:     'PLA006',
  CREAR_TIENDA:      'PLA007',
  EDITAR_TIENDA:     'PLA008',
  MI_TIENDA:         'PLA009',
  PRODUCTOS_TIENDA:  'PLA010',
});

const CODIGOS_PERMISO        = Object.freeze(Object.values(PERMISOS));
const PERMISOS_ANALISTA      = Object.freeze(['PLA001', 'PLA002', 'PLA003', 'PLA004', 'PLA005', 'PLA006', 'PLA007', 'PLA008']);
const PERMISOS_IMPLEMENTADOR = Object.freeze(['PLA009', 'PLA010']);

// Solo para mostrar/documentar; NINGUNA regla decide por perfil. TIENDA-EST es provisional
// (IT CAO lo está validando; en la matriz original figura TIENDAS-EST). Ver DT-13.
const PERFILES = Object.freeze({ ADMIN: 'PCOMER-EST', CATEGORIA: 'CATEGORIA-EST', TIENDA: 'TIENDA-EST' });

function esCodigoPermiso(codigo) {
  return CODIGOS_PERMISO.includes(codigo);
}

function tieneAlguno(usuario, codigos) {
  if (!usuario || !Array.isArray(usuario.permisos)) return false;
  if (!Array.isArray(codigos) || codigos.length === 0) return false;
  return codigos.some((c) => usuario.permisos.includes(c));
}

function esAnalista(usuario) {
  if (!usuario || !Array.isArray(usuario.permisos)) return false;
  return PERMISOS_ANALISTA.every((c) => usuario.permisos.includes(c));
}

function esImplementador(usuario) {
  return tieneAlguno(usuario, PERMISOS_IMPLEMENTADOR);
}

function puedeLecturaCompartida(usuario) {
  return esImplementador(usuario) || esAnalista(usuario);
}

/**
 * Regla por tienda (SIP-05/06/07): el analista opera sobre cualquier tienda; el resto solo sobre las
 * que CAO le asigna (usuario.tiendas[].cod_tienda). Falla cerrado: sin lista, sin código o con código
 * vacío responde false; nunca hay comodines ni decisiones por perfil o nombre.
 */
function puedeOperarTienda(usuario, codigoTienda) {
  if (esAnalista(usuario)) return true;
  const pedido = normalizarCodigoCentro(codigoTienda);
  if (!pedido || !Array.isArray(usuario?.tiendas)) return false;
  return usuario.tiendas.some((t) => {
    const c = normalizarCodigoCentro(t?.cod_tienda);
    return c !== '' && c === pedido;
  });
}

/**
 * Igual que `puedeOperarTienda` sobre una lista de códigos: el analista siempre; el resto si opera al
 * menos una. Falla cerrado: lista ausente, no arreglo o vacía responde false.
 */
function puedeOperarAlgunaTienda(usuario, codigosTienda) {
  if (esAnalista(usuario)) return true;
  return Array.isArray(codigosTienda) && codigosTienda.some((c) => puedeOperarTienda(usuario, c));
}

/** Códigos de tienda del usuario, normalizados y no vacíos ([] si no hay lista). */
function codigosTiendaDelUsuario(usuario) {
  if (!Array.isArray(usuario?.tiendas)) return [];
  return usuario.tiendas.map((t) => normalizarCodigoCentro(t?.cod_tienda)).filter((c) => c !== '');
}

/** Tiendas (con `codigo`) que el usuario puede operar. */
function filtrarTiendasDelUsuario(usuario, tiendas) {
  return tiendas.filter((t) => puedeOperarTienda(usuario, t.codigo));
}

function capacidades(usuario) {
  return { analista: esAnalista(usuario), implementador: esImplementador(usuario) };
}

module.exports = {
  PERMISOS, CODIGOS_PERMISO, PERMISOS_ANALISTA, PERMISOS_IMPLEMENTADOR, PERFILES,
  esCodigoPermiso, tieneAlguno, esAnalista, esImplementador, puedeLecturaCompartida, capacidades,
  puedeOperarTienda, puedeOperarAlgunaTienda, codigosTiendaDelUsuario, filtrarTiendasDelUsuario,
};
