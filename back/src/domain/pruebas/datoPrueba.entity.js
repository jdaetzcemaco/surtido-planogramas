/**
 * datoPrueba.entity.js
 * Reglas puras de la marca de datos de prueba (SIP-13): qué tablas se marcan, quién es el dueño de
 * una corrida y qué parte de lo pedido a la limpieza está realmente registrado por esa corrida.
 * Sin imports de infraestructura.
 */

const TABLAS = Object.freeze({
  PLANOGRAMA: 'Planograma',
  TIENDA:     'Tienda',
  ACCESORIO:  'Accesorio',
  PRODUCTO:   'Producto',
});

/** Dueño de la corrida = número de empleado. Nunca `usuarioActual` (cae a 'sistema'). */
function duenoCorrida(usuario) {
  const numero = usuario?.numeroEmpleado;
  if (numero === undefined || numero === null || String(numero) === '') return null;
  return String(numero);
}

function registradosVacios(registrados) {
  const r = registrados ?? {};
  return ['planogramaIds', 'tiendaIds', 'skus', 'accesorioIds'].every((k) => (r[k] ?? []).length === 0);
}

function separarIds(pedidos = [], registrados = []) {
  const set = new Set(registrados.map(Number));
  const permitidos = [];
  const ignorados = [];
  for (const id of pedidos) (set.has(Number(id)) ? permitidos : ignorados).push(id);
  return { permitidos, ignorados };
}

function separarSkus(pedidos = [], registrados = []) {
  const set = new Set(registrados.map((s) => String(s).trim()));
  const permitidos = [];
  const ignorados = [];
  for (const sku of pedidos) (set.has(String(sku).trim()) ? permitidos : ignorados).push(sku);
  return { permitidos, ignorados };
}

/**
 * Intersección de lo pedido con lo registrado por la corrida. Conserva el orden de `pedidos`.
 * @returns {{ permitidos: object, ignorados: object }} ambos con planogramaIds, tiendaIds, skus, accesorioIds
 */
function separarPorRegistro(pedidos, registrados) {
  const p = pedidos ?? {};
  const r = registrados ?? {};
  const planogramas = separarIds(p.planogramaIds, r.planogramaIds);
  const tiendas     = separarIds(p.tiendaIds, r.tiendaIds);
  const skus        = separarSkus(p.skus, r.skus);
  const accesorios  = separarIds(p.accesorioIds, r.accesorioIds);
  return {
    permitidos: {
      planogramaIds: planogramas.permitidos, tiendaIds: tiendas.permitidos,
      skus: skus.permitidos, accesorioIds: accesorios.permitidos,
    },
    ignorados: {
      planogramaIds: planogramas.ignorados, tiendaIds: tiendas.ignorados,
      skus: skus.ignorados, accesorioIds: accesorios.ignorados,
    },
  };
}

function errorConCodigo(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

const errorCorridaNoEncontrada = () => errorConCodigo(404, 'CORRIDA_NO_ENCONTRADA', 'No hay datos registrados para esa corrida.');
const errorSinUsuario          = () => errorConCodigo(403, 'CORRIDA_PRUEBA_SIN_USUARIO', 'La sesión no tiene número de empleado.');
const errorCorridaRequerida    = () => errorConCodigo(400, 'CORRIDA_PRUEBA_REQUERIDA', 'Falta el encabezado X-Corrida-Prueba.');

module.exports = {
  TABLAS,
  duenoCorrida,
  registradosVacios,
  separarPorRegistro,
  errorCorridaNoEncontrada,
  errorSinUsuario,
  errorCorridaRequerida,
};
