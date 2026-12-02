/**
 * Pruebas de la máquina de estados y generación de códigos de PlanogramaVersion.
 */

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const {
  ESTADOS,
  TIPOS,
  generarCodigo,
  generarCodigoEspecial,
  generarGondolasIniciales,
  calcularTransicionGuardar,
  validarTransicionPromover,
  validarTransicionArchivar,
  validarPlanogramaNoArchivado,
} = require('../../src/domain/version/version.entity');

const UNPROCESSABLE = { status: 422, code: 'UNPROCESSABLE' };

describe('version.entity — códigos', () => {
  it('genera {NOMBRE}-T{INICIAL} en mayúsculas y sin espacios sobrantes', () => {
    assert.equal(generarCodigo('  limpieza 03 ', TIPOS.GRANDE), 'LIMPIEZA 03-TG');
    assert.equal(generarCodigo('Autos', TIPOS.EXPRESS), 'AUTOS-TE');
  });

  it('la versión especial agrega el código de tienda', () => {
    assert.equal(generarCodigoEspecial('Limpieza 03', TIPOS.MEDIANA, ' t0pc'), 'LIMPIEZA 03-TM-T0PC');
  });
});

describe('version.entity — transiciones', () => {
  it('guardar: borrador avanza a en_desarrollo; en_desarrollo y piloto se mantienen', () => {
    assert.equal(calcularTransicionGuardar(ESTADOS.BORRADOR), ESTADOS.EN_DESARROLLO);
    assert.equal(calcularTransicionGuardar(ESTADOS.EN_DESARROLLO), ESTADOS.EN_DESARROLLO);
    assert.equal(calcularTransicionGuardar(ESTADOS.PILOTO), ESTADOS.PILOTO);
  });

  it('guardar: publicado y archivado se rechazan', () => {
    assert.throws(() => calcularTransicionGuardar(ESTADOS.PUBLICADO), UNPROCESSABLE);
    assert.throws(() => calcularTransicionGuardar(ESTADOS.ARCHIVADO), UNPROCESSABLE);
  });

  it('promover solo permite en_desarrollo→piloto y piloto→publicado', () => {
    assert.doesNotThrow(() => validarTransicionPromover(ESTADOS.EN_DESARROLLO, ESTADOS.PILOTO));
    assert.doesNotThrow(() => validarTransicionPromover(ESTADOS.PILOTO, ESTADOS.PUBLICADO));
    assert.throws(() => validarTransicionPromover(ESTADOS.BORRADOR, ESTADOS.PILOTO), UNPROCESSABLE);
    assert.throws(() => validarTransicionPromover(ESTADOS.EN_DESARROLLO, ESTADOS.PUBLICADO), UNPROCESSABLE);
  });

  it('una versión publicada no se archiva manualmente', () => {
    assert.throws(() => validarTransicionArchivar(ESTADOS.PUBLICADO), UNPROCESSABLE);
    for (const estado of [ESTADOS.BORRADOR, ESTADOS.EN_DESARROLLO, ESTADOS.PILOTO]) {
      assert.doesNotThrow(() => validarTransicionArchivar(estado));
    }
  });

  it('no se crean versiones en un planograma archivado', () => {
    assert.throws(() => validarPlanogramaNoArchivado('archivado'), UNPROCESSABLE);
    assert.doesNotThrow(() => validarPlanogramaNoArchivado('activo'));
  });
});

describe('version.entity — góndolas iniciales', () => {
  it('crea N góndolas numeradas y ordenadas desde 1', () => {
    const gondolas = generarGondolasIniciales(3);
    assert.deepEqual(gondolas.map((g) => [g.nombre, g.orden]), [
      ['Góndola 1', 1], ['Góndola 2', 2], ['Góndola 3', 3],
    ]);
    assert.ok(gondolas.every((g) => g.ancho_cm > 0 && g.alto_cm > 0));
  });
});

// ─── Tiendas para piloto (SIP-08) ────────────────────────────────────────────

const { tiendasNoActivas, validarTiendasEspecial } = require('../../src/domain/version/version.entity');
const { promoverVersion } = require('../../src/domain/version/version.usecases');

describe('version.entity — tiendas para piloto', () => {
  it('tiendasNoActivas: inactivas e inexistentes, únicos y ascendente', () => {
    const filas = [{ id: 3, estado: 'activo' }, { id: 7, estado: 'inactivo' }];
    assert.deepEqual(tiendasNoActivas([7, 99, 3, 99, 7], filas), [7, 99]);
    assert.deepEqual(tiendasNoActivas([3], filas), []);
    assert.deepEqual(tiendasNoActivas([], filas), []);
    assert.deepEqual(tiendasNoActivas([5], []), [5]);
  });

  it('validarTiendasEspecial: línea base no valida; especial exige exactamente su dueña', () => {
    assert.doesNotThrow(() => validarTiendasEspecial({ id: 1, versionBaseId: null }, [4, 5], null));
    const esp = { id: 2, versionBaseId: 1 };
    assert.doesNotThrow(() => validarTiendasEspecial(esp, [3], 3));
    assert.throws(() => validarTiendasEspecial(esp, [4], 3), { ...UNPROCESSABLE, message: 'La versión 2 es especial de otra tienda' });
    assert.throws(() => validarTiendasEspecial(esp, [3, 4], 3), UNPROCESSABLE);
    assert.throws(() => validarTiendasEspecial(esp, [3], null), UNPROCESSABLE);
    assert.throws(() => validarTiendasEspecial(esp, [], 3), UNPROCESSABLE);
  });
});

function repoPromover(version, filasTiendas, duena = 3) {
  const llamadas = { estadoTiendas: 0, duena: 0, piloto: [] };
  return {
    llamadas,
    async buscarPorId() { return version; },
    async buscarEstadoTiendas() { llamadas.estadoTiendas += 1; return filasTiendas; },
    async buscarTiendaDuenaEspecial() { llamadas.duena += 1; return duena; },
    async promoverAPiloto(...args) { llamadas.piloto.push(args); return { tiendas: [], versionAnteriorArchivada: null }; },
    async promoverAPublicado() { return { versionAnteriorArchivada: null }; },
    async buscarErroresBloqueantes() { return []; },
    async listarTiendas() { return { asignadas: [{ id: 1 }], disponibles: [] }; },
  };
}
const ACTIVAS = [{ id: 3, estado: 'activo' }, { id: 4, estado: 'activo' }, { id: 7, estado: 'inactivo' }];
const usuarioPromover = { numero: '1', nombre: 'X' };
const base = (estado) => ({ id: 10, codigo: 'V', estado, versionBaseId: null });

describe('promoverVersion — tiendas (SIP-08)', () => {
  it('tienda inexistente: 422 con ids, sin escribir', async () => {
    const r = repoPromover(base('en_desarrollo'), ACTIVAS);
    await assert.rejects(
      () => promoverVersion(r, 10, { estadoDestino: 'piloto', tiendaIds: [3, 99] }, usuarioPromover),
      (e) => e.status === 422 && e.message === 'Hay tiendas inactivas en la selección'
        && JSON.stringify(e.details) === JSON.stringify({ tiendaIds: [99] }),
    );
    assert.equal(r.llamadas.piloto.length, 0);
  });

  it('tienda inactiva: 422 con solo la clave tiendaIds', async () => {
    const r = repoPromover(base('en_desarrollo'), ACTIVAS);
    await assert.rejects(
      () => promoverVersion(r, 10, { estadoDestino: 'piloto', tiendaIds: [3, 7] }, usuarioPromover),
      (e) => e.status === 422 && Object.keys(e.details).join() === 'tiendaIds' && e.details.tiendaIds[0] === 7,
    );
    assert.equal(r.llamadas.piloto.length, 0);
  });

  it('transición inválida (borrador): 422 de transición y no consulta tiendas', async () => {
    const r = repoPromover(base('borrador'), ACTIVAS);
    await assert.rejects(() => promoverVersion(r, 10, { estadoDestino: 'piloto', tiendaIds: [3] }, usuarioPromover), UNPROCESSABLE);
    assert.equal(r.llamadas.estadoTiendas, 0);
  });

  it('especial: solo con su dueña', async () => {
    const esp = { id: 10, codigo: 'V-T003', estado: 'en_desarrollo', versionBaseId: 1 };
    for (const [ids, duena] of [[[4], 3], [[3, 4], 3], [[3], null]]) {
      const r = repoPromover(esp, ACTIVAS, duena);
      await assert.rejects(() => promoverVersion(r, 10, { estadoDestino: 'piloto', tiendaIds: ids }, usuarioPromover),
        (e) => e.status === 422 && e.message === 'La versión 10 es especial de otra tienda');
      assert.equal(r.llamadas.piloto.length, 0);
    }
    const ok = repoPromover(esp, ACTIVAS, 3);
    await promoverVersion(ok, 10, { estadoDestino: 'piloto', tiendaIds: [3] }, usuarioPromover);
    assert.equal(ok.llamadas.piloto.length, 1);
  });

  it('piloto a publicado no consulta tiendas ni dueña', async () => {
    const r = repoPromover(base('piloto'), ACTIVAS);
    await promoverVersion(r, 10, { estadoDestino: 'publicado' }, usuarioPromover);
    assert.equal(r.llamadas.estadoTiendas, 0);
    assert.equal(r.llamadas.duena, 0);
  });

  it('línea base con tienda activa: promueve como antes y no resuelve dueña', async () => {
    const r = repoPromover(base('en_desarrollo'), ACTIVAS);
    await promoverVersion(r, 10, { estadoDestino: 'piloto', tiendaIds: [3], motivo: 'm' }, usuarioPromover);
    assert.deepEqual(r.llamadas.piloto[0], [10, [3], usuarioPromover, 'm']);
    assert.equal(r.llamadas.duena, 0);
  });
});
