/**
 * sesionNavegador.service.js
 * Sesiones del navegador (H3b, DT-115) con el patrón acordado para Scraping (opción B):
 * - la cookie `__Host-sip_sesion` solo lleva un id aleatorio de 32 bytes;
 * - en SesionNavegador se guarda el SHA-256 del id y el JWT de CAO cifrado (AES-256-GCM);
 * - vence por inactividad (SESION_INACTIVIDAD_MIN, 30) o por tope absoluto (SESION_MAXIMA_HORAS, 10).
 *   CAO manda: su tope de 2 h corta antes en `validar_token`; esto es un colchón;
 * - cerrar sesión borra la fila: una cookie copiada deja de servir en todas las instancias.
 *
 * Recibe repositorio, cifrador y reloj por inyección (pruebas con repositorio falso).
 */

const crypto = require('node:crypto');

const MINUTO_MS = 60 * 1000;
// Escritura de `ultimo_uso` como mucho una vez por minuto por sesión (no un UPDATE por request).
const INTERVALO_TOQUE_MS = MINUTO_MS;
// Limpieza de filas vencidas como mucho cada 10 min por instancia, al abrir sesiones.
const INTERVALO_LIMPIEZA_MS = 10 * MINUTO_MS;

function hashId(id) {
  return crypto.createHash('sha256').update(String(id)).digest('hex');
}

function errorNoDisponible() {
  const err = new Error('El inicio de sesión no está disponible en este momento');
  err.status = 503;
  err.code = 'SERVICE_UNAVAILABLE';
  return err;
}

/**
 * @param {{ repo: object, cifrador: object|null, ahora?: () => Date, inactividadMin: number,
 *           maximaHoras: number, registrar?: (m: string) => void }} deps
 */
function crearServicioSesion({ repo, cifrador, ahora = () => new Date(), inactividadMin, maximaHoras, registrar = (m) => console.warn(m) }) {
  const inactividadMs = inactividadMin * MINUTO_MS;
  const maximaMs = maximaHoras * 60 * MINUTO_MS;
  let ultimaLimpieza = 0;

  function limpiarVencidas(momento) {
    if (momento.getTime() - ultimaLimpieza < INTERVALO_LIMPIEZA_MS) return;
    ultimaLimpieza = momento.getTime();
    repo.eliminarVencidas(momento, new Date(momento.getTime() - inactividadMs))
      .catch((err) => registrar(`[sesion] limpieza de vencidas falló: ${err?.code ?? err?.name ?? 'error'}`));
  }

  /** Abre una sesión para un token ya validado con CAO. Devuelve el id que va en la cookie. */
  async function abrir(token, numeroEmpleado) {
    if (!cifrador) throw errorNoDisponible();
    const momento = ahora();
    const id = crypto.randomBytes(32).toString('base64url');
    await repo.crear({
      idHash: hashId(id),
      tokenCifrado: cifrador.cifrar(token),
      numeroEmpleado: String(numeroEmpleado),
      creadaEn: momento,
      ultimoUso: momento,
      venceEn: new Date(momento.getTime() + maximaMs),
    });
    limpiarVencidas(momento);
    return id;
  }

  /**
   * Busca la sesión del id de la cookie. Devuelve { token, idHash } o null si no existe, venció o no se
   * puede descifrar (en esos casos borra la fila). Registra el uso como mucho una vez por minuto.
   */
  async function resolver(id) {
    if (!id || !cifrador) return null;
    const idHash = hashId(id);
    const sesion = await repo.obtener(idHash);
    if (!sesion) return null;

    const momento = ahora();
    const vencida = sesion.venceEn <= momento || momento.getTime() - sesion.ultimoUso.getTime() >= inactividadMs;
    const token = vencida ? null : cifrador.descifrar(sesion.tokenCifrado);
    if (!token) {
      await repo.eliminar(idHash).catch(() => undefined);
      return null;
    }

    if (momento.getTime() - sesion.ultimoUso.getTime() >= INTERVALO_TOQUE_MS) {
      repo.tocar(idHash, momento)
        .catch((err) => registrar(`[sesion] no se registró el uso: ${err?.code ?? err?.name ?? 'error'}`));
    }
    return { token, idHash };
  }

  /** Cierra la sesión del id de la cookie (si existe). Devuelve el token que tenía, o null. */
  async function cerrar(id) {
    if (!id) return null;
    const idHash = hashId(id);
    const sesion = await repo.obtener(idHash);
    await repo.eliminar(idHash);
    return sesion && cifrador ? cifrador.descifrar(sesion.tokenCifrado) : null;
  }

  async function cerrarPorHash(idHash) {
    if (idHash) await repo.eliminar(idHash);
  }

  return { abrir, resolver, cerrar, cerrarPorHash, disponible: Boolean(cifrador) };
}

module.exports = { crearServicioSesion, hashId };
