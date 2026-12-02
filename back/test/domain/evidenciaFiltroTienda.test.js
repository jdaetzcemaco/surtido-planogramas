/**
 * Regresiones SIP-05 (subir/listar) y SIP-07 (descargar/eliminar): un usuario con solo la regla I no
 * opera sobre evidencias de tiendas que CAO no le asigna. Falla cerrado y el 404 es idéntico al del
 * recurso inexistente.
 */

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const usecases = require('../../src/domain/evidencia/evidencia.usecases');

const PNG = Buffer.from('imagen-falsa').toString('base64');
const RANGO = Array.from({ length: 10 }, (_, i) => `PLA${String(i + 1).padStart(3, '0')}`);
const usuarioTienda = { numeroEmpleado: '900001', permisos: ['PLA009', 'PLA010'], tiendas: [{ cod_tienda: 'T001' }] };
const analista = { numeroEmpleado: '1', permisos: RANGO, tiendas: [] };
const AUTOR = { numero: '900001', nombre: 'Ana' };

const TIENDAS = {
  11: { id: 11, codigo: 'T001', estado: 'activo' },
  12: { id: 12, codigo: 'T002', estado: 'activo' },
};

function armar(usuario, modo) {
  const eventos = [];
  const cont = { listarVersionesAsignadas: 0, gondolaPerteneceAVersion: 0, subir: 0, crear: 0, eliminar: 0, descargar: 0, listarPorTiendaYVersion: 0 };
  const evidencias = new Map([
    [7, { id: 7, tiendaId: 12, tiendaCodigo: 'T002', subidoPor: '900001', blobContainer: 'c', blobPath: 'p7' }],
    [8, { id: 8, tiendaId: 12, tiendaCodigo: 'T002', subidoPor: '555', blobContainer: 'c', blobPath: 'p8' }],
    [9, { id: 9, tiendaId: 11, tiendaCodigo: 'T001', subidoPor: '900001', blobContainer: 'c', blobPath: 'p9', gondolaId: 3 }],
    [10, { id: 10, tiendaId: 11, tiendaCodigo: 'T001', subidoPor: '555', blobContainer: 'c', blobPath: 'p10' }],
    [20, { id: 20, tiendaId: 99, tiendaCodigo: null, subidoPor: '900001', blobContainer: 'c', blobPath: 'p20' }],
  ]);
  let siguiente = 100;
  const evidenciaRepo = {
    async listarGondolasDeVersion() { return [{ id: 3, nombre: 'G1', orden: 1 }]; },
    async gondolaPerteneceAVersion() { cont.gondolaPerteneceAVersion++; return true; },
    async listarPorTiendaYVersion() { cont.listarPorTiendaYVersion++; return [evidencias.get(9)]; },
    async buscarPorId(id) { return evidencias.get(id) ?? null; },
    async crear(datos) {
      cont.crear++;
      const id = siguiente++;
      evidencias.set(id, { id, gondolaId: datos.gondola_id, subidoPor: datos.subido_por, createdAt: new Date() });
      return id;
    },
    async eliminar() { cont.eliminar++; },
  };
  const implementacionRepo = {
    async buscarTienda(id) { return TIENDAS[id] ?? null; },
    async listarVersionesAsignadas() { cont.listarVersionesAsignadas++; return [{ versionId: 34 }]; },
  };
  const blobStorage = {
    container: 'adjuntos',
    async subir() { cont.subir++; return { url: 'https://blob/x' }; },
    async eliminar() {},
    async descargar() { cont.descargar++; return { pipe() {} }; },
  };
  const acceso = { usuario, filtro: { modo, registrar: (e) => eventos.push(e) }, contexto: { metodo: 'POST', ruta: '/x' } };
  return { evidenciaRepo, implementacionRepo, blobStorage, acceso, cont, eventos };
}

const datos = { gondola_id: 3, nombre_original: 'foto.png', tipo_mime: 'image/png', archivo_base64: PNG };
const capturar = async (promesa) => { try { await promesa; } catch (e) { return e; } return null; };
const igual = (e, esperado) => {
  assert.ok(e && esperado);
  assert.deepEqual({ status: e.status, code: e.code, message: e.message, details: e.details },
    { status: esperado.status, code: esperado.code, message: esperado.message, details: esperado.details });
};

describe('SIP-05: subir y listar evidencias', () => {
  it('POST a tienda ajena en bloquear: 404 de tienda idéntico al de inexistente y nada se toca (C-10)', async () => {
    const { evidenciaRepo, implementacionRepo, blobStorage, acceso, cont, eventos } = armar(usuarioTienda, 'bloquear');
    const inexistente = await capturar(usecases.agregarEvidencia(evidenciaRepo, implementacionRepo, blobStorage, 999, 34, datos, AUTOR, acceso));
    const ajena = await capturar(usecases.agregarEvidencia(evidenciaRepo, implementacionRepo, blobStorage, 12, 34, datos, AUTOR, acceso));
    assert.equal(ajena.status, 404);
    igual(ajena, inexistente);
    assert.equal(cont.listarVersionesAsignadas, 0);
    assert.equal(cont.gondolaPerteneceAVersion, 0);
    assert.equal(cont.subir, 0);
    assert.equal(cont.crear, 0);
    assert.equal(eventos.length, 1);
  });

  it('POST a la tienda propia crea la evidencia', async () => {
    const { evidenciaRepo, implementacionRepo, blobStorage, acceso, cont, eventos } = armar(usuarioTienda, 'bloquear');
    await usecases.agregarEvidencia(evidenciaRepo, implementacionRepo, blobStorage, 11, 34, datos, AUTOR, acceso);
    assert.equal(cont.crear, 1);
    assert.equal(eventos.length, 0);
  });

  it('observar con tienda ajena sube como hoy y registra una vez', async () => {
    const { evidenciaRepo, implementacionRepo, blobStorage, acceso, cont, eventos } = armar(usuarioTienda, 'observar');
    await usecases.agregarEvidencia(evidenciaRepo, implementacionRepo, blobStorage, 12, 34, datos, AUTOR, acceso);
    assert.equal(cont.crear, 1);
    assert.equal(eventos.length, 1);
  });

  it('listar tienda ajena: 404 y no se leen evidencias; tienda propia lista con las claves del contrato (C-09)', async () => {
    const { evidenciaRepo, implementacionRepo, acceso, cont } = armar(usuarioTienda, 'bloquear');
    await assert.rejects(usecases.listarEvidencias(evidenciaRepo, implementacionRepo, 12, 34, '900001', acceso), { status: 404 });
    assert.equal(cont.listarPorTiendaYVersion, 0);
    const r = await usecases.listarEvidencias(evidenciaRepo, implementacionRepo, 11, 34, '900001', acceso);
    assert.deepEqual(Object.keys(r.gondolas[0].evidencias[0]), [
      'id', 'nombre_original', 'tipo_mime', 'tamano_bytes', 'subido_por', 'subido_por_nombre', 'created_at', 'puedeEliminar',
    ]);
  });

  it('sin acceso falla cerrado', async () => {
    const { evidenciaRepo, implementacionRepo, blobStorage, cont } = armar(usuarioTienda, 'bloquear');
    await assert.rejects(usecases.agregarEvidencia(evidenciaRepo, implementacionRepo, blobStorage, 11, 34, datos, AUTOR, undefined), { status: 404 });
    assert.equal(cont.subir, 0);
  });
});

describe('SIP-07: descargar y eliminar evidencias', () => {
  it('descargar evidencia ajena: 404 idéntico al de inexistente y sin leer el blob', async () => {
    const { evidenciaRepo, blobStorage, acceso, cont } = armar(usuarioTienda, 'bloquear');
    const inexistente = await capturar(usecases.descargarEvidencia(evidenciaRepo, blobStorage, 99999, acceso));
    const ajena = await capturar(usecases.descargarEvidencia(evidenciaRepo, blobStorage, 7, acceso));
    igual({ ...ajena, message: ajena.message.replace('7', 'N') }, { ...inexistente, message: inexistente.message.replace('99999', 'N') });
    assert.equal(cont.descargar, 0);
  });

  it('evidencia sin código de tienda (null) → 404', async () => {
    const { evidenciaRepo, blobStorage, acceso, cont } = armar(usuarioTienda, 'bloquear');
    await assert.rejects(usecases.descargarEvidencia(evidenciaRepo, blobStorage, 20, acceso), { status: 404 });
    assert.equal(cont.descargar, 0);
  });

  it('descargar de la tienda propia funciona sin registro; observar con ajena descarga y registra', async () => {
    const a = armar(usuarioTienda, 'bloquear');
    await usecases.descargarEvidencia(a.evidenciaRepo, a.blobStorage, 9, a.acceso);
    assert.equal(a.cont.descargar, 1);
    assert.equal(a.eventos.length, 0);
    const o = armar(usuarioTienda, 'observar');
    await usecases.descargarEvidencia(o.evidenciaRepo, o.blobStorage, 7, o.acceso);
    assert.equal(o.cont.descargar, 1);
    assert.equal(o.eventos.length, 1);
  });

  it('DELETE: evidencia ajena propia del usuario → 404 (no 204) y de otro autor → 404 (no 403); sin eliminar', async () => {
    const { evidenciaRepo, blobStorage, acceso, cont } = armar(usuarioTienda, 'bloquear');
    await assert.rejects(usecases.eliminarEvidencia(evidenciaRepo, blobStorage, 7, '900001', acceso), { status: 404, code: 'NOT_FOUND' });
    await assert.rejects(usecases.eliminarEvidencia(evidenciaRepo, blobStorage, 8, '900001', acceso), { status: 404, code: 'NOT_FOUND' });
    assert.equal(cont.eliminar, 0);
  });

  it('DELETE de tienda propia: autor la borra; otro autor recibe 403 como hoy', async () => {
    const { evidenciaRepo, blobStorage, acceso, cont } = armar(usuarioTienda, 'bloquear');
    await usecases.eliminarEvidencia(evidenciaRepo, blobStorage, 9, '900001', acceso);
    assert.equal(cont.eliminar, 1);
    await assert.rejects(usecases.eliminarEvidencia(evidenciaRepo, blobStorage, 10, '900001', acceso), { status: 403 });
    assert.equal(cont.eliminar, 1);
  });

  it('analista opera sobre cualquier tienda sin registro', async () => {
    const { evidenciaRepo, blobStorage, acceso, cont, eventos } = armar(analista, 'bloquear');
    await usecases.descargarEvidencia(evidenciaRepo, blobStorage, 7, acceso);
    await usecases.eliminarEvidencia(evidenciaRepo, blobStorage, 8, '555', acceso);
    assert.equal(cont.descargar, 1);
    assert.equal(cont.eliminar, 1);
    assert.equal(eventos.length, 0);
  });
});
