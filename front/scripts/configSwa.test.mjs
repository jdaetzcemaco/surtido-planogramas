import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { aplicarOrigenApi, lintearConfigSwa, parsearCsp, validarUrlApi } from './configSwa.mjs';

const RUTA_SCRIPT = fileURLToPath(new URL('./configSwa.mjs', import.meta.url));
const RUTA_CONFIG = fileURLToPath(new URL('../public/staticwebapp.config.json', import.meta.url));
const RUTA_INDEX = fileURLToPath(new URL('../index.html', import.meta.url));
const TEXTO_REAL = readFileSync(RUTA_CONFIG, 'utf8');
const URL_DEV = 'https://planogramas-api-dev-xxx.azurewebsites.net/api/v1';
const CLAVE_CSP = 'Content-Security-Policy-Report-Only';

const configReal = () => JSON.parse(TEXTO_REAL);

/** Aplica una mutación sobre la política CSP del archivo real. */
function conCsp(mutar) {
  const config = configReal();
  config.globalHeaders[CLAVE_CSP] = mutar(config.globalHeaders[CLAVE_CSP]);
  return config;
}

function cli(argumentos, env) {
  return spawnSync(process.execPath, [RUTA_SCRIPT, ...argumentos], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
  });
}

describe('validarUrlApi', () => {
  it('A-01: ausente, vacía o con espacios lanza', () => {
    expect(() => validarUrlApi(undefined)).toThrow();
    expect(() => validarUrlApi('')).toThrow();
    expect(() => validarUrlApi('  ')).toThrow();
  });

  it('A-01: la CLI validar con la variable vacía termina con error', () => {
    expect(cli(['validar'], { VITE_API_URL: '' }).status).not.toBe(0);
  });

  it('A-02: http, ws, localhost e IP literal lanzan', () => {
    for (const valor of ['http://api.x.net/api/v1', 'ws://api.x.net', 'https://localhost:3000/api/v1', 'https://127.0.0.1/api']) {
      expect(() => validarUrlApi(valor), valor).toThrow();
    }
  });

  it('A-03: inyección de directivas o espacios lanza', () => {
    for (const valor of ['https://api.x.net;frame-ancestors', 'https://api.x.net%3Bscript-src', 'https://api.x.net/api v1']) {
      expect(() => validarUrlApi(valor), valor).toThrow();
    }
  });

  it('A-04: comodines lanzan', () => {
    expect(() => validarUrlApi('https://*.azurewebsites.net/api/v1')).toThrow();
  });

  it('A-05: comillas, comas y mayúsculas lanzan, y aplicarOrigenApi nunca devuelve texto', () => {
    for (const valor of ['https://a"b.com', 'https://a.com,b.com', "https://a.com'unsafe-inline'", 'HTTPS://API.X.NET']) {
      expect(() => validarUrlApi(valor), valor).toThrow();
      expect(() => aplicarOrigenApi(TEXTO_REAL, valor), valor).toThrow();
    }
  });

  it('A-06: credenciales, query y hash lanzan', () => {
    for (const valor of ['https://u:p@api.x.net/api/v1', 'https://api.x.net/api?x=1', 'https://api.x.net/api#f']) {
      expect(() => validarUrlApi(valor), valor).toThrow();
    }
  });

  it('el mensaje de error no incluye el valor recibido', () => {
    const valor = 'https://api.x.net;secreto-mal-pegado';
    expect(() => validarUrlApi(valor)).toThrow(/^(?!.*secreto-mal-pegado)/s);
  });

  it('un valor correcto devuelve solo el origen', () => {
    expect(validarUrlApi(URL_DEV)).toBe('https://planogramas-api-dev-xxx.azurewebsites.net');
    expect(validarUrlApi('https://api.x.net:8443')).toBe('https://api.x.net:8443');
  });
});

describe('parsearCsp', () => {
  it('conserva orden y duplicados, y pasa la directiva a minúsculas', () => {
    expect(parsearCsp("Default-SRC 'self'; a b c;; a d")).toEqual([
      ['default-src', ["'self'"]],
      ['a', ['b', 'c']],
      ['a', ['d']],
    ]);
  });
});

describe('aplicarOrigenApi', () => {
  it('A-07: sin marcador, con dos marcadores o con el marcador fuera de la CSP lanza', () => {
    const sinMarcador = TEXTO_REAL.replace('__ORIGEN_API__', 'https://otro.x.net');
    const dosMarcadores = TEXTO_REAL.replace('wss://api.openai.com', '__ORIGEN_API__ wss://api.openai.com');
    const fueraDeCsp = configReal();
    fueraDeCsp.globalHeaders['Referrer-Policy'] = '__ORIGEN_API__';
    fueraDeCsp.globalHeaders[CLAVE_CSP] = fueraDeCsp.globalHeaders[CLAVE_CSP].replace('__ORIGEN_API__ ', '');
    for (const texto of [sinMarcador, dosMarcadores, JSON.stringify(fueraDeCsp)]) {
      expect(() => aplicarOrigenApi(texto, URL_DEV)).toThrow();
    }
  });

  it('A-09: escribe el origen (sin ruta) como parte de connect-src, la última directiva', () => {
    const resultado = aplicarOrigenApi(TEXTO_REAL, URL_DEV);
    const config = JSON.parse(resultado);
    const directivas = parsearCsp(config.globalHeaders[CLAVE_CSP]);
    const ultima = directivas[directivas.length - 1];
    expect(ultima[0]).toBe('connect-src');
    expect(ultima[1]).toEqual([
      "'self'",
      'https://planogramas-api-dev-xxx.azurewebsites.net',
      'https://planogramasstorage.blob.core.windows.net',
      'wss://api.openai.com/v1/realtime',
    ]);
    expect(resultado).not.toContain('__ORIGEN_API__');
    expect(resultado).not.toContain('/api/v1');
    expect(resultado.endsWith('\n')).toBe(true);
    expect(lintearConfigSwa(config, { conMarcador: false })).toEqual([]);
  });
});

describe('lintearConfigSwa', () => {
  it('positivo: el archivo real pasa con marcador', () => {
    expect(lintearConfigSwa(configReal(), { conMarcador: true })).toEqual([]);
  });

  it('positivo: front/index.html no define la CSP por meta', () => {
    expect(readFileSync(RUTA_INDEX, 'utf8')).not.toMatch(/http-equiv\s*=\s*["']?Content-Security-Policy/i);
  });

  it('el archivo real con marcador no pasa el lint sin marcador (le falta el origen de la API)', () => {
    expect(lintearConfigSwa(configReal(), { conMarcador: false }).length).toBeGreaterThan(0);
  });

  const mutaciones = {
    "script-src con 'unsafe-inline'": () => conCsp((p) => p.replace("script-src 'self'", "script-src 'self' 'unsafe-inline'")),
    'connect-src con https:': () => conCsp((p) => p.replace(/connect-src .*$/, 'connect-src https:')),
    'img-src *': () => conCsp((p) => p.replace(/img-src [^;]*/, 'img-src *')),
    "default-src con data:": () => conCsp((p) => p.replace("default-src 'self'", "default-src 'self' data:")),
    'worker-src data:': () => conCsp((p) => p.replace("worker-src 'self' blob:", 'worker-src data:')),
    'sin frame-ancestors': () => conCsp((p) => p.replace("frame-ancestors 'none'; ", '')),
    'frame-ancestors duplicado': () => conCsp((p) => p.replace("frame-ancestors 'none'; ", "frame-ancestors 'none'; frame-ancestors 'self'; ")),
    'HSTS con includeSubDomains': () => {
      const c = configReal();
      c.globalHeaders['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
      return c;
    },
    'sin X-Frame-Options': () => {
      const c = configReal();
      delete c.globalHeaders['X-Frame-Options'];
      return c;
    },
    'connect-src antes de frame-ancestors': () =>
      conCsp((p) => {
        const connect = p.match(/connect-src .*$/)[0];
        return p.replace('; ' + connect, '').replace("frame-ancestors 'none'", `${connect}; frame-ancestors 'none'`);
      }),
    'ambas cabeceras CSP': () => {
      const c = configReal();
      c.globalHeaders['Content-Security-Policy'] = c.globalHeaders[CLAVE_CSP];
      return c;
    },
    "style-src con 'UNSAFE-INLINE' (mayúsculas)": () => conCsp((p) => p.replace("style-src 'self'", "style-src 'self' 'UNSAFE-INLINE'")),
    'worker-src con DATA: (mayúsculas)': () => conCsp((p) => p.replace("worker-src 'self' blob:", 'worker-src DATA:')),
    'img-src con HTTPS: (mayúsculas)': () => conCsp((p) => p.replace(/img-src [^;]*/, 'img-src HTTPS:')),
    "default-src con 'SELF' y 'Unsafe-Eval'": () => conCsp((p) => p.replace("default-src 'self'", "default-src 'SELF' 'Unsafe-Eval'")),
    'sin la ruta /auth': () => {
      const c = configReal();
      c.routes = c.routes.filter((r) => r.route !== '/auth');
      return c;
    },
  };

  for (const [nombre, construir] of Object.entries(mutaciones)) {
    it(`A-08: rechaza ${nombre}`, () => {
      expect(lintearConfigSwa(construir(), { conMarcador: true }).length).toBeGreaterThan(0);
    });
  }

  it('acepta la CSP bloqueante (renombrar la clave) sin tocar el lint', () => {
    const c = configReal();
    c.globalHeaders['Content-Security-Policy'] = c.globalHeaders[CLAVE_CSP];
    delete c.globalHeaders[CLAVE_CSP];
    expect(lintearConfigSwa(c, { conMarcador: true })).toEqual([]);
  });
});

describe('CLI aplicar', () => {
  function archivoTemporal() {
    const carpeta = mkdtempSync(join(tmpdir(), 'configSwa-'));
    mkdirSync(join(carpeta, 'dist'));
    const ruta = join(carpeta, 'dist', 'staticwebapp.config.json');
    writeFileSync(ruta, TEXTO_REAL);
    return { carpeta, ruta };
  }

  it('con URL inválida falla y deja el archivo intacto', () => {
    const { ruta } = archivoTemporal();
    const r = cli(['aplicar', ruta], { VITE_API_URL: 'https://api.x.net;frame-ancestors' });
    expect(r.status).not.toBe(0);
    expect(readFileSync(ruta, 'utf8')).toBe(TEXTO_REAL);
  });

  it('con URL válida sustituye el marcador', () => {
    const { ruta } = archivoTemporal();
    const r = cli(['aplicar', ruta], { VITE_API_URL: URL_DEV });
    expect(r.status).toBe(0);
    const escrito = readFileSync(ruta, 'utf8');
    expect(escrito).toContain('https://planogramas-api-dev-xxx.azurewebsites.net');
    expect(escrito).not.toContain('__ORIGEN_API__');
  });

  it('rechaza una carpeta cuyo nombre solo termina en dist', () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'configSwa-'));
    mkdirSync(join(carpeta, 'notdist'));
    const ruta = join(carpeta, 'notdist', 'staticwebapp.config.json');
    writeFileSync(ruta, TEXTO_REAL);
    expect(cli(['aplicar', ruta], { VITE_API_URL: URL_DEV }).status).not.toBe(0);
    expect(readFileSync(ruta, 'utf8')).toBe(TEXTO_REAL);
  });

  it('rechaza una ruta que no es dist/staticwebapp.config.json', () => {
    const carpeta = mkdtempSync(join(tmpdir(), 'configSwa-'));
    const ruta = join(carpeta, 'public', 'staticwebapp.config.json');
    mkdirSync(join(carpeta, 'public'));
    writeFileSync(ruta, TEXTO_REAL);
    expect(cli(['aplicar', ruta], { VITE_API_URL: URL_DEV }).status).not.toBe(0);
    expect(readFileSync(ruta, 'utf8')).toBe(TEXTO_REAL);
  });
});
