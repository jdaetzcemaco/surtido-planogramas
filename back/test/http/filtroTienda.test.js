// SIP-05/06/07 (T12): las 8 rutas con filtro por tienda, por HTTP, con CAO/BD/CATI/Blob falsos.
// Un usuario con solo la regla I recibe 404 en tiendas ajenas (bloquear), pasa y registra (observar);
// el analista no se ve afectado.
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { Readable } = require('node:stream');

process.env.CAO_BASE_URL = process.env.CAO_BASE_URL || 'http://cao.test';
process.env.NODE_ENV = 'test'; // obligatoria y exacta: sin ella env.js queda en modo degradado (SIP-13)
process.env.FILTRO_TIENDA = 'bloquear'; // obligatoria: sin ella toda la API respondería 503 (C-22)

const SRC = path.join(__dirname, '../../src');

function reemplazarModulo(relativo, exports) {
  const ruta = require.resolve(path.join(SRC, relativo));
  require.cache[ruta] = { id: ruta, filename: ruta, loaded: true, exports, children: [], paths: [] };
}

const rango = (desde, hasta) => Array.from({ length: hasta - desde + 1 }, (_, i) => `PLA${String(desde + i).padStart(3, '0')}`);
const USUARIOS = Object.freeze({
  tienda: Object.freeze({
    id: '900001', numeroEmpleado: '900001', usuario: '900001', nombre: 'Ana', perfiles: [],
    permisos: ['PLA009', 'PLA010'], tiendas: [{ cod_tienda: 'T001' }],
  }),
  analista: Object.freeze({
    id: '1', numeroEmpleado: '1', usuario: '1', nombre: 'Analista', perfiles: [],
    permisos: rango(1, 10), tiendas: [], // regla A completa (también PLA009/PLA010)
  }),
});

const contadores = { subir: 0, descargar: 0, eliminarBlob: 0, crear: 0, eliminarFila: 0, inventario: 0, sas: 0 };
// SIP-08: versiones (34 y 40 publicadas montadas en T001/T002; 41 borrador) y adjuntos 50/51/52 sobre ellas.
const VERSIONES = {
  34: { id: 34, estado: 'publicado' },
  40: { id: 40, estado: 'publicado' },
  41: { id: 41, estado: 'borrador' },
};
const CODIGOS_VIGENTES = { 34: ['T001'], 40: ['T002'], 41: ['T001'] };
const ADJUNTOS = {
  50: { id: 50, versionId: 40 }, 51: { id: 51, versionId: 34 }, 52: { id: 52, versionId: 41 },
};
const TIENDAS = {
  11: { id: 11, codigo: 'T001', nombre: 'Propia', tipo: 'GRANDE', estado: 'activo' },
  12: { id: 12, codigo: 'T002', nombre: 'Ajena', tipo: 'GRANDE', estado: 'activo' },
};
const EVIDENCIAS = {
  7: { id: 7, tiendaId: 12, tiendaCodigo: 'T002', subidoPor: '900001', blobContainer: 'c', blobPath: 'p7', tipoMime: 'image/png', nombreOriginal: 'a.png' },
  9: { id: 9, tiendaId: 11, tiendaCodigo: 'T001', subidoPor: '900001', blobContainer: 'c', blobPath: 'p9', tipoMime: 'image/png', nombreOriginal: 'b.png', gondolaId: 3 },
};

// El registro es un espía; `modo` se cambia entre casos (el módulo real lo fija env.js al arrancar).
const filtro = { modo: 'bloquear', eventos: [], registrar(evento) { this.eventos.push(evento); } };

function fallaSiSeUsa() { throw new Error('infraestructura no disponible en prueba'); }
const stubInfra = new Proxy(function stub() {}, { get: () => fallaSiSeUsa, apply: fallaSiSeUsa });

reemplazarModulo('infrastructure/cao/caoAuthClient.js', {
  validarToken: async (token) => {
    const u = USUARIOS[token];
    if (!u) { const e = new Error('Sesión inválida'); e.status = 401; e.code = 'UNAUTHORIZED'; throw e; }
    return u;
  },
  mantenerSesionActiva: () => {},
});
reemplazarModulo('infrastructure/db/connection.js', stubInfra);
reemplazarModulo('infrastructure/cati/catiClient.js', stubInfra);
reemplazarModulo('infrastructure/n8n/n8nVisionClient.js', stubInfra);
reemplazarModulo('infrastructure/accesoTienda/filtroTienda.js', filtro);
reemplazarModulo('infrastructure/repositories/tienda.repository.js', {
  listar: async () => Object.values(TIENDAS),
  listarDisponiblesParaVersionEspecial: async () => Object.values(TIENDAS),
  buscarPorId: async (id) => TIENDAS[id] ?? null,
  listarPlanogramasPublicados: async () => [],
});
reemplazarModulo('infrastructure/repositories/implementacion.repository.js', {
  buscarTienda: async (id) => TIENDAS[id] ?? null,
  listarVersionesAsignadas: async () => [{ versionId: 34, planogramaId: 1 }],
  listarSkusActivosPorVersion: async () => [],
  contarAdjuntosPorVersion: async () => new Map(),
  listarGondolasConEvidencias: async () => [],
  listarPosicionesConProducto: async () => [],
});
reemplazarModulo('infrastructure/repositories/skuVersion.repository.js', {
  cargarVersion: async () => ({ gondolas: [], secciones: [], niveles: [], posiciones: [] }),
});
reemplazarModulo('infrastructure/cati/inventarioTienda.js', {
  obtenerInventarioTienda: async () => { contadores.inventario++; return { inventario: new Map(), actualizadoEn: null, desactualizado: false }; },
});
reemplazarModulo('infrastructure/repositories/evidencia.repository.js', {
  listarGondolasDeVersion: async () => [{ id: 3, nombre: 'G1', orden: 1 }],
  gondolaPerteneceAVersion: async () => true,
  listarPorTiendaYVersion: async () => [],
  buscarPorId: async (id) => EVIDENCIAS[id] ?? (id >= 100 ? { id, gondolaId: 3, subidoPor: '900001', createdAt: new Date() } : null),
  crear: async () => { contadores.crear++; return 100; },
  eliminar: async () => { contadores.eliminarFila++; },
});
reemplazarModulo('infrastructure/repositories/version.repository.js', {
  buscarPorId: async (id) => VERSIONES[id] ?? null,
  listarCodigosTiendasVigentes: async (id) => CODIGOS_VIGENTES[id] ?? [],
});
reemplazarModulo('infrastructure/repositories/adjunto.repository.js', {
  listarPorVersion: async () => [],
  buscarPorId: async (id) => (ADJUNTOS[id]
    ? { ...ADJUNTOS[id], blobContainer: 'c', blobPath: `p${id}`, tipoMime: 'image/png', nombreOriginal: 'a.png' }
    : null),
});
reemplazarModulo('infrastructure/storage/blobClient.js', {
  generarUrlDescarga: async () => { contadores.sas++; return { url: 'https://blob/sas', expiraEn: new Date() }; },
  container: 'adjuntos',
  subir: async () => { contadores.subir++; return { url: 'https://blob/x' }; },
  descargar: async () => { contadores.descargar++; return Readable.from([Buffer.from('x')]); },
  eliminar: async () => { contadores.eliminarBlob++; },
});

const app = require('../../src/infrastructure/http/app');

let servidor; let base;
test.before(async () => {
  servidor = http.createServer(app);
  await new Promise((resolve) => servidor.listen(0, resolve));
  base = `http://127.0.0.1:${servidor.address().port}/api/v1`;
});
test.after(async () => {
  servidor.closeAllConnections?.();
  await new Promise((resolve) => servidor.close(resolve));
});

const PNG = Buffer.from('imagen-falsa').toString('base64');
const CUERPO_POST = { gondola_id: 3, nombre_original: 'foto.png', tipo_mime: 'image/png', archivo_base64: PNG };

// [etiqueta, método, ruta con tienda ajena, ruta con tienda propia, estado de la propia, plantilla]
const RUTAS = [
  ['GET /tiendas/:id/planogramas', 'GET', '/tiendas/12/planogramas', '/tiendas/11/planogramas', 200, '/api/v1/tiendas/:tiendaId/planogramas'],
  ['GET /tiendas/:id/implementacion', 'GET', '/tiendas/12/implementacion', '/tiendas/11/implementacion', 200, '/api/v1/tiendas/:tiendaId/implementacion'],
  ['GET /tiendas/:id/implementacion/productos', 'GET', '/tiendas/12/implementacion/productos', '/tiendas/11/implementacion/productos', 200, '/api/v1/tiendas/:tiendaId/implementacion/productos'],
  ['GET /tiendas/:id/versiones/:v/evidencias', 'GET', '/tiendas/12/versiones/34/evidencias', '/tiendas/11/versiones/34/evidencias', 200, '/api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias'],
  ['POST /tiendas/:id/versiones/:v/evidencias', 'POST', '/tiendas/12/versiones/34/evidencias', '/tiendas/11/versiones/34/evidencias', 201, '/api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias'],
  ['GET /evidencias/:id/descargar', 'GET', '/evidencias/7/descargar', '/evidencias/9/descargar', 200, '/api/v1/evidencias/:id/descargar'],
  ['DELETE /evidencias/:id', 'DELETE', '/evidencias/7', '/evidencias/9', 204, '/api/v1/evidencias/:id'],
  ['GET /versiones/:id/adjuntos', 'GET', '/versiones/40/adjuntos', '/versiones/34/adjuntos', 200, '/api/v1/versiones/:id/adjuntos'],
  ['GET /adjuntos/:id/url-descarga', 'GET', '/adjuntos/50/url-descarga', '/adjuntos/51/url-descarga', 200, '/api/v1/adjuntos/:id/url-descarga'],
];

async function llamar(metodo, ruta, token) {
  const opciones = { method: metodo, headers: { Authorization: `Bearer ${token}` } };
  if (metodo === 'POST') {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(CUERPO_POST);
  }
  const res = await fetch(`${base}${ruta}`, opciones);
  const texto = await res.text();
  return { status: res.status, texto };
}

function reiniciar(modo) {
  filtro.modo = modo;
  filtro.eventos.length = 0;
  Object.keys(contadores).forEach((k) => { contadores[k] = 0; });
}

test('bloquear, usuario de tienda: tienda ajena → 404, tienda propia → éxito (C-05, AB-11)', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const [etiqueta, metodo, ajena, propia, esperado] of RUTAS) {
    reiniciar('bloquear');
    const r = await llamar(metodo, ajena, 'tienda');
    assert.equal(r.status, 404, `${etiqueta} ajena`);
    assert.equal(JSON.parse(r.texto).error.code, 'NOT_FOUND', etiqueta);
    assert.equal(filtro.eventos.length, 1, `${etiqueta} registra`);
    assert.equal(contadores.subir + contadores.crear + contadores.descargar + contadores.eliminarFila + contadores.eliminarBlob + contadores.sas, 0, `${etiqueta} sin efectos`);

    reiniciar('bloquear');
    assert.equal((await llamar(metodo, propia, 'tienda')).status, esperado, `${etiqueta} propia`);
    assert.equal(filtro.eventos.length, 0, `${etiqueta} propia sin registro`);
  }
});

test('bloquear: POST a la tienda ajena no sube blob (contador 0) y GET /tiendas devuelve solo la propia', async () => {
  reiniciar('bloquear');
  assert.equal((await llamar('POST', '/tiendas/12/versiones/34/evidencias', 'tienda')).status, 404);
  assert.equal(contadores.subir, 0);

  reiniciar('bloquear');
  const r = await llamar('GET', '/tiendas', 'tienda');
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.texto).map((x) => x.codigo), ['T001']);
  assert.equal(filtro.eventos.length, 0);
});

test('observar: responde como hoy y registra una vez por petición con la ruta plantilla', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const [etiqueta, metodo, ajena, , , plantilla] of RUTAS) {
    reiniciar('observar');
    const r = await llamar(metodo, ajena, 'tienda');
    assert.ok([200, 201, 204].includes(r.status), `${etiqueta}: ${r.status}`);
    assert.equal(filtro.eventos.length, 1, etiqueta);
    assert.equal(filtro.eventos[0].ruta, plantilla, etiqueta);
    assert.equal(filtro.eventos[0].codTiendaPedida, 'T002');
    assert.equal(filtro.eventos[0].numeroEmpleado, '900001');
  }
  reiniciar('observar');
  const lista = JSON.parse((await llamar('GET', '/tiendas', 'tienda')).texto);
  assert.equal(lista.length, 2);
  assert.equal(filtro.eventos.length, 0);
});

test('analista: todo pasa y no se registra nada (AB-13)', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const [etiqueta, metodo, ajena, , esperado] of RUTAS) {
    reiniciar('bloquear');
    // DELETE: la evidencia es de otro autor, así que el analista recibe el 403 de autor (no el 404 del filtro).
    const esperadoAnalista = metodo === 'DELETE' ? 403 : esperado;
    assert.equal((await llamar(metodo, ajena, 'analista')).status, esperadoAnalista, etiqueta);
    assert.equal(filtro.eventos.length, 0, etiqueta);
  }
  reiniciar('bloquear');
  assert.equal(JSON.parse((await llamar('GET', '/tiendas', 'analista')).texto).length, 2);
});

test('SIP-08: regla I sobre versión en borrador → 404 en observar y bloquear, sin registro ni SAS; modo inválido → 400', async (t) => {
  t.mock.method(console, 'warn', () => {});
  for (const modo of ['observar', 'bloquear']) {
    for (const ruta of ['/versiones/41/adjuntos', '/adjuntos/52/url-descarga']) {
      reiniciar(modo);
      const r = await llamar('GET', ruta, 'tienda');
      assert.equal(r.status, 404, `${modo} ${ruta}`);
      assert.equal(JSON.parse(r.texto).error.code, 'NOT_FOUND');
      assert.equal(filtro.eventos.length, 0, `${modo} ${ruta} sin registro`);
      assert.equal(contadores.sas, 0, `${modo} ${ruta} sin SAS`);
    }
  }
  reiniciar('bloquear');
  assert.equal((await llamar('GET', '/adjuntos/52/url-descarga?modo=evil', 'tienda')).status, 400); // C-09
});
