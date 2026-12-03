// CSP de la Static Web App: valida VITE_API_URL y completa el origen de la API en dist/staticwebapp.config.json.
// Solo módulos de node:. Uso (desde front/):
//   node scripts/configSwa.mjs validar            -> comprueba VITE_API_URL (entorno) antes del build
//   node scripts/configSwa.mjs aplicar [ruta]     -> sustituye __ORIGEN_API__ en dist/ (nunca en public/)
// Los mensajes de error no incluyen el valor recibido: la variable puede venir mal pegada.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MARCADOR_ORIGEN_API = '__ORIGEN_API__';

const CLAVES_CSP = ['Content-Security-Policy', 'Content-Security-Policy-Report-Only'];
const REGEX_URL_API = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;
const REGEX_ORIGEN = /^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$/;
const ORIGEN_STORAGE = 'https://planogramasstorage.blob.core.windows.net';

/** Valida el valor crudo de VITE_API_URL y devuelve su origen. Lanza Error en español (sin el valor). */
export function validarUrlApi(valor) {
  if (typeof valor !== 'string' || valor === '') throw new Error('VITE_API_URL no está definida.');
  const formato = 'VITE_API_URL no tiene el formato https://host[:puerto]/ruta (sin comodines, espacios ni query).';
  if (!REGEX_URL_API.test(valor)) throw new Error(formato);
  let url;
  try {
    url = new URL(valor);
  } catch {
    throw new Error(formato);
  }
  if (!REGEX_ORIGEN.test(url.origin)) throw new Error(formato);
  const host = url.hostname;
  if (/^\d+(\.\d+){3}$/.test(host) || host.startsWith('127.') || host.endsWith('localhost')) {
    throw new Error('VITE_API_URL no puede apuntar a localhost ni a una IP literal.');
  }
  return url.origin;
}

/** Parsea una política CSP a lista ordenada [[directiva, [fuentes...]], ...] (conserva duplicados). */
export function parsearCsp(politica) {
  return politica
    .split(';')
    .map((parte) => parte.trim())
    .filter((parte) => parte !== '')
    .map((parte) => {
      const [directiva, ...fuentes] = parte.split(/\s+/);
      return [directiva.toLowerCase(), fuentes];
    });
}

const VALORES_EXACTOS = {
  'default-src': "'self'",
  'script-src': "'self'",
  'object-src': "'none'",
  'base-uri': "'self'",
  'form-action': "'self'",
  'frame-ancestors': "'none'",
  'frame-src': "'none'",
};
const SOLO_ESQUEMA = ['https:', 'http:', 'wss:', 'ws:'];
const PROHIBIDAS = ["'unsafe-eval'", "'wasm-unsafe-eval'", "'unsafe-hashes'", "'strict-dynamic'"];
const HEADERS_EXACTOS = {
  'X-Frame-Options': 'DENY',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
};

function lintearFuente(nombre, fuenteOriginal, errores) {
  // Las palabras clave y los esquemas de CSP no distinguen mayúsculas.
  const fuente = fuenteOriginal.toLowerCase();
  if (fuente.includes('*')) errores.push(`CSP: ${nombre} contiene un comodín.`);
  if (SOLO_ESQUEMA.includes(fuente)) errores.push(`CSP: ${nombre} contiene un esquema sin host (${fuente}).`);
  if (fuente.startsWith('http://') || fuente.startsWith('ws://')) errores.push(`CSP: ${nombre} contiene una fuente no segura.`);
  if (fuente === 'data:' && nombre !== 'img-src') errores.push(`CSP: data: solo se permite en img-src (${nombre}).`);
  if (fuente === 'blob:' && !['img-src', 'media-src', 'worker-src'].includes(nombre)) {
    errores.push(`CSP: blob: no se permite en ${nombre}.`);
  }
  if (PROHIBIDAS.includes(fuente)) errores.push(`CSP: ${nombre} contiene ${fuente}.`);
  if (fuente === "'unsafe-inline'" && nombre !== 'style-src-attr') {
    errores.push(`CSP: 'unsafe-inline' solo se tolera en style-src-attr (${nombre}).`);
  }
}

function lintearDirectivas(directivas, errores) {
  const vistas = new Set();
  for (const [nombre, fuentes] of directivas) {
    if (vistas.has(nombre)) errores.push(`CSP: directiva duplicada ${nombre}.`);
    vistas.add(nombre);
    if (nombre in VALORES_EXACTOS && (fuentes.length !== 1 || fuentes[0].toLowerCase() !== VALORES_EXACTOS[nombre])) {
      errores.push(`CSP: ${nombre} debe ser exactamente ${VALORES_EXACTOS[nombre]}.`);
    }
    for (const fuente of fuentes) lintearFuente(nombre, fuente, errores);
  }
  for (const nombre of Object.keys(VALORES_EXACTOS)) {
    if (!vistas.has(nombre)) errores.push(`CSP: falta ${nombre}.`);
  }
  if (!vistas.has('connect-src')) errores.push('CSP: falta connect-src.');
  else if (directivas[directivas.length - 1][0] !== 'connect-src') errores.push('CSP: connect-src debe ser la última directiva.');
}

function lintearMarcador(directivas, politica, config, conMarcador, errores) {
  const connect = directivas.find(([nombre]) => nombre === 'connect-src');
  if (conMarcador) {
    const total = politica.split(MARCADOR_ORIGEN_API).length - 1;
    const enConnect = connect ? connect[1].filter((f) => f === MARCADOR_ORIGEN_API).length : 0;
    if (total !== 1 || enConnect !== 1) errores.push(`CSP: ${MARCADOR_ORIGEN_API} debe aparecer una sola vez y en connect-src.`);
    return;
  }
  if (JSON.stringify(config).includes(MARCADOR_ORIGEN_API)) errores.push(`Config: queda el marcador ${MARCADOR_ORIGEN_API}.`);
  const hayOrigenApi = connect?.[1].some((f) => REGEX_ORIGEN.test(f) && f !== ORIGEN_STORAGE);
  if (!hayOrigenApi) errores.push('CSP: connect-src no contiene el origen de la API.');
}

function lintearCabecerasYRutas(config, errores) {
  const headers = config.globalHeaders ?? {};
  for (const [clave, valor] of Object.entries(HEADERS_EXACTOS)) {
    if (headers[clave] !== valor) errores.push(`Cabecera ${clave} debe ser exactamente ${valor}.`);
  }
  const auth = (config.routes ?? []).find((ruta) => ruta.route === '/auth');
  if (!auth) errores.push('Falta la ruta /auth.');
  else if (auth.headers?.['Referrer-Policy'] !== 'no-referrer' || auth.headers?.['Cache-Control'] !== 'no-store') {
    errores.push('La ruta /auth debe llevar Referrer-Policy: no-referrer y Cache-Control: no-store.');
  }
}

/** Lint de C-04 sobre el objeto ya parseado. Devuelve la lista de errores (vacía = válido). */
export function lintearConfigSwa(config, { conMarcador }) {
  const errores = [];
  const presentes = CLAVES_CSP.filter((clave) => typeof config.globalHeaders?.[clave] === 'string');
  if (presentes.length !== 1) {
    errores.push('globalHeaders debe tener exactamente una cabecera CSP.');
  } else {
    const politica = config.globalHeaders[presentes[0]];
    const directivas = parsearCsp(politica);
    lintearDirectivas(directivas, errores);
    lintearMarcador(directivas, politica, config, conMarcador, errores);
  }
  lintearCabecerasYRutas(config, errores);
  return errores;
}

/** C-02: sustituye el marcador solo en el valor de la cabecera CSP, tras parsear el JSON, y valida el resultado. */
export function aplicarOrigenApi(textoConfig, urlApi) {
  const origen = validarUrlApi(urlApi);
  if (textoConfig.split(MARCADOR_ORIGEN_API).length - 1 !== 1) {
    throw new Error(`La config debe contener ${MARCADOR_ORIGEN_API} exactamente una vez.`);
  }
  let config;
  try {
    config = JSON.parse(textoConfig);
  } catch {
    throw new Error('staticwebapp.config.json no es JSON válido.');
  }
  const clave = CLAVES_CSP.find((c) => typeof config.globalHeaders?.[c] === 'string');
  if (!clave || !config.globalHeaders[clave].includes(MARCADOR_ORIGEN_API)) {
    throw new Error(`${MARCADOR_ORIGEN_API} no está en la cabecera CSP.`);
  }
  config.globalHeaders[clave] = config.globalHeaders[clave].replace(MARCADOR_ORIGEN_API, origen);
  const errores = lintearConfigSwa(config, { conMarcador: false });
  if (errores.length > 0) throw new Error(`La config resultante no pasa el lint:\n- ${errores.join('\n- ')}`);
  return JSON.stringify(config, null, 2) + '\n';
}

function ejecutarCli(argumentos) {
  const [orden, rutaArg] = argumentos;
  if (orden === 'validar') {
    const origen = validarUrlApi(process.env.VITE_API_URL);
    console.log(`configSwa: VITE_API_URL válida (origen ${origen})`);
    return;
  }
  if (orden === 'aplicar') {
    const ruta = rutaArg ?? fileURLToPath(new URL('../dist/staticwebapp.config.json', import.meta.url));
    if (!ruta.replaceAll('\\', '/').endsWith('/dist/staticwebapp.config.json')) {
      throw new Error('Solo se escribe sobre dist/staticwebapp.config.json.');
    }
    if (!existsSync(ruta)) throw new Error('No existe dist/staticwebapp.config.json: ejecutar antes el build.');
    const origen = validarUrlApi(process.env.VITE_API_URL);
    const nuevo = aplicarOrigenApi(readFileSync(ruta, 'utf8'), process.env.VITE_API_URL);
    writeFileSync(ruta, nuevo);
    console.log(`configSwa: origen ${origen} escrito en la CSP de dist/`);
    return;
  }
  throw new Error('Uso: node scripts/configSwa.mjs validar | aplicar [ruta]');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    ejecutarCli(process.argv.slice(2));
  } catch (err) {
    console.error('configSwa: ' + err.message);
    process.exit(1);
  }
}
