// H3b: registro de trabajos asíncronos — dueño, tope por usuario, vencimiento y purga.
const test = require('node:test');
const assert = require('node:assert/strict');
const { crearRegistroTrabajos } = require('../../src/application/compartido/trabajosAsincronos');

function armar(opciones = {}) {
  let t = 0;
  const r = crearRegistroTrabajos({ ahora: () => t, ...opciones });
  return { r, avanzar: (ms) => { t += ms; } };
}

test('solo el dueño ve el trabajo; listo con resultado', () => {
  const { r } = armar();
  const id = r.crear('1');
  assert.equal(r.obtener(id, '2'), null);
  assert.equal(r.obtener(id, '1').estado, 'en_curso');
  r.completar(id, { ok: true });
  assert.deepEqual(r.obtener(id, '1').resultado, { ok: true });
});

test('tope de trabajos en curso por usuario → 429; otro usuario no se ve afectado', () => {
  const { r } = armar({ maxActivosPorUsuario: 2 });
  const a = r.crear('1');
  r.crear('1');
  assert.throws(() => r.crear('1'), (e) => e.status === 429);
  assert.ok(r.crear('2'));
  r.completar(a, {});
  assert.ok(r.crear('1'));
});

test('en curso por más del límite → error 504; terminados se purgan tras la vigencia', () => {
  const { r, avanzar } = armar({ limiteEnCursoMs: 1000, vigenciaMs: 5000 });
  const id = r.crear('1');
  avanzar(1001);
  const t = r.obtener(id, '1');
  assert.equal(t.estado, 'error');
  assert.equal(t.error.status, 504);
  r.completar(id, { tarde: true }); // un resultado tardío no pisa el vencido
  assert.equal(r.obtener(id, '1').estado, 'error');
  avanzar(5001);
  assert.equal(r.obtener(id, '1'), null);
  assert.equal(r.tamano(), 0);
});
