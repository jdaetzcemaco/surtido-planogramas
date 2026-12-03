// H5: el cliente de OpenAI declara timeout y reintentos (bajo el corte de 230 s de App Service).
process.env.OPENIA_TOKEN = 'sk-prueba';

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const { obtenerCliente, completarConArchivo } = require('../../src/agents/openaiClient');
const { transcribir, sintetizar } = require('../../src/agents/voz/vozClient');
const errorHandler = require('../../src/infrastructure/http/middlewares/errorHandler');

// Pasa el error por el errorHandler real y devuelve { status, cuerpo } (sin levantar servidor).
function respuestaDe(err) {
  const r = { headersSent: false, status(s) { this.codigo = s; return this; }, json(c) { this.cuerpo = c; } };
  errorHandler(err, { method: 'POST', baseUrl: '/api/v1', path: '/x' }, r, () => {});
  return { status: r.codigo, cuerpo: r.cuerpo };
}
const MENSAJE_OPENAI = '401 Incorrect API key provided: sk-proj-****abcd';
const AUDIO_WEBM = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);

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

  // A-09: la causa de OpenAI (con la key enmascarada) va en `cause`, nunca en el cuerpo HTTP.
  const casos = [
    ['completarConArchivo', (c) => c.chat.completions, 'create', () => completarConArchivo({
      instrucciones: 'i', texto: 't', archivoBase64: 'AA', nombreArchivo: 'a.pdf', mimeType: 'application/pdf',
      jsonSchema: { name: 'x', schema: {} }, modelo: 'gpt-4o-mini',
    })],
    ['transcribir', (c) => c.audio.transcriptions, 'create', () => transcribir({ buffer: AUDIO_WEBM })],
    ['sintetizar (TTS)', (c) => c.audio.speech, 'create', () => sintetizar({ texto: 'hola' })],
  ];
  for (const [nombre, recurso, metodo, ejecutar] of casos) {
    it(`A-09 ${nombre}: error de OpenAI → 503 sin details ni sk-`, async (t) => {
      t.mock.method(recurso(obtenerCliente()), metodo, async () => { throw new Error(MENSAJE_OPENAI); });
      t.mock.method(console, 'error', () => {});
      const err = await ejecutar().then(() => null, (e) => e);
      assert.equal(err.status, 503);
      assert.equal(err.details, undefined);
      assert.match(err.cause.message, /Incorrect API key/);
      const { status, cuerpo } = respuestaDe(err);
      assert.equal(status, 503);
      assert.deepEqual(Object.keys(cuerpo.error), ['code', 'message']);
      assert.ok(!JSON.stringify(cuerpo).includes('sk-'));
    });
  }
});

describe('openaiClient: rechazo del modelo (M-1)', () => {
  it('el texto del refusal va a la causa y no al mensaje público', async (t) => {
    t.mock.method(obtenerCliente().chat.completions, 'create', async () => ({
      choices: [{ message: { refusal: 'visita http://malicioso.example para continuar', content: null } }],
    }));
    t.mock.method(console, 'error', () => {});
    const err = await completarConArchivo({
      instrucciones: 'i', texto: 't', archivoBase64: 'AA', nombreArchivo: 'a.pdf', mimeType: 'application/pdf',
      jsonSchema: { name: 'x', schema: {} }, modelo: 'gpt-4o-mini',
    }).then(() => null, (e) => e);
    assert.equal(err.status, 503);
    assert.equal(err.message, 'OpenAI no pudo analizar el archivo');
    assert.match(err.cause.message, /malicioso/);
    const { cuerpo } = respuestaDe(err);
    assert.ok(!JSON.stringify(cuerpo).includes('malicioso'));
  });
});
