/**
 * sesionNavegador.repository.js  (infraestructura)
 * Tabla SesionNavegador (migración 021, H3b). Solo guarda el SHA-256 del id de la cookie y el JWT de
 * CAO cifrado; nunca el id ni el token en claro. Todos los valores van por bindings.
 */

const TABLA = 'SesionNavegador';

function aSesion(fila) {
  if (!fila) return null;
  return {
    idHash:         fila.id_hash,
    tokenCifrado:   fila.token_cifrado,
    numeroEmpleado: fila.numero_empleado,
    creadaEn:       new Date(fila.creada_en),
    ultimoUso:      new Date(fila.ultimo_uso),
    venceEn:        new Date(fila.vence_en),
  };
}

function crearRepositorio(db) {
  return {
    async crear(s) {
      await db(TABLA).insert({
        id_hash: s.idHash, token_cifrado: s.tokenCifrado, numero_empleado: s.numeroEmpleado,
        creada_en: s.creadaEn, ultimo_uso: s.ultimoUso, vence_en: s.venceEn,
      });
    },
    async obtener(idHash) {
      return aSesion(await db(TABLA).where({ id_hash: idHash }).first());
    },
    async tocar(idHash, ahora) {
      await db(TABLA).where({ id_hash: idHash }).update({ ultimo_uso: ahora });
    },
    async eliminar(idHash) {
      await db(TABLA).where({ id_hash: idHash }).del();
    },
    /** Borra las vencidas por tope absoluto o por inactividad. */
    async eliminarVencidas(ahora, limiteInactividad) {
      await db(TABLA).where('vence_en', '<=', ahora).orWhere('ultimo_uso', '<=', limiteInactividad).del();
    },
  };
}

// Por defecto se usa la conexión de la app; la carga es perezosa para no abrirla en las pruebas.
let porDefecto = null;
function repositorioDeLaApp() {
  porDefecto ??= crearRepositorio(require('../db/connection'));
  return porDefecto;
}

module.exports = { crearRepositorio, repositorioDeLaApp };
