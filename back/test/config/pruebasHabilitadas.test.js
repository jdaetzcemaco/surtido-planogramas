const test   = require('node:test');
const assert = require('node:assert/strict');
const { pruebasMontables } = require('../../src/config/pruebasHabilitadas');

test('pruebasMontables: solo test/development con habilitadas=true y sin variables inválidas', () => {
  const entornos = ['production', null, '', 'PRODUCTION', 'prod', 'test', 'development'];
  let verdaderas = 0;
  for (const NODE_ENV of entornos) {
    for (const habilitadas of [true, false]) {
      for (const variablesInvalidas of [[], ['FILTRO_TIENDA']]) {
        const r = pruebasMontables({ NODE_ENV, pruebas: { habilitadas }, variablesInvalidas });
        const esperado = ['test', 'development'].includes(NODE_ENV) && habilitadas && variablesInvalidas.length === 0;
        assert.equal(r, esperado, JSON.stringify({ NODE_ENV, habilitadas, variablesInvalidas }));
        if (r) verdaderas += 1;
      }
    }
  }
  assert.equal(verdaderas, 2);
});

test('pruebasMontables: habilitadas como string "true" o env incompleto → false', () => {
  assert.equal(pruebasMontables({ NODE_ENV: 'test', pruebas: { habilitadas: 'true' }, variablesInvalidas: [] }), false);
  assert.equal(pruebasMontables({ NODE_ENV: 'test', pruebas: { habilitadas: true } }), false);
  assert.equal(pruebasMontables(undefined), false);
});
