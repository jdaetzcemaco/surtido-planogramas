// H5: el cliente de OpenAI declara timeout y reintentos (bajo el corte de 230 s de App Service).
process.env.OPENIA_TOKEN = 'sk-prueba';

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const { obtenerCliente, completarConArchivo } = require('../../src/agents/openaiClient');

describe('openaiClient (H5)', () => {
  it('el cliente se crea con timeout 60 s y 1 reintento', () => {
    const cliente = obtenerCliente();
    assert.equal(cliente.timeout, 60_000);
    assert.equal(cliente.maxRetries, 1);
  });

  it('completarConArchivo pasa timeout 200 s y sin reintentos por request', async (t) => {
    const create = t.mock.method(obtenerCliente().chat.completions, 'create', async () => ({
      choices: [{ message: { content: '{"ok":true}' } }],
    }));
    const salida = await completarConArchivo({
      instrucciones: 'i', texto: 't', archivoBase64: 'AA', nombreArchivo: 'a.pdf', mimeType: 'application/pdf',
      jsonSchema: { name: 'x', schema: {} }, modelo: 'gpt-4o-mini',
    });
    assert.deepEqual(salida, { ok: true });
    assert.deepEqual(create.mock.calls[0].arguments[1], { timeout: 200_000, maxRetries: 0 });
  });
});
