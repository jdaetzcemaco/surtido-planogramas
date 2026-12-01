const { describe, it } = require('node:test');
const assert           = require('node:assert/strict');

const { schemaSolicitudVision, schemaRespuestaVision } = require('../../src/application/agenteExtractor/extractorVision.schemas');
const { validarQueryEstricta } = require('../../src/application/compartido/validacion');

const foto = (extra = {}) => ({ id: 'f1', label: 'Frente', dataUrl: 'data:image/jpeg;base64,AAAA', ...extra });
const base = (extra = {}) => ({
  store: 'Tienda 1', category: 'Cat', fixture: { name: 'G1', width: 120, levels: 4, depth: 40 },
  photos: [foto()], catalog: [], ...extra,
});
const validar = (payload) => validarQueryEstricta(schemaSolicitudVision, payload);

describe('schemaSolicitudVision', () => {
  it('(a) payload de Visión con specs es válido', () => {
    const cuerpo = base({ catalog: [{ sku: '1', name: 'A', brand: 'B', category: 'C', price: 10, dimensions: '1x1', specs: 'texto' }] });
    assert.doesNotThrow(() => validar(cuerpo));
  });

  it('(b) payload de JC V2 con imagen_url es válido', () => {
    const cuerpo = base({ catalog: [{ sku: '1', name: 'A', price: null, imagen_url: 'https://cdn.test/a b.jpg' }] });
    assert.doesNotThrow(() => validar(cuerpo));
  });

  it('(c) 5 fotos → error', () => {
    assert.throws(() => validar(base({ photos: Array.from({ length: 5 }, (_, i) => foto({ id: `f${i}` })) })));
  });

  it('(d) 401 ítems → error', () => {
    assert.throws(() => validar(base({ catalog: Array.from({ length: 401 }, (_, i) => ({ sku: String(i) })) })));
    assert.doesNotThrow(() => validar(base({ catalog: Array.from({ length: 400 }, (_, i) => ({ sku: String(i) })) })));
  });

  it('(e) dataUrl que no es imagen permitida → error', () => {
    assert.throws(() => validar(base({ photos: [foto({ dataUrl: 'data:image/svg+xml;base64,AAAA' })] })));
  });

  it('(f) dataUrl inválido de 1 MB → mensajes de error cortos, sin eco del valor', () => {
    let error;
    try { validar(base({ photos: [foto({ dataUrl: 'x'.repeat(1_000_000) })] })); } catch (err) { error = err; }
    assert.ok(error, 'debía fallar');
    const mensajes = JSON.stringify(error.details.map((d) => d.message));
    assert.ok(mensajes.length < 2048);
    assert.ok(!mensajes.includes('xxxx'));
  });

  it('(g) clave extra en la raíz → error', () => {
    assert.throws(() => validar(base({ extra: 1 })));
  });

  it('(h) imagen_url con file: o javascript: → error sin eco del valor', () => {
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)']) {
      let error;
      try { validar(base({ catalog: [{ sku: '1', imagen_url: url }] })); } catch (err) { error = err; }
      assert.ok(error, `debía rechazar ${url}`);
      assert.ok(!JSON.stringify(error.details.map((d) => d.message)).includes(url));
    }
  });

  it('(i) photos vacío → error', () => {
    assert.throws(() => validar(base({ photos: [] })));
  });
});

describe('schemaRespuestaVision', () => {
  const item = (alternatives = []) => ({
    sku: 'S1', detectedName: 'X', facings: 2, confidence: 80, moduleId: 'm1', reason: 'r', alternatives,
  });
  const alt = (i) => ({ sku: `A${i}`, name: 'n', confidence: 50 });

  it('(j) descarta raw y claves extra con stripUnknown', () => {
    const { error, value } = schemaRespuestaVision.validate(
      { fixtureSummary: 'ok', rows: [{ name: 'N1', confidence: 90, items: [item()], extra: 1 }], raw: 'texto', otra: true },
      { abortEarly: true, stripUnknown: true },
    );
    assert.equal(error, undefined);
    assert.deepEqual(Object.keys(value).sort(), ['fixtureSummary', 'rows']);
    assert.equal(value.rows[0].extra, undefined);
  });

  it('(k) 4 alternativas es válido', () => {
    const { error } = schemaRespuestaVision.validate(
      { fixtureSummary: '', rows: [{ name: 'N', confidence: 1, items: [item([alt(1), alt(2), alt(3), alt(4)])] }] },
      { stripUnknown: true },
    );
    assert.equal(error, undefined);
  });

  it('rows que no es arreglo → error', () => {
    const { error } = schemaRespuestaVision.validate({ fixtureSummary: '', rows: 'x' }, { stripUnknown: true });
    assert.ok(error);
  });
});
