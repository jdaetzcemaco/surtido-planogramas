// H4 (T2, A-10): un error de Azure Blob queda en `cause` y no llega al cuerpo HTTP.
process.env.NODE_ENV = 'test';
process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.AZURE_STORAGE_CONNECTION_STRING =
  'DefaultEndpointsProtocol=https;AccountName=cuentaprueba;AccountKey=QUJD;EndpointSuffix=core.windows.net';

const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');
const { BlobServiceClient } = require('@azure/storage-blob');

const blobClient   = require('../../src/infrastructure/storage/blobClient');
const errorHandler = require('../../src/infrastructure/http/middlewares/errorHandler');

function respuestaDe(err) {
  const r = { headersSent: false, status(s) { this.codigo = s; return this; }, json(c) { this.cuerpo = c; } };
  errorHandler(err, { method: 'POST', baseUrl: '/api/v1', path: '/x' }, r, () => {});
  return { status: r.codigo, cuerpo: r.cuerpo };
}

describe('blobClient (H4)', () => {
  it('A-10 subir: el error de Azure → 503 sin details y sin el nombre de la cuenta', async (t) => {
    const causa = new Error('cuentaprueba.blob.core.windows.net no responde');
    t.mock.method(BlobServiceClient.prototype, 'getContainerClient', () => { throw causa; });
    t.mock.method(console, 'error', () => {});

    const err = await blobClient.subir({ container: 'c', blobPath: 'p', buffer: Buffer.from('x'), contentType: 'text/plain' })
      .then(() => null, (e) => e);
    assert.equal(err.status, 503);
    assert.equal(err.code, 'SERVICE_UNAVAILABLE');
    assert.equal(err.details, undefined);
    assert.equal(err.cause, causa);

    const { status, cuerpo } = respuestaDe(err);
    assert.equal(status, 503);
    assert.deepEqual(Object.keys(cuerpo.error), ['code', 'message']);
    assert.ok(!JSON.stringify(cuerpo).includes('cuentaprueba'));
  });
});
