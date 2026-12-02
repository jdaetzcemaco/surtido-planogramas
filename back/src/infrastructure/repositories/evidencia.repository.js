/**
 * evidencia.repository.js  (infraestructura)
 * Implementación concreta del contrato del dominio usando Knex + SQL Server.
 */

const db = require('../db/connection');

const TABLA_EVIDENCIA = 'EvidenciaImplementacion';
const TABLA_GONDOLA   = 'Gondola';

// ─── Helpers privados ────────────────────────────────────────────────────────

function mapEvidencia(row) {
  return {
    id:             row.id,
    versionId:      row.planograma_version_id,
    tiendaId:       row.tienda_id,
    gondolaId:      row.gondola_id,
    nombreOriginal: row.nombre_original,
    tipoMime:       row.tipo_mime,
    tamanoBytes:    row.tamano_bytes,
    blobContainer:  row.blob_container,
    blobPath:       row.blob_path,
    blobUrl:        row.blob_url,
    subidoPor:      row.subido_por,
    subidoPorNombre: row.subido_por_nombre,
    createdAt:      row.created_at,
    // Solo lo trae buscarPorId (join con Tienda); en los listados queda null y no se usa.
    tiendaCodigo:   row.tienda_codigo ?? null,
  };
}

// ─── listarGondolasDeVersion ─────────────────────────────────────────────────

// La góndola "Por ubicar" es temporal (no existe en tienda): no se le pide evidencia.
async function listarGondolasDeVersion(versionId) {
  return db(TABLA_GONDOLA)
    .where({ planograma_version_id: versionId, por_ubicar: false })
    .orderBy('orden', 'asc')
    .orderBy('id', 'asc')
    .select('id', 'nombre', 'orden');
}

// ─── gondolaPerteneceAVersion ────────────────────────────────────────────────

async function gondolaPerteneceAVersion(gondolaId, versionId) {
  const row = await db(TABLA_GONDOLA)
    .where({ id: gondolaId, planograma_version_id: versionId, por_ubicar: false })
    .select('id')
    .first();

  return Boolean(row);
}

// ─── listarPorTiendaYVersion ─────────────────────────────────────────────────

async function listarPorTiendaYVersion(tiendaId, versionId) {
  const rows = await db(TABLA_EVIDENCIA)
    .where({ tienda_id: tiendaId, planograma_version_id: versionId })
    .orderBy('created_at', 'asc')
    .orderBy('id', 'asc');

  return rows.map(mapEvidencia);
}

// ─── buscarPorId ─────────────────────────────────────────────────────────────

// Trae también el código de la tienda de la evidencia: lo usa el filtro por tienda del usuario.
// Select explícito: `id` y `created_at` salen de la evidencia, no de Tienda.
function consultaBuscarPorId(conexion, id) {
  return conexion(TABLA_EVIDENCIA)
    .leftJoin('Tienda', 'Tienda.id', `${TABLA_EVIDENCIA}.tienda_id`)
    .select(`${TABLA_EVIDENCIA}.*`, 'Tienda.codigo as tienda_codigo')
    .where(`${TABLA_EVIDENCIA}.id`, id)
    .first();
}

async function buscarPorId(id) {
  const row = await consultaBuscarPorId(db, id);
  return row ? mapEvidencia(row) : null;
}

// ─── crear ───────────────────────────────────────────────────────────────────

async function crear(evidencia) {
  const [{ id }] = await db(TABLA_EVIDENCIA).insert(evidencia).returning('id');
  return id;
}

// ─── eliminar ────────────────────────────────────────────────────────────────

async function eliminar(id) {
  await db(TABLA_EVIDENCIA).where('id', id).delete();
}

// ─── Exportación ─────────────────────────────────────────────────────────────

module.exports = {
  listarGondolasDeVersion,
  gondolaPerteneceAVersion,
  listarPorTiendaYVersion,
  buscarPorId,
  consultaBuscarPorId,
  mapEvidencia,
  crear,
  eliminar,
};
