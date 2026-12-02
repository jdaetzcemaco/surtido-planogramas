/**
 * tiendasEspeciales.js  (infraestructura)
 * Resolución de la tienda dueña de las versiones especiales. Módulo compartido por
 * asignacion.repository y version.repository (importar uno desde el otro sería circular).
 */

const db = require('../db/connection');

const TABLA_TIENDA         = 'Tienda';
const TABLA_VERSION_TIENDA = 'VersionTienda';

/**
 * Tienda dueña de cada versión especial: la única que la tiene asignada o, si quedó sin asignar,
 * la tienda cuyo código es el sufijo del código de la versión (ver generarCodigoEspecial).
 * Si tiene más de una fila en VersionTienda la dueña es ambigua: no se incluye en el mapa
 * (el consumidor la trata como "sin dueña" y falla cerrado).
 * @returns {Promise<Map<number, number>>} versionId → tiendaId
 */
async function tiendasDeEspeciales(especiales) {
  const mapa = new Map();
  if (especiales.length === 0) return mapa;

  const asignadas = await db(TABLA_VERSION_TIENDA)
    .whereIn('planograma_version_id', especiales.map((v) => v.id))
    .select('planograma_version_id', 'tienda_id');
  const porVersion = new Map();
  asignadas.forEach((a) => {
    const lista = porVersion.get(a.planograma_version_id) ?? [];
    lista.push(a.tienda_id);
    porVersion.set(a.planograma_version_id, lista);
  });
  porVersion.forEach((tiendaIds, versionId) => { if (tiendaIds.length === 1) mapa.set(versionId, tiendaIds[0]); });

  // Con filas ambiguas no se cae al sufijo del código: se deja sin dueña.
  const sinAsignar = especiales.filter((v) => !mapa.has(v.id) && !porVersion.has(v.id));
  if (sinAsignar.length > 0) {
    const tiendas = await db(TABLA_TIENDA).select('id', 'codigo');
    sinAsignar.forEach((v) => {
      const codigo = v.codigo.toUpperCase();
      const duena  = tiendas.find((t) => codigo.endsWith(`-${t.codigo.toUpperCase()}`));
      if (duena) mapa.set(v.id, duena.id);
    });
  }
  return mapa;
}

module.exports = { tiendasDeEspeciales };
