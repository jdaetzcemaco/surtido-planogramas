// C-11, C-13, C-14, C-15: el adaptador nunca rompe la petición, envía deltas y no filtra datos personales.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearFiltroTienda } = require('../../src/infrastructure/accesoTienda/filtroTienda');

const MIN = 60 * 1000;
const evento = (extra = {}) => ({
  numeroEmpleado: '900001', codTiendaPedida: 'T002', tiendasUsuario: ['T001'],
  metodo: 'GET', ruta: '/api/v1/tiendas/:tiendaId/implementacion', ...extra,
});

function armar({ repo, inicio = '2026-12-01T10:00:00Z', ...resto } = {}) {
  const reloj = { t: new Date(inicio).getTime() };
  const escrituras = [];
  const avisos = [];
  const repoFalso = repo ?? { registrar: async (fila) => { escrituras.push(fila); } };
  const filtro = crearFiltroTienda({
    modo: 'observar', repo: repoFalso, ahora: () => new Date(reloj.t), log: { warn: (...a) => avisos.push(a) }, ...resto,
  });
  return { filtro, reloj, escrituras, avisos };
}

test('un repo que rechaza o que lanza no escapa de registrar ni deja promesas sin atrapar', async () => {
  const rechazos = [];
  const alRechazo = (e) => rechazos.push(e);
  process.on('unhandledRejection', alRechazo);
  try {
    const a = armar({ repo: { registrar: () => Promise.reject(new Error('rechazo-sql')) } });
    assert.doesNotThrow(() => a.filtro.registrar(evento()));
    const b = armar({ repo: { registrar: () => { throw new Error('lanza-sql'); } } });
    assert.doesNotThrow(() => b.filtro.registrar(evento()));
    await new Promise((r) => setImmediate(r));
    assert.equal(rechazos.length, 0);
    const textoA = JSON.stringify(a.avisos);
    assert.ok(textoA.includes('rechazo-sql'));
    assert.ok(JSON.stringify(b.avisos).includes('lanza-sql'));
    assert.ok(!textoA.includes('stack'));
    assert.ok(a.avisos.flat().every((x) => typeof x === 'string'));
  } finally {
    process.off('unhandledRejection', alRechazo);
  }
});

test('envía deltas: 3 accesos en el minuto 0 → 1 escritura; 4 más tras 5 min → incremento 6', () => {
  const { filtro, reloj, escrituras } = armar();
  for (let i = 0; i < 3; i++) filtro.registrar(evento());
  assert.deepEqual(escrituras.map((e) => e.incremento), [1]);
  for (let i = 0; i < 3; i++) filtro.registrar(evento());
  reloj.t += 5 * MIN;
  filtro.registrar(evento());
  assert.deepEqual(escrituras.map((e) => e.incremento), [1, 6]);
  assert.equal(escrituras.reduce((s, e) => s + e.incremento, 0), 7);
  assert.equal(escrituras[1].modo, 'observar');
});

test('cambio de día: nueva escritura con incremento 1', () => {
  const { filtro, reloj, escrituras } = armar({ inicio: '2026-12-01T23:59:00Z' });
  filtro.registrar(evento());
  reloj.t += 2 * MIN;
  filtro.registrar(evento());
  assert.deepEqual(escrituras.map((e) => [e.fecha, e.incremento]), [['2026-12-01', 1], ['2026-12-02', 1]]);
});

test('el caché no pasa de 5 000 claves', () => {
  const { filtro } = armar();
  for (let i = 0; i < 5001; i++) filtro.registrar(evento({ numeroEmpleado: String(i) }));
  assert.ok(filtro._tamanoCache() <= 5000);
});

test('1 000 accesos con la misma clave escriben siempre la misma clave', () => {
  const { filtro, reloj, escrituras } = armar();
  for (let i = 0; i < 1000; i++) { reloj.t += 10 * 1000; filtro.registrar(evento()); }
  assert.ok(escrituras.length > 1);
  const claves = new Set(escrituras.map((e) => [e.numeroEmpleado, e.codTiendaPedida, e.ruta, e.metodo, e.fecha].join('|')));
  assert.equal(claves.size, 1);
  // Deltas, nunca totales: lo volcado nunca supera los accesos reales (el resto queda pendiente).
  const volcado = escrituras.reduce((s, e) => s + e.incremento, 0);
  assert.ok(volcado <= 1000 && volcado >= 960);
});

test('sin nombres ni correo en el log ni en los argumentos del repo; tiendasUsuario truncado en código completo', () => {
  const { filtro, escrituras, avisos } = armar();
  const codigos = Array.from({ length: 200 }, (_, i) => `TIENDA-LARGA-${i}`);
  filtro.registrar({ ...evento({ tiendasUsuario: codigos }), nombre: 'NOMBRE SECRETO', correo: 'x@y' });
  const texto = JSON.stringify([escrituras, avisos]);
  assert.ok(!texto.includes('NOMBRE SECRETO') && !texto.includes('x@y'));
  const u = escrituras[0].tiendasUsuario;
  assert.ok(u.length <= 500);
  assert.ok(codigos.includes(u.split(',').pop()));
});

test('truncado y sin saltos de línea en los campos de texto', () => {
  const { filtro, escrituras } = armar();
  filtro.registrar(evento({ numeroEmpleado: 'a'.repeat(80), codTiendaPedida: 'b\nc'.repeat(30), ruta: '/x'.repeat(100), metodo: 'GETTTTTTTTTTTT' }));
  const f = escrituras[0];
  assert.ok(f.numeroEmpleado.length <= 50 && f.codTiendaPedida.length <= 20 && f.ruta.length <= 150 && f.metodo.length <= 10);
  assert.ok(!/[\r\n]/.test(JSON.stringify(f).replace(/\\n/g, '\n').replace(/\\r/g, '\r')));
});
