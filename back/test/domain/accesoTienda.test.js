// C-04, C-14, C-16: puerto de acceso por tienda — falla cerrado y registra sin datos personales.
const test = require('node:test');
const assert = require('node:assert/strict');
const { exigirTiendaDelUsuario, tiendasVisibles, eventoFueraDeTienda } = require('../../src/domain/compartido/accesoTienda');

const crearError = () => Object.assign(new Error('no encontrada'), { status: 404 });
const usuario = { numeroEmpleado: '900001', permisos: ['PLA009'], tiendas: [{ cod_tienda: 'T001' }] };
const contexto = { metodo: 'GET', ruta: '/api/v1/tiendas/:tiendaId/implementacion' };

function acceso(modo, extra = {}) {
  const eventos = [];
  return { eventos, usuario, contexto, filtro: { modo, registrar: (e) => eventos.push(e) }, ...extra };
}

test('sin acceso, sin filtro, modo distinto de observar o sin usuario: lanza el error inyectado', () => {
  assert.throws(() => exigirTiendaDelUsuario(undefined, 'T002', crearError), /no encontrada/);
  assert.throws(() => exigirTiendaDelUsuario({ usuario }, 'T002', crearError), /no encontrada/);
  assert.throws(() => exigirTiendaDelUsuario(acceso('Observar'), 'T002', crearError), /no encontrada/);
  assert.throws(() => exigirTiendaDelUsuario(acceso(null), 'T002', crearError), /no encontrada/);
  assert.throws(() => exigirTiendaDelUsuario({ filtro: { modo: 'observar' } }, 'T002', crearError), /no encontrada/);
});

test('observar deja pasar y registra una vez con el código pedido normalizado', () => {
  const a = acceso('observar');
  exigirTiendaDelUsuario(a, ' t002 ', crearError);
  assert.equal(a.eventos.length, 1);
  assert.equal(a.eventos[0].codTiendaPedida, 'T002');
  assert.equal(a.eventos[0].numeroEmpleado, '900001');
  assert.deepEqual(a.eventos[0].tiendasUsuario, ['T001']);
});

test('bloquear lanza y también registra', () => {
  const a = acceso('bloquear');
  assert.throws(() => exigirTiendaDelUsuario(a, 'T002', crearError), /no encontrada/);
  assert.equal(a.eventos.length, 1);
  assert.equal(a.eventos[0].modo, 'bloquear');
});

test('tienda propia y regla A no registran (C-16)', () => {
  const propia = acceso('bloquear');
  exigirTiendaDelUsuario(propia, 'T001', crearError);
  const analista = acceso('bloquear', { usuario: { numeroEmpleado: '1', permisos: ['PLA001', 'PLA002', 'PLA003', 'PLA004', 'PLA005', 'PLA006', 'PLA007', 'PLA008'], tiendas: [] } });
  exigirTiendaDelUsuario(analista, 'T002', crearError);
  assert.equal(propia.eventos.length + analista.eventos.length, 0);
});

test('un registrar que lanza no cambia el resultado', () => {
  const lanza = (modo) => ({ usuario, contexto, filtro: { modo, registrar: () => { throw new Error('boom'); } } });
  assert.doesNotThrow(() => exigirTiendaDelUsuario(lanza('observar'), 'T002', crearError));
  assert.throws(() => exigirTiendaDelUsuario(lanza('bloquear'), 'T002', crearError), /no encontrada/);
});

test('el evento no lleva nombre, correo ni saltos de línea (C-14)', () => {
  const u = {
    numeroEmpleado: '900001', nombre: 'NOMBRE SECRETO', correo: 'x@y', permisos: ['PLA009'],
    tiendas: [{ cod_tienda: 'T001\nFALSO', nombre: 'TIENDA X' }],
  };
  const evento = eventoFueraDeTienda({ usuario: u, contexto, filtro: { modo: 'observar' } }, 'T002');
  const texto = JSON.stringify(evento);
  for (const marcador of ['NOMBRE SECRETO', 'x@y', 'TIENDA X', '\\n']) assert.ok(!texto.includes(marcador), marcador);
  assert.ok(!evento.tiendasUsuario.join(',').includes('\n'));
});

test('tiendasVisibles: observar devuelve todo; bloquear o sin acceso filtra', () => {
  const tiendas = [{ codigo: 'T001' }, { codigo: 'T002' }];
  assert.deepEqual(tiendasVisibles(acceso('observar'), tiendas), tiendas);
  assert.deepEqual(tiendasVisibles(acceso('bloquear'), tiendas), [{ codigo: 'T001' }]);
  assert.deepEqual(tiendasVisibles(undefined, tiendas), []);
});

// ─── exigirAlgunaTiendaDelUsuario (SIP-08) ───────────────────────────────────
const { exigirAlgunaTiendaDelUsuario } = require('../../src/domain/compartido/accesoTienda');

test('exigirAlgunaTiendaDelUsuario: lista vacía en bloquear lanza y registra codTiendaPedida vacío', () => {
  const a = acceso('bloquear');
  assert.throws(() => exigirAlgunaTiendaDelUsuario(a, [], crearError), /no encontrada/);
  assert.equal(a.eventos.length, 1);
  assert.equal(a.eventos[0].codTiendaPedida, '');
  assert.throws(() => exigirAlgunaTiendaDelUsuario(acceso('bloquear'), null, crearError), /no encontrada/);
});

test('exigirAlgunaTiendaDelUsuario: pasa si alguna es propia y no registra', () => {
  const a = acceso('bloquear');
  exigirAlgunaTiendaDelUsuario(a, ['T009', 'T001'], crearError);
  assert.equal(a.eventos.length, 0);
});

test('exigirAlgunaTiendaDelUsuario: ajenas registran el primer código ascendente', () => {
  const a = acceso('bloquear');
  assert.throws(() => exigirAlgunaTiendaDelUsuario(a, ['T007', 'T005'], crearError), /no encontrada/);
  assert.equal(a.eventos[0].codTiendaPedida, 'T005');
});

test('exigirAlgunaTiendaDelUsuario: registrar que lanza no rompe en observar; claves exactas del evento', () => {
  const eventos = [];
  const a = { usuario, contexto, filtro: { modo: 'observar', registrar: (e) => { eventos.push(e); throw new Error('boom'); } } };
  assert.doesNotThrow(() => exigirAlgunaTiendaDelUsuario(a, ['T002'], crearError));
  assert.deepEqual(Object.keys(eventos[0]).sort(),
    ['codTiendaPedida', 'metodo', 'modo', 'numeroEmpleado', 'ruta', 'tiendasUsuario']);
});

test('exigirAlgunaTiendaDelUsuario: modo distinto de observar exacto lanza', () => {
  for (const modo of ['OBSERVAR', undefined, '']) {
    assert.throws(() => exigirAlgunaTiendaDelUsuario(acceso(modo), ['T002'], crearError), /no encontrada/);
  }
});
