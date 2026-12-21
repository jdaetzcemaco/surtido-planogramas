/**
 * trabajosAsincronos.js
 * Registro en memoria de trabajos largos (H3b). Con la API detrás del backend enlazado de la Static Web
 * App, el proxy corta las peticiones a los ~45 s y la revisión del PDF con n8n tarda hasta 2 min. Las
 * rutas largas del agente extractor responden 202 con un `trabajoId` y el front consulta el estado.
 *
 * - Cada trabajo pertenece a un usuario (número de empleado): otro usuario recibe 404.
 * - Máximo `maxActivosPorUsuario` trabajos en curso por usuario (429).
 * - Los terminados se guardan `vigenciaMs` (15 min) y luego se descartan. Un trabajo en curso que pasa
 *   de `limiteEnCursoMs` (6 min, por encima de los timeouts de OpenAI y n8n) se marca vencido.
 * - Memoria de la instancia: con varias instancias del App Service el estado solo está en la que recibió
 *   el POST (mismo límite que DT-129; ARR Affinity del App Service lo cubre). Ver DT-132.
 */

const crypto = require('node:crypto');

function errorDemasiados() {
  const err = new Error('Ya tienes varios análisis en curso; espera a que terminen');
  err.status = 429;
  err.code = 'RATE_LIMITED';
  return err;
}

function crearRegistroTrabajos({
  ahora = Date.now,
  vigenciaMs = 15 * 60 * 1000,
  limiteEnCursoMs = 6 * 60 * 1000,
  maxActivosPorUsuario = 3,
} = {}) {
  const trabajos = new Map();

  function purgar() {
    const t = ahora();
    for (const [id, trabajo] of trabajos) {
      if (trabajo.estado === 'en_curso' && t - trabajo.creado > limiteEnCursoMs) {
        Object.assign(trabajo, {
          estado: 'error',
          terminado: t,
          error: { status: 504, cuerpo: { error: { code: 'GATEWAY_TIMEOUT', message: 'El análisis tardó demasiado' } } },
        });
      }
      if (trabajo.estado !== 'en_curso' && t - trabajo.terminado > vigenciaMs) trabajos.delete(id);
    }
  }

  function crear(usuario) {
    purgar();
    const activos = [...trabajos.values()].filter((x) => x.usuario === usuario && x.estado === 'en_curso').length;
    if (activos >= maxActivosPorUsuario) throw errorDemasiados();
    const id = crypto.randomUUID();
    trabajos.set(id, { usuario, estado: 'en_curso', creado: ahora() });
    return id;
  }

  function terminar(id, cambios) {
    const trabajo = trabajos.get(id);
    if (!trabajo || trabajo.estado !== 'en_curso') return; // vencido o purgado: se descarta
    Object.assign(trabajo, cambios, { terminado: ahora() });
  }

  return {
    crear,
    completar: (id, resultado) => terminar(id, { estado: 'listo', resultado }),
    /** `error` es la forma pública { status, cuerpo } (errorHandler.respuestaDeError). */
    fallar: (id, error) => terminar(id, { estado: 'error', error }),
    /** Estado del trabajo si existe y es del usuario; si no, null. */
    obtener(id, usuario) {
      purgar();
      const trabajo = trabajos.get(id);
      return trabajo && trabajo.usuario === usuario ? trabajo : null;
    },
    tamano: () => trabajos.size,
  };
}

module.exports = { crearRegistroTrabajos };
