// H3b: servicio de sesiones del navegador con repositorio falso, cifrador real y reloj controlado.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const { crearServicioSesion, hashId } = require('../../src/application/auth/sesionNavegador.service');
const { crearCifrador, crearCifradorDesdeConfig } = require('../../src/infrastructure/seguridad/cifradorSesion');

function repoFalso() {
  const filas = new Map();
  const toques = [];
  return {
    filas, toques,
    async crear(s) { filas.set(s.idHash, { ...s }); },
    async obtener(h) { return filas.has(h) ? { ...filas.get(h) } : null; },
    async tocar(h, ahora) { toques.push(ahora); if (filas.has(h)) filas.get(h).ultimoUso = ahora; },
    async eliminar(h) { filas.delete(h); },
    async eliminarVencidas() {},
  };
}

function armar({ cifrador = crearCifrador(crypto.randomBytes(32)) } = {}) {
  let t = Date.parse('2026-12-21T12:00:00Z');
  const reloj = { avanzar: (min) => { t += min * 60_000; } };
  const repo = repoFalso();
  const s = crearServicioSesion({ repo, cifrador, ahora: () => new Date(t), inactividadMin: 30, maximaHoras: 10, registrar: () => {} });
  return { s, repo, reloj };
}

test('abrir guarda solo el hash del id y el token cifrado; resolver lo devuelve', async () => {
  const { s, repo } = armar();
  const id = await s.abrir('jwt.de.prueba', '900001');
  const fila = repo.filas.get(hashId(id));
  assert.ok(fila);
  assert.ok(!fila.tokenCifrado.includes('jwt.de.prueba'));
  assert.deepEqual(await s.resolver(id), { token: 'jwt.de.prueba', idHash: hashId(id) });
});

test('inactividad de 30 min: la sesión vence y la fila se borra', async () => {
  const { s, repo, reloj } = armar();
  const id = await s.abrir('t', '1');
  reloj.avanzar(29);
  assert.ok(await s.resolver(id));
  reloj.avanzar(29); // el uso anterior renovó la inactividad
  assert.ok(await s.resolver(id));
  reloj.avanzar(30);
  assert.equal(await s.resolver(id), null);
  assert.equal(repo.filas.size, 0);
});

test('tope absoluto de 10 h aunque haya uso continuo', async () => {
  const { s, reloj } = armar();
  const id = await s.abrir('t', '1');
  for (let i = 0; i < 39; i += 1) { reloj.avanzar(15); assert.ok(await s.resolver(id), `vuelta ${i}`); }
  reloj.avanzar(15); // 600 min
  assert.equal(await s.resolver(id), null);
});

test('el uso se registra como mucho una vez por minuto', async () => {
  const { s, repo, reloj } = armar();
  const id = await s.abrir('t', '1');
  await s.resolver(id);
  await s.resolver(id);
  assert.equal(repo.toques.length, 0);
  reloj.avanzar(1);
  await s.resolver(id);
  await s.resolver(id);
  assert.equal(repo.toques.length, 1);
});

test('cerrar borra la fila y devuelve el token; otra llave no descifra', async () => {
  const { s, repo } = armar();
  const id = await s.abrir('t-1', '1');
  assert.equal(await s.cerrar(id), 't-1');
  assert.equal(repo.filas.size, 0);
  assert.equal(await s.resolver(id), null);

  const otra = crearCifrador(crypto.randomBytes(32));
  const valor = crearCifrador(crypto.randomBytes(32)).cifrar('x');
  assert.equal(otra.descifrar(valor), null);
  assert.equal(otra.descifrar('basura'), null);
});

test('sin cifrador: abrir responde 503 y resolver null', async () => {
  const { s } = armar({ cifrador: null });
  const err = await s.abrir('t', '1').then(() => null, (e) => e);
  assert.equal(err.status, 503);
  assert.equal(await s.resolver('x'), null);
});

test('crearCifradorDesdeConfig: production sin llave → sin cifrador; otros → memoria; largo inválido', () => {
  assert.equal(crearCifradorDesdeConfig('', 'production').origen, 'ausente');
  assert.equal(crearCifradorDesdeConfig('', 'production').cifrador, null);
  assert.equal(crearCifradorDesdeConfig(undefined, 'development').origen, 'memoria');
  assert.equal(crearCifradorDesdeConfig(Buffer.alloc(16).toString('base64'), 'production').origen, 'invalida');
  const ok = crearCifradorDesdeConfig(crypto.randomBytes(32).toString('base64'), 'production');
  assert.equal(ok.origen, 'configurada');
  assert.equal(ok.cifrador.descifrar(ok.cifrador.cifrar('hola')), 'hola');
});
