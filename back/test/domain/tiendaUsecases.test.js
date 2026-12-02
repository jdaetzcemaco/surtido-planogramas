// SIP-05/06/07 (T9): GET /tiendas filtrado y planogramas de la tienda con la regla por tienda.
const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const { listarTiendas, obtenerPlanogramasDeTienda } = require('../../src/domain/tienda/tienda.usecases');

const rangoPla = (n) => Array.from({ length: n }, (_, i) => `PLA${String(i + 1).padStart(3, '0')}`);
const usuarioI = { numeroEmpleado: '900001', permisos: ['PLA009', 'PLA010'], tiendas: [{ cod_tienda: 'T001' }] };
const sinTiendas = { ...usuarioI, tiendas: [] };
const analista = { numeroEmpleado: '1', permisos: rangoPla(10), tiendas: [] };

const T1 = { id: 11, codigo: 'T001', nombre: 'Propia' };
const T2 = { id: 12, codigo: 'T002', nombre: 'Ajena' };

function armar(t, usuario, modo) {
  const eventos = [];
  const repo = {
    listar: t.mock.fn(async () => [T1, T2]),
    listarDisponiblesParaVersionEspecial: t.mock.fn(async () => [T1, T2]),
    buscarPorId: t.mock.fn(async (id) => ({ 11: T1, 12: T2 })[id] ?? null),
    listarPlanogramasPublicados: t.mock.fn(async () => [{ id: 1 }]),
  };
  const acceso = {
    usuario, filtro: { modo, registrar: (e) => eventos.push(e) },
    contexto: { metodo: 'GET', ruta: '/api/v1/tiendas/:tiendaId/planogramas' },
  };
  return { repo, acceso, eventos };
}

describe('listarTiendas con filtro por tienda', () => {
  it('regla I en bloquear: solo sus tiendas, en ambas ramas y sin registrar', async (t) => {
    const { repo, acceso, eventos } = armar(t, usuarioI, 'bloquear');
    assert.deepEqual(await listarTiendas(repo, { estado: 'todos' }, acceso), [T1]);
    assert.deepEqual(await listarTiendas(repo, { sinVersionEspecial: true, planogramaId: 1, versionBaseId: 2 }, acceso), [T1]);
    assert.equal(eventos.length, 0);
  });

  it('regla I sin tiendas devuelve []', async (t) => {
    const { repo, acceso } = armar(t, sinTiendas, 'bloquear');
    assert.deepEqual(await listarTiendas(repo, {}, acceso), []);
  });

  it('analista ve todas', async (t) => {
    const { repo, acceso } = armar(t, analista, 'bloquear');
    assert.deepEqual(await listarTiendas(repo, {}, acceso), [T1, T2]);
  });

  it('observar ve todas sin registrar; sin acceso falla cerrado (ninguna)', async (t) => {
    const o = armar(t, usuarioI, 'observar');
    assert.deepEqual(await listarTiendas(o.repo, {}, o.acceso), [T1, T2]);
    assert.equal(o.eventos.length, 0);
    assert.deepEqual(await listarTiendas(o.repo, {}, undefined), []);
  });
});

describe('obtenerPlanogramasDeTienda con filtro por tienda', () => {
  const inexistente = async (repo, acceso) => {
    try { await obtenerPlanogramasDeTienda(repo, 99, {}, acceso); } catch (e) { return e; }
    return null;
  };

  it('tienda ajena en bloquear: mismo error que inexistente, sin leer planogramas, 1 registro', async (t) => {
    const { repo, acceso, eventos } = armar(t, usuarioI, 'bloquear');
    const esperado = await inexistente(repo, acceso);
    await assert.rejects(obtenerPlanogramasDeTienda(repo, 12, {}, acceso), (e) => {
      assert.equal(e.status, 404);
      assert.equal(e.code, esperado.code);
      assert.equal(e.message, 'Tienda 12 no encontrada');
      return true;
    });
    assert.equal(repo.listarPlanogramasPublicados.mock.callCount(), 0);
    assert.equal(eventos.length, 1);
  });

  it('observar: resultado normal y 1 registro', async (t) => {
    const { repo, acceso, eventos } = armar(t, usuarioI, 'observar');
    const r = await obtenerPlanogramasDeTienda(repo, 12, {}, acceso);
    assert.equal(r.tienda.codigo, 'T002');
    assert.equal(eventos.length, 1);
  });

  it('inexistente no registra; propia da resultado normal sin registro', async (t) => {
    const { repo, acceso, eventos } = armar(t, usuarioI, 'bloquear');
    await assert.rejects(obtenerPlanogramasDeTienda(repo, 99, {}, acceso), { status: 404 });
    const r = await obtenerPlanogramasDeTienda(repo, 11, {}, acceso);
    assert.equal(r.tienda.codigo, 'T001');
    assert.equal(eventos.length, 0);
  });
});
