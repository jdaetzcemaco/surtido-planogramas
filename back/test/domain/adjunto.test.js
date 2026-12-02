/**
 * Pruebas de la confirmación de adjuntos: el autor (número y nombre) sale solo del token y el
 * reemplazo sobrescribe al autor anterior.
 */

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const usecases = require('../../src/domain/adjunto/adjunto.usecases');

function crearRepos() {
  const registro = { creados: [], actualizados: [] };
  const adjuntoRepo = {
    registro,
    async existeBlobPath() { return false; },
    async crear(datos) { registro.creados.push(datos); return 1; },
    async actualizarArchivo(id, campos) { registro.actualizados.push({ id, campos }); },
    async buscarPorId(id) {
      return { id, versionId: 5, blobContainer: 'c', blobPath: 'versiones/5/viejo.png' };
    },
  };
  const versionRepo = { async buscarPorId(id) { return { id }; } };
  const blobStorage = {
    container: 'adjuntos',
    async obtenerPropiedades() { return { tamanoBytes: 10, tipoMime: 'image/png', url: 'https://blob/x' }; },
    async eliminar() {},
  };
  return { adjuntoRepo, versionRepo, blobStorage };
}

const datos = { nombre_original: 'a.png', tipo_mime: 'image/png', blob_path: 'versiones/5/nuevo-a.png' };

describe('adjunto.usecases (autor)', () => {
  it('agregar persiste el autor del parámetro y no el de datos (C-01)', async () => {
    const { adjuntoRepo, versionRepo, blobStorage } = crearRepos();
    const falsos = {
      ...datos, subidoPor: '999', subido_por: '999', subidoPorNombre: 'FALSO', subido_por_nombre: 'FALSO',
    };
    await usecases.agregarAdjunto(
      adjuntoRepo, versionRepo, blobStorage, 5, falsos, { numero: '100702', nombre: 'JUAN LÓPEZ' },
    );
    assert.equal(adjuntoRepo.registro.creados[0].subido_por, '100702');
    assert.equal(adjuntoRepo.registro.creados[0].subido_por_nombre, 'JUAN LÓPEZ');
  });

  it('nombre igual al número se guarda como null', async () => {
    const { adjuntoRepo, versionRepo, blobStorage } = crearRepos();
    await usecases.agregarAdjunto(
      adjuntoRepo, versionRepo, blobStorage, 5, datos, { numero: '100702', nombre: '100702' },
    );
    assert.equal(adjuntoRepo.registro.creados[0].subido_por_nombre, null);
  });

  it('reemplazar sobrescribe número y nombre con los de quien reemplaza', async () => {
    const { adjuntoRepo, versionRepo, blobStorage } = crearRepos();
    await usecases.reemplazarAdjunto(
      adjuntoRepo, versionRepo, blobStorage, 3, datos, { numero: '200', nombre: 'Otra Persona' },
    );
    const { campos } = adjuntoRepo.registro.actualizados[0];
    assert.equal(campos.subido_por, '200');
    assert.equal(campos.subido_por_nombre, 'Otra Persona');
  });

  it('sin número de empleado lanza antes de escribir', async () => {
    const { adjuntoRepo, versionRepo, blobStorage } = crearRepos();
    await assert.rejects(
      usecases.agregarAdjunto(
        adjuntoRepo, versionRepo, blobStorage, 5, datos, { numero: 'sistema', nombre: 'Sistema' },
      ),
      (err) => err.status === undefined,
    );
    await assert.rejects(
      usecases.reemplazarAdjunto(adjuntoRepo, versionRepo, blobStorage, 3, datos, undefined),
    );
    assert.equal(adjuntoRepo.registro.creados.length, 0);
    assert.equal(adjuntoRepo.registro.actualizados.length, 0);
  });
});

// ─── Regla I (SIP-08): solo versiones piloto/publicadas montadas en tiendas del usuario ──────────

const PLA_A = ['PLA001', 'PLA002', 'PLA003', 'PLA004', 'PLA005', 'PLA006', 'PLA007', 'PLA008'];
const soloI0005   = { numeroEmpleado: '1', permisos: ['PLA009'], tiendas: [{ cod_tienda: '0005' }] };
const soloI0009   = { numeroEmpleado: '2', permisos: ['PLA009'], tiendas: [{ cod_tienda: '0009' }] };
const soloI5      = { numeroEmpleado: '3', permisos: ['PLA009'], tiendas: [{ cod_tienda: '5' }] };
const sinTiendas  = { numeroEmpleado: '4', permisos: ['PLA009'] };
const aIncompleta = { numeroEmpleado: '5', permisos: [...PLA_A.slice(0, 7), 'PLA009'], tiendas: [{ cod_tienda: '0005' }] };
const analista    = { numeroEmpleado: '6', permisos: [...PLA_A, 'PLA009', 'PLA010'] };

function crearReposI(codigosPorVersion = { 10: ['0005'], 13: ['0005'] }) {
  const estados = { 10: 'publicado', 11: 'borrador', 12: 'en_desarrollo', 13: 'archivado' };
  const llamadas = { listarPorVersion: 0, sas: 0, codigos: 0, buscarVersion: [] };
  const adjuntos = { 301: { id: 301, versionId: 11 }, 302: { id: 302, versionId: 10 } };
  const versionRepo = {
    async buscarPorId(id) {
      llamadas.buscarVersion.push(id);
      return estados[id] ? { id, estado: estados[id] } : null;
    },
    async listarCodigosTiendasVigentes(id) { llamadas.codigos += 1; return codigosPorVersion[id] ?? []; },
  };
  const adjuntoRepo = {
    async listarPorVersion() { llamadas.listarPorVersion += 1; return [{ id: 302 }]; },
    async buscarPorId(id) {
      return adjuntos[id] ? { ...adjuntos[id], blobContainer: 'c', blobPath: 'p', nombreOriginal: 'a.png', tipoMime: 'image/png' } : null;
    },
  };
  const blobStorage = { async generarUrlDescarga() { llamadas.sas += 1; return { url: 'https://blob/sas', expiraEn: new Date() }; } };
  return { versionRepo, adjuntoRepo, blobStorage, llamadas };
}

function accesoI(usuario, modo) {
  const eventos = [];
  return { eventos, usuario, filtro: { modo, registrar: (e) => eventos.push(e) }, contexto: { metodo: 'GET', ruta: '/x' } };
}

const forma = (e) => ({ status: e.status, code: e.code, message: e.message, details: e.details });
async function capturar(fn) {
  try { await fn(); } catch (e) { return e; }
  return assert.fail('debía lanzar');
}

describe('adjunto.usecases (regla I, SIP-08)', () => {
  it('versión borrador/en_desarrollo/archivada: 404 en cualquier modo, sin registro ni consultas', async () => {
    for (const versionId of [11, 12, 13]) {
      for (const modo of ['observar', 'bloquear']) {
        const r = crearReposI();
        const acceso = accesoI(soloI0005, modo);
        const err = await capturar(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, versionId, acceso));
        assert.equal(err.status, 404);
        assert.equal(err.message, `Versión ${versionId} no encontrada`);
        assert.equal(acceso.eventos.length, 0);
        assert.equal(r.llamadas.listarPorVersion, 0);
        assert.equal(r.llamadas.codigos, 0);
      }
    }
  });

  it('url-descarga de adjunto de borrador en observar: 404 sin SAS', async () => {
    const r = crearReposI();
    const acceso = accesoI(soloI0005, 'observar');
    const err = await capturar(() => usecases.obtenerUrlDescarga(r.adjuntoRepo, r.versionRepo, r.blobStorage, 301, 'inline', acceso));
    assert.equal(err.status, 404);
    assert.equal(err.message, 'Adjunto 301 no encontrado');
    assert.equal(r.llamadas.sas, 0);
    assert.equal(acceso.eventos.length, 0);
  });

  it('404 de borrador idéntico al de inexistente (mismo id, sin sobrescribir campos)', async () => {
    for (const modo of ['observar', 'bloquear']) {
      // Lista: versión 11 borrador vs. repositorio donde la versión 11 no existe.
      const borrador = crearReposI();
      const vacio = crearReposI();
      vacio.versionRepo.buscarPorId = async () => null;
      const errB = await capturar(() => usecases.listarAdjuntos(borrador.adjuntoRepo, borrador.versionRepo, 11, accesoI(soloI0005, modo)));
      const errI = await capturar(() => usecases.listarAdjuntos(vacio.adjuntoRepo, vacio.versionRepo, 11, accesoI(soloI0005, modo)));
      assert.deepStrictEqual(
        { status: errB.status, code: errB.code, message: errB.message, details: errB.details },
        { status: errI.status, code: errI.code, message: errI.message, details: errI.details },
      );
      assert.equal(errB.status, 404);

      // URL: adjunto 301 (versión borrador) vs. repositorio donde el adjunto 301 no existe.
      const urlB = crearReposI();
      const urlI = crearReposI();
      urlI.adjuntoRepo.buscarPorId = async () => null;
      const eB = await capturar(() => usecases.obtenerUrlDescarga(urlB.adjuntoRepo, urlB.versionRepo, urlB.blobStorage, 301, 'inline', accesoI(soloI0005, modo)));
      const eI = await capturar(() => usecases.obtenerUrlDescarga(urlI.adjuntoRepo, urlI.versionRepo, urlI.blobStorage, 301, 'inline', accesoI(soloI0005, modo)));
      assert.deepStrictEqual(
        { status: eB.status, code: eB.code, message: eB.message, details: eB.details },
        { status: eI.status, code: eI.code, message: eI.message, details: eI.details },
      );
      assert.equal(eB.status, 404);
    }
  });

  it('tienda ajena en bloquear: 404 idéntico al inexistente y registra; en observar lista y registra', async () => {
    const r = crearReposI();
    const acceso = accesoI(soloI0009, 'bloquear');
    const errAjena = await capturar(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, acceso));
    const errInexistente = await capturar(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 999, accesoI(soloI0009, 'bloquear')));
    assert.deepStrictEqual(forma(errAjena), forma({ ...errInexistente, status: 404, code: 'NOT_FOUND', message: 'Versión 10 no encontrada' }));
    assert.equal(errInexistente.message, 'Versión 999 no encontrada');
    assert.equal(errAjena.details, undefined);
    assert.equal(acceso.eventos.length, 1);
    assert.equal(acceso.eventos[0].codTiendaPedida, '0005');

    const obs = accesoI(soloI0009, 'observar');
    const lista = await usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, obs);
    assert.equal(lista.length, 1);
    assert.equal(obs.eventos.length, 1);
  });

  it('url-descarga de versión ajena: 404 con la misma forma que adjunto inexistente y sin SAS', async () => {
    const r = crearReposI();
    const ajena = await capturar(() => usecases.obtenerUrlDescarga(r.adjuntoRepo, r.versionRepo, r.blobStorage, 302, 'inline', accesoI(soloI0009, 'bloquear')));
    const inexistente = await capturar(() => usecases.obtenerUrlDescarga(r.adjuntoRepo, r.versionRepo, r.blobStorage, 999, 'inline', accesoI(soloI0009, 'bloquear')));
    assert.equal(ajena.message, 'Adjunto 302 no encontrado');
    assert.deepStrictEqual(forma(ajena), forma({ ...inexistente, message: 'Adjunto 302 no encontrado' }));
    assert.equal(r.llamadas.sas, 0);
  });

  it('tienda propia: 200 sin registro; el código se compara normalizado, no por número', async () => {
    const r = crearReposI();
    const a = accesoI(soloI0005, 'bloquear');
    assert.equal((await usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, a)).length, 1);
    assert.equal(a.eventos.length, 0);
    // '5' y '0005' son códigos distintos (normalizarCodigoCentro solo quita espacios y pasa a mayúsculas)
    const err = await capturar(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, accesoI(soloI5, 'bloquear')));
    assert.equal(err.status, 404);
    const r2 = crearReposI({ 10: ['5'] });
    assert.equal((await usecases.listarAdjuntos(r2.adjuntoRepo, r2.versionRepo, 10, accesoI(soloI5, 'bloquear'))).length, 1);
  });

  it('sin tiendas vigentes (tienda inactiva): bloquear 404; observar lista y registra', async () => {
    const r = crearReposI({ 10: [] });
    await assert.rejects(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, accesoI(soloI0005, 'bloquear')), { status: 404 });
    const obs = accesoI(soloI0005, 'observar');
    assert.equal((await usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, obs)).length, 1);
    assert.equal(obs.eventos.length, 1);
    assert.equal(obs.eventos[0].codTiendaPedida, '');
  });

  it('falla cerrada: sin acceso, sin filtro, sin tiendas o modo no exacto', async () => {
    const r = crearReposI();
    const casos = [
      undefined,
      { usuario: soloI0009 },
      accesoI(sinTiendas, 'bloquear'),
      accesoI(soloI0009, 'OBSERVAR'),
      accesoI(soloI0009, undefined),
    ];
    for (const acceso of casos) {
      await assert.rejects(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 10, acceso), { status: 404 });
    }
  });

  it('analista (regla A completa): lista una borrador sin consultar tiendas ni registrar', async () => {
    const r = crearReposI();
    const a = accesoI(analista, 'bloquear');
    assert.equal((await usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 11, a)).length, 1);
    assert.equal(r.llamadas.codigos, 0);
    assert.equal(a.eventos.length, 0);
    await usecases.obtenerUrlDescarga(r.adjuntoRepo, r.versionRepo, r.blobStorage, 301, 'inline', a);
    assert.equal(r.llamadas.sas, 1);
    assert.deepEqual(r.llamadas.buscarVersion, [11]); // solo la de listarAdjuntos; url-descarga no la consulta
  });

  it('regla A incompleta (PLA001-PLA007 + PLA009) no es analista: 404 sobre borrador', async () => {
    const r = crearReposI();
    await assert.rejects(() => usecases.listarAdjuntos(r.adjuntoRepo, r.versionRepo, 11, accesoI(aIncompleta, 'bloquear')), { status: 404 });
  });

  it('url-descarga evalúa la versión de la fila del adjunto (adjunto.versionId)', async () => {
    const r = crearReposI();
    const res = await usecases.obtenerUrlDescarga(r.adjuntoRepo, r.versionRepo, r.blobStorage, 302, 'inline', accesoI(soloI0005, 'bloquear'));
    assert.equal(res.url, 'https://blob/sas');
    assert.deepEqual(r.llamadas.buscarVersion, [10]);
  });
});
