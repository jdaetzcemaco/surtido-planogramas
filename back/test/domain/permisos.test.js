const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../../src/domain/compartido/permisos');

const con = (...permisos) => ({ permisos });
const rango = (desde, hasta) => Array.from({ length: hasta - desde + 1 }, (_, i) => `PLA${String(desde + i).padStart(3, '0')}`);

// ─── Regla por tienda (SIP-05/06/07) ─────────────────────────────────────────
const usuarioI = (tiendas) => ({ permisos: ['PLA009'], tiendas });

test('puedeOperarTienda: analista siempre, con o sin tiendas', () => {
  assert.equal(P.puedeOperarTienda({ permisos: rango(1, 8) }, 'T002'), true);
  assert.equal(P.puedeOperarTienda({ permisos: [...rango(1, 8), 'PLA009'], tiendas: [] }, 'T002'), true);
});

test('puedeOperarTienda: PLA001–PLA007 + PLA009 no es analista y solo opera sus tiendas', () => {
  const u = { permisos: [...rango(1, 7), 'PLA009'], tiendas: [{ cod_tienda: 'T001' }] };
  assert.equal(P.puedeOperarTienda(u, 'T002'), false);
  assert.equal(P.puedeOperarTienda(u, 'T001'), true);
});

test('puedeOperarTienda: tiendas ausentes o con forma inesperada fallan cerrado', () => {
  for (const tiendas of [undefined, null, {}, []]) assert.equal(P.puedeOperarTienda(usuarioI(tiendas), 'T001'), false);
  assert.equal(P.puedeOperarTienda(null, 'T001'), false);
  assert.equal(P.puedeOperarTienda(undefined, 'T001'), false);
});

test('puedeOperarTienda: códigos vacíos nunca coinciden y se normaliza', () => {
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: null }]), ''), false);
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: '' }]), ''), false);
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: null }]), null), false);
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: ' t001 ' }]), 'T001'), true);
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: 1 }]), '1'), true);
  assert.equal(P.puedeOperarTienda(usuarioI([{ cod_tienda: '*' }]), 'T002'), false);
});

test('codigosTiendaDelUsuario y filtrarTiendasDelUsuario', () => {
  assert.deepEqual(P.codigosTiendaDelUsuario(usuarioI([{ cod_tienda: ' t001 ' }, { cod_tienda: null }])), ['T001']);
  assert.deepEqual(P.codigosTiendaDelUsuario(usuarioI(undefined)), []);
  const tiendas = [{ codigo: 'T001' }, { codigo: 'T002' }];
  assert.deepEqual(P.filtrarTiendasDelUsuario(usuarioI([{ cod_tienda: 'T001' }]), tiendas), [{ codigo: 'T001' }]);
  assert.deepEqual(P.filtrarTiendasDelUsuario({ permisos: rango(1, 8) }, tiendas), tiendas);
});

test('constantes congeladas y no vacías', () => {
  for (const c of [P.PERMISOS, P.CODIGOS_PERMISO, P.PERMISOS_ANALISTA, P.PERMISOS_IMPLEMENTADOR, P.PERFILES]) {
    assert.ok(Object.isFrozen(c));
    assert.ok(Object.keys(c).length > 0);
  }
});

test('esAnalista exige todos PLA001–PLA008', () => {
  assert.equal(P.esAnalista(con(...rango(1, 7))), false);
  assert.equal(P.esAnalista(con(...rango(1, 8))), true);
  assert.equal(P.esAnalista({ permisos: rango(1, 10).join(',') }), false);
});

test('null y objeto vacío fallan cerrado', () => {
  for (const u of [null, undefined, {}]) {
    assert.equal(P.esAnalista(u), false);
    assert.equal(P.esImplementador(u), false);
    assert.equal(P.puedeLecturaCompartida(u), false);
    assert.equal(P.tieneAlguno(u, ['PLA001']), false);
    assert.deepEqual(P.capacidades(u), { analista: false, implementador: false });
  }
});

test('tieneAlguno: lista vacía y comparación exacta', () => {
  assert.equal(P.tieneAlguno(con('PLA001'), []), false);
  assert.equal(P.tieneAlguno(con('PLA001'), undefined), false);
  assert.equal(P.tieneAlguno(con('pla001'), ['PLA001']), false);
  assert.equal(P.tieneAlguno(con('PLA001'), ['PLA002', 'PLA001']), true);
});

test('esCodigoPermiso', () => {
  assert.equal(P.esCodigoPermiso('PLA010'), true);
  assert.equal(P.esCodigoPermiso('PLA999'), false);
  assert.equal(P.esCodigoPermiso(undefined), false);
});

test('usuario de tienda: implementador y lectura compartida, no analista', () => {
  const u = con('PLA009', 'PLA010');
  assert.equal(P.esImplementador(u), true);
  assert.equal(P.puedeLecturaCompartida(u), true);
  assert.equal(P.esAnalista(u), false);
  assert.equal(P.esImplementador(con('PLA010')), true);
});

test('capacidades no muta el argumento', () => {
  const u = Object.freeze({ permisos: Object.freeze(rango(1, 10)) });
  assert.deepEqual(P.capacidades(u), { analista: true, implementador: true });
});

test('puedeOperarAlgunaTienda (SIP-08): analista siempre; resto falla cerrado', () => {
  const analista = con(...rango(1, 8));
  assert.equal(P.puedeOperarAlgunaTienda(analista, []), true);
  assert.equal(P.puedeOperarAlgunaTienda(analista, null), true);
  const u = { permisos: ['PLA009'], tiendas: [{ cod_tienda: '0005' }] };
  assert.equal(P.puedeOperarAlgunaTienda(u, []), false);
  assert.equal(P.puedeOperarAlgunaTienda(u, null), false);
  assert.equal(P.puedeOperarAlgunaTienda(u, undefined), false);
  assert.equal(P.puedeOperarAlgunaTienda(u, '0005'), false);
  assert.equal(P.puedeOperarAlgunaTienda(u, ['0009', '0005']), true);
  // La normalización solo quita espacios y pasa a mayúsculas: '5' y '0005' son códigos distintos (falla cerrado).
  assert.equal(P.puedeOperarAlgunaTienda(u, [' 0005 ']), true);
  assert.equal(P.puedeOperarAlgunaTienda(u, ['5']), false);
  assert.equal(P.puedeOperarAlgunaTienda({ permisos: ['PLA009'] }, ['0005']), false);
});
