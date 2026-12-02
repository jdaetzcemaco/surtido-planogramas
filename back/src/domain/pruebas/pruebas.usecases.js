/**
 * pruebas.usecases.js
 * Soporte de la colección Postman: sembrar los fixtures que la API no puede crear y, al terminar
 * la corrida, borrar lo que la corrida creó. Reciben el repositorio y el almacenamiento de
 * blobs por inyección — sin imports de infraestructura.
 */

const { registradosVacios, separarPorRegistro, errorCorridaNoEncontrada } = require('./datoPrueba.entity');

/**
 * @param {object} repo
 * @param {string} usuario
 * @returns {Promise<object>}
 */
async function sembrarFixtures(repo, usuario) {
  const sufijo = Date.now().toString(36).toUpperCase();
  return repo.sembrarFixtures({ sufijo, usuario });
}

/**
 * Borra solo lo que la misma corrida del mismo usuario registró (tabla DatoPrueba): lo pedido que
 * no esté registrado vuelve en `ignorados` y no se toca. Borra primero la BD (en transacción) y
 * después los blobs; un blob que no se puede borrar no revierte la limpieza: se reporta en
 * `blobsConError`.
 * @param {object} repo
 * @param {{ eliminar: Function }} blobStorage
 * @param {{ corridaId: string, usuario: string, planogramaIds: number[], tiendaIds: number[], skus: string[], accesorioIds: number[] }} datos
 */
async function limpiarDatos(repo, blobStorage, datos) {
  const { corridaId, usuario } = datos;

  const registrados = await repo.obtenerRegistrados({ corridaId, usuario });
  if (registradosVacios(registrados)) throw errorCorridaNoEncontrada();

  const { permitidos, ignorados } = separarPorRegistro(datos, registrados);
  const filtro = { corridaId, usuario, ...permitidos };

  const blobs      = await repo.listarBlobs(filtro);
  const eliminados = await repo.eliminarDatos(filtro);

  const blobsConError = [];
  for (const blob of blobs) {
    try {
      await blobStorage.eliminar(blob);
    } catch {
      blobsConError.push(blob.blobPath);
    }
  }

  return { ...eliminados, blobs: blobs.length - blobsConError.length, blobsConError, ignorados };
}

module.exports = {
  sembrarFixtures,
  limpiarDatos,
};
