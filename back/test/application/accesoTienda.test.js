const test = require('node:test');
const assert = require('node:assert/strict');
const { accesoTiendaDe } = require('../../src/application/compartido/accesoTienda');

const filtro = { modo: 'observar', registrar() {} };

test('la ruta es la plantilla y nunca la URL real ni la query (AB-21)', () => {
  const req = {
    method: 'GET', usuario: { numeroEmpleado: '1' }, baseUrl: '/api/v1/tiendas',
    route: { path: '/:tiendaId/implementacion' }, originalUrl: '/api/v1/tiendas/12/implementacion?token=abc',
  };
  const acceso = accesoTiendaDe(req, filtro);
  assert.equal(acceso.contexto.ruta, '/api/v1/tiendas/:tiendaId/implementacion');
  assert.equal(acceso.contexto.metodo, 'GET');
  assert.equal(acceso.usuario, req.usuario);
  assert.equal(acceso.filtro, filtro);
  assert.ok(!JSON.stringify(acceso.contexto).includes('token'));
});

test('ruta de evidencias', () => {
  const req = { method: 'DELETE', usuario: {}, baseUrl: '/api/v1/evidencias', route: { path: '/:id/descargar' } };
  assert.equal(accesoTiendaDe(req, filtro).contexto.ruta, '/api/v1/evidencias/:id/descargar');
});

test('la ruta va en minúsculas: las variantes de mayúsculas no crean claves nuevas (M-1)', () => {
  const req = { method: 'GET', usuario: {}, baseUrl: '/API/V1/TiEnDaS', route: { path: '/:tiendaId/implementacion' } };
  assert.equal(accesoTiendaDe(req, filtro).contexto.ruta, '/api/v1/tiendas/:tiendaId/implementacion');
});
