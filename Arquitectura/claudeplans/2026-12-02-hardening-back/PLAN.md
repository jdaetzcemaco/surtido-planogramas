# PLAN — Hardening back: H4 (errores sin detalle externo), H5 (timeouts CAO/CATI), H7 (trust proxy)

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Rama `seg/hardening-back` · commit base `f7be696` · Tamaño M · sin BD, sin pantallas, sin UX.

## Objetivo

Que ninguna respuesta 5xx revele la causa que dio un servicio externo (host, IP, status, ruta, texto de OpenAI o de
Azure) ni el mensaje interno de un 500; que toda llamada a CAO y CATI tenga un timeout que cubra también la lectura
del cuerpo (503 al vencer, nunca autenticar por error); y que Express confíe solo en el proxy de App Service, con
`/voz` limitado por usuario. Cierra DT-15, DT-47 y DT-84.

## Decisiones

| Decisión | Razón |
|---|---|
| La causa externa va en `err.cause` (`new Error(mensaje, { cause })`, ES2022) y nunca en `details` ni en `message` | El log la conserva (`console.error` usa `util.inspect`, que muestra `cause`) y el cuerpo HTTP no la ve |
| El `errorHandler` arma el cuerpo campo por campo y, en todo status ≥ 500, responde exactamente `{ error: { code, message } }` | Una sola regla en el borde; cubre errores de terceros que escapen sin envolver |
| En 5xx solo se devuelve `code`/`message` propios si `err.code` está en `CODIGOS_5XX_PUBLICOS = ['SERVICE_UNAVAILABLE', 'GATEWAY_TIMEOUT', 'EXPORTACION_EN_CURSO']`; cualquier otro 5xx responde **500** `INTERNAL_ERROR` «Error interno del servidor» | C-05. `GATEWAY_TIMEOUT` se agrega a la lista que propuso Seguridad porque `n8nVisionClient.js:23` lo usa (504 con mensaje propio para el usuario) |
| Se elimina `isDev` y la importación de `NODE_ENV` en `errorHandler.js` | DEV en Azure corre con `development` y es accesible; el desarrollador local ve el error en consola |
| El `errorHandler` nunca lanza: `err.status` solo se acepta si es entero 400–599; `res.headersSent` → `next(err)`; `err` nulo o no objeto se trata como 500 | C-06: un `res.status()` inválido haría que el `finalhandler` respondiera el stack en HTML con `NODE_ENV=development` |
| Todo status ≥ 500 se registra con una línea `console.error('[errorHandler]', { status, code, metodo, ruta }, err)`; `ruta = req.baseUrl + req.path` (sin query) | C-04 a. Nunca headers, body, query, `originalUrl`, token ni `env.*` |
| Mensajes públicos fijos: CAO → «No se pudo validar la sesión: CAO no está disponible»; CATI (solicitar, exchange, stock en lote) → «CATI no está disponible en este momento». Status, ruta y causa van a `cause` (y `catiStatus` se conserva como propiedad interna) | C-01; respuesta P3 de David (mensaje fijo en el toast) |
| Timeouts con `AbortSignal.timeout`: CAO validar 5000 ms y keepalive 5000 ms; exchange de CATI 5000 ms (P2); `solicitar` de CATI `timeoutMs ?? 10000`. La misma señal cubre `response.text()`/`response.json()`, que entran al `try` | H5, C-07, C-10. `AbortSignal.timeout` no deja timers colgados |
| Fallo al leer o parsear el cuerpo (CAO, CATI y exchange) → 503 con `cause: new Error(\`cuerpo ilegible (${err.name})\`)`, sin el texto del `SyntaxError` | C-04 b: el `SyntaxError` incluye un fragmento del cuerpo (en el exchange, del `accessToken`) |
| CAO 200 con cuerpo vacío, no JSON o que no sea un objeto plano (array, `null`, número, texto) → **503**, sin cachear y sin usar los claims del JWT | C-08. Fail closed: la forma confirmada de `validar_token` siempre trae un objeto. Un JSON válido sin `user` queda como DT-114 |
| Cualquier status no OK de CATI (incluidos 401/403, y del exchange) sigue siendo 503, nunca 401; se conserva `404 → null` y `catiStatus` | C-10: un problema entre servidores no debe cerrar la sesión del usuario |
| El keepalive nunca rechaza: ante timeout o error, `ultimoKeepAlive.delete(token)` (no `cache.delete`) y `console.warn` con `err.name` y `err.message` | C-09: se dispara sin `await`; un rechazo sin manejar tumba el proceso |
| Constantes `TIMEOUT_CAO_MS`, `TIMEOUT_EXCHANGE_MS`, `TIMEOUT_CATI_POR_DEFECTO_MS` exportadas solo para pruebas; no van a `env.js` | C-13; no hay necesidad operativa por ambiente |
| `app.set('trust proxy', 1)` (número, nunca `true`) justo después de `express()` | H7; respuesta P1 de David: no hay Front Door/APIM/backend enlazado delante |
| `vozLimiter = crearLimiterPorUsuario({ windowMs: 60_000, limit: 30, mensaje: 'Demasiadas solicitudes, intenta de nuevo en unos segundos' })`, una sola instancia; se elimina `crearLimiter` | C-12. Seguridad confirmó que 30/min por usuario alcanza para dictado (~22/min) + TTS |
| El rechazo de OpenAI (`openaiClient.js:178`, «OpenAI rechazó analizar el archivo: ${refusal}») conserva el texto | Es la explicación del modelo sobre el archivo del usuario, no información de infraestructura; su `code` es `SERVICE_UNAVAILABLE` (permitido) |
| Pruebas de timeouts: mock de `AbortSignal.timeout` (registra el `ms` y devuelve una señal controlada) + mock de `globalThis.fetch`; no se usan `mock.timers` | `mock.timers` de `node:test` no controla `AbortSignal.timeout`; los tres clientes usan el `fetch` global |
| Backlog H3b, H9–H13 y deuda nueva: numeración fija en T9 (DT-105, DT-111..DT-115, DT-121..DT-125); DT-116..DT-120 quedan para `seg/hardening-front-ci` | Evita choques con la otra rama (que ya tomó DT-106..DT-110) |

## Fuera de alcance

- H1 (lo hace David a mano); H2, H3a, H8 (rama `seg/hardening-front-ci`); H6 (entró con SIP-09).
- Backlog H3b, H9, H10, H11, H12, H13: solo se **registran** en `DEUDA_TECNICA.md`.
- Deuda nueva de esta rama (DT-105, DT-111..DT-114): solo se registra; no se corrige aquí (limitador antes de
  `autenticacion`, `pipeline` en evidencias, timeout de Blob, `user` obligatorio de CAO, dedupe del exchange).
- Cambios de front: ninguno (verificado: ningún consumidor lee `details` de un 5xx; el piloto `src/main.jsx` tampoco).
- Integrar a `develop` o publicar: en cola detrás de SIP-13; lo decide David.

## Contratos

Sin endpoints nuevos ni modificados en su forma de éxito. Cambios transversales en errores:

- **Todo 5xx** (500, 503, 504): `{ error: { code, message } }`, sin `details`. Con `code` fuera de
  `CODIGOS_5XX_PUBLICOS` → `500 { error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } }`.
- **503 de CAO**: `{ error: { code: 'SERVICE_UNAVAILABLE', message: 'No se pudo validar la sesión: CAO no está disponible' } }`
  (fallo de red, timeout, 502/503/504 de CAO, cuerpo ilegible o no JSON con 200).
- **503 de CATI**: `{ error: { code: 'SERVICE_UNAVAILABLE', message: 'CATI no está disponible en este momento' } }`.
- **4xx**: sin cambios; conservan `details` (Joi, `validacion.js`, `STATUS_MAP`, 422 de exportación, etc.).
- **`/voz/*` 429 `RATE_LIMITED`**: mismo cuerpo y cupo (30/min), ahora por `req.usuario.numeroEmpleado`.
- `Arquitectura/Contratos/` no documenta `details` en ningún 503: no hay contrato que editar. La convención va a
  `ESTRUCTURA_BACKEND.md` (T9).
- Tipos TS del front: sin cambios.

## Datos

Sin cambios de BD. La siguiente migración disponible sigue siendo `021`.

## Seguridad (controles obligatorios)

Origen: `02_seguridad.md`. Todos los bloqueantes e importantes tienen prueba de regresión (columna derecha).
Nota: las líneas de `tokenManager.js` que cita `02_seguridad.md` (237-266, 253) no existen; el archivo tiene 105
líneas y el exchange está en `intercambiarToken` (líneas 41-70).

| # | Sev. | Control | Dónde | Cómo se prueba (tarea) |
|---|---|---|---|---|
| C-01 | Bloq. | Ningún cliente pone la causa en `details` ni interpola `status`, `path`, host o `fallo.message` en el mensaje público; 5 sitios con `cause` | `caoAuthClient.js:31-37,101,107`; `catiClient.js:17-24,71,78,611-614`; `tokenManager.js:16-22,53,57,66`; `openaiClient.js:19-25`; `blobClient.js:14-20` | A-05, A-06, A-08, A-09, A-10 (T2, T3, T4, T5) + grep de T10 |
| C-02 | Bloq. | `errorHandler`: status ≥ 500 → cuerpo exacto `{code, message}` en todas las ramas; sin `isDev` ni `NODE_ENV` | `errorHandler.js` | A-11 (a, b), A-12 (T1) |
| C-03 | Bloq. | Cuerpo campo por campo; nunca spread de `err`, ni `cause`, `catiStatus`, `stack`, `request`; 4xx conservan `details` | `errorHandler.js` | A-06 (claves `['code','message']`), A-11 (c, d, e) (T1, T5) |
| C-04 | Bloq. | Logs sin secretos: (a) solo `status`, `code`, `metodo`, `ruta` sin query y `err`; (b) cuerpo ilegible → causa sin texto del `SyntaxError` | `errorHandler.js`, `tokenManager.js`, `catiClient.js`, `caoAuthClient.js` | A-16 (T1, T3, T4, T5) |
| C-05 | Imp. | 5xx con `code` fuera de `CODIGOS_5XX_PUBLICOS` → 500 genérico | `errorHandler.js` | A-15 (T1) |
| C-06 | Imp. | El handler nunca lanza; status inválido → 500; `headersSent` → `next(err)` | `errorHandler.js` | A-13, A-14 (T1) |
| C-07 | Bloq. | CAO falla cerrado: `fetch` y `text()` en `try` con `AbortSignal.timeout(5000)`; timeout/corte/lectura → 503, nunca 401, nunca cache | `caoAuthClient.js:94-126` | A-01, A-02 (T3) |
| C-08 | Imp. | CAO 200 con cuerpo vacío/no JSON/no objeto → 503; nunca se autentica con claims sin verificar | `caoAuthClient.js:113-119` | A-03 (T3) |
| C-09 | Bloq. | Keepalive con `AbortSignal.timeout(5000)` dentro del `try`; nunca rechaza; borra `ultimoKeepAlive`, no `cache`; `warn` sin token | `caoAuthClient.js:168-193` | A-04 (T3) |
| C-10 | Bloq. | CATI: `solicitar` con `timeoutMs ?? 10000` y `json()` en `try`; exchange con 5000 y `json()` en `try`; no OK → 503 (también 401/403); `404 → null` y `catiStatus` se conservan | `catiClient.js:48-84`, `tokenManager.js:41-70` | A-07, A-19, A-20 (T4, T5) |
| C-11 | Bloq. | `app.set('trust proxy', 1)` (número) tras `express()`; reglas de `req.ip`/`req.hostname` en docs | `app.js:16` | A-18 (T6) + T9 |
| C-12 | Imp. | `vozLimiter` por usuario; `crearLimiter` eliminado; ningún limitador usa `req.ip` | `rateLimit.js` | A-17 (T6) |
| C-13 | Menor | `TIMEOUT_*` solo exportadas para pruebas; ningún `timeoutMs` sale de query/body | 3 clientes | grep de T10 |

## UX (resumen para implementar)

Sin cambios de UI. Efecto visible único: el toast de un 503 de CATI muestra «CATI no está disponible en este momento»
(aprobado por David, P3).

## Tareas

Convenciones de prueba para T1–T6 (aplican a todas):
- Archivos `back/test/**/*.test.js` con `node:test` y `node:assert/strict`. Cada archivo corre en su propio proceso
  (`node --test`, Node 24), así que las variables de `process.env` se fijan **antes** de cualquier `require` de `src`.
- Fijar siempre `process.env.NODE_ENV = 'test'` y `process.env.CAO_BASE_URL = 'http://cao.test'`; en pruebas de CATI
  también `CATI_BASE_URL = 'http://cati.test'` y `CATI_API_KEY = 'CLAVE-PRUEBA-XYZ'`.
- App mínima para verificar el cuerpo HTTP: `express()` + ruta que lanza o llama al cliente + `errorHandler`;
  levantar con `listen(0)` y cerrar en `after` (patrón de `back/test/http/rateLimitUsuario.test.js`).
- Timeouts: `const ctl = new AbortController(); const ms = []; t.mock.method(AbortSignal, 'timeout', (v) => { ms.push(v); return ctl.signal; });`
  y vencer con `ctl.abort(new DOMException('vencido', 'TimeoutError'))`.
- `fetch` que cuelga: `t.mock.method(globalThis, 'fetch', (_url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason))))`.
  **Ojo**: si la prueba también usa `fetch` para pedirle a la app mínima, guardar antes `const fetchReal = globalThis.fetch`
  y usar `fetchReal` para esas peticiones, o invocar el cliente directamente y pasar el error al handler.
- Un token/JWT distinto por prueba (los cachés `cache`, `ultimoKeepAlive` y el del exchange son del módulo).

### T1 — `errorHandler`: 5xx sin `details`, lista permitida, nunca lanza, log de todo 5xx
- **Archivos**: modificar `back/src/infrastructure/http/middlewares/errorHandler.js` · crear `back/test/http/errorHandler.test.js`
- **Qué hacer**:
  1. Quitar `const { NODE_ENV } = require(...)` e `isDev`. Actualizar el comentario de cabecera: los 5xx nunca llevan `details`.
  2. Agregar `const CODIGOS_5XX_PUBLICOS = new Set(['SERVICE_UNAVAILABLE', 'GATEWAY_TIMEOUT', 'EXPORTACION_EN_CURSO']);`
  3. `function resolverStatus(err)` → `number`: si `Number.isInteger(err.status) && err.status >= 400 && err.status <= 599` → `err.status`;
     si `err.isJoi || err.name === 'ValidationError'` → 400; si `STATUS_MAP[err.code]` → ese; si no → 500.
     (Mismo orden de precedencia que hoy: `status` explícito, Joi, `STATUS_MAP`.)
  4. Handler `(err, req, res, next)`:
     - `if (res.headersSent) return next(err);`
     - `const e = (err && typeof err === 'object') ? err : new Error(String(err));`
     - `status = resolverStatus(e)`.
     - Si `status >= 500`: `const publico = CODIGOS_5XX_PUBLICOS.has(e.code);`
       `console.error('[errorHandler]', { status, code: e.code, metodo: req.method, ruta: req.baseUrl + req.path }, e);`
       responder `res.status(publico ? status : 500).json({ error: publico ? { code: e.code, message: e.message } : { code: 'INTERNAL_ERROR', message: 'Error interno del servidor' } })`.
     - Si es Joi (rama 400 de Joi): igual que hoy (`code 'VALIDATION_ERROR'`, mensaje fijo, `details` mapeado).
     - Resto de 4xx: `{ code: e.code || 'ERROR', message: e.message || 'Error inesperado', ...(e.details !== undefined && { details: e.details }) }`
       — construido con propiedades explícitas, nunca `...e`. Si `e.code` está en `STATUS_MAP` y no traía `status`, se usa `STATUS_MAP[e.code]` como hoy.
  5. No registrar nada para 4xx (igual que hoy).
- **Criterios de aceptación**:
  - [ ] Ningún 5xx tiene `details` y `Object.keys(cuerpo.error)` es `['code','message']`.
  - [ ] Los 4xx conservan `details` exactamente como hoy.
  - [ ] `errorHandler.js` no importa `env`.
  - [ ] El handler no lanza con `status` no numérico, 3xx, `err` string/null o `headersSent`.
- **Pruebas** (`back/test/http/errorHandler.test.js`, app mínima con rutas que hacen `next(errorX)`):
  - A-11 (a) `{status:503, code:'SERVICE_UNAVAILABLE', message:'m', details:'x'}` → 503 `{code, message:'m'}` sin `details`;
    (b) `{status:500, details:'x'}` → 500 `INTERNAL_ERROR` sin `details`; (c) 400 con `details: ['a']` (como `validacion.js`) → conserva;
    (d) error de `back/src/domain/compartido/erroresExportacion.js` 422 `EXPORTACION_DEMASIADO_GRANDE` → conserva `{filas, maximo}`;
    (e) error de Joi real (`Joi.object({a: Joi.number()}).validate({a:'x'}).error`) → 400 con `details` arreglo.
  - A-12: `process.env.NODE_ENV = 'development'` antes del require; `new Error('SELECT * FROM Planograma WHERE id = 1')` → 500 «Error interno del servidor»; el texto del cuerpo no contiene `SELECT`.
  - A-13: `err.status = 'ECONNRESET'` y `err.status = 302` → 500 JSON (`content-type` incluye `application/json`), sin lanzar.
  - A-14: ruta que hace `res.write('x')` y luego `next(err)` → no hay `ERR_HTTP_HEADERS_SENT` (espiar `console.error` y que no aparezca ese código; la respuesta termina).
  - A-15: `{status:502, code:'server_error', message:'upstream openai detalle interno'}` → 500 `INTERNAL_ERROR`; el cuerpo no contiene `detalle interno`.
  - 504 `GATEWAY_TIMEOUT` con mensaje propio → se conserva status 504 y `message`.
  - A-16 (parte handler): espiar `console.error` con `t.mock.method(console, 'error')`; petición a `/ruta?token=jwt-prueba-secreto` con header `Authorization: Bearer jwt-prueba-secreto` que produce un 503 → `util.inspect(args)` contiene `/ruta` y **no** contiene `jwt-prueba-secreto` ni `Bearer `.
- **Depende de**: —

### T2 — OpenAI y Blob: causa en `cause`
- **Archivos**: modificar `back/src/agents/openaiClient.js`, `back/src/infrastructure/storage/blobClient.js` · ampliar `back/test/agents/openaiClient.test.js` · crear `back/test/infrastructure/blobClient.test.js`
- **Qué hacer**: en ambos `errorServicioNoDisponible(mensaje, causa)`:
  `const err = causa ? new Error(mensaje, { cause: causa }) : new Error(mensaje); err.status = 503; err.code = 'SERVICE_UNAVAILABLE'; return err;`
  (sin `details`). `vozClient.js` no se toca (reutiliza el de `openaiClient`). Mensajes existentes se conservan (ya son fijos).
- **Criterios de aceptación**:
  - [ ] `grep -n "details" back/src/agents/openaiClient.js back/src/infrastructure/storage/blobClient.js` sin asignaciones `err.details`.
  - [ ] `err.cause` es la causa original.
- **Pruebas**:
  - A-09 (`openaiClient.test.js`): `t.mock.method(obtenerCliente().chat.completions, 'create', async () => { throw new Error('401 Incorrect API key provided: sk-proj-****abcd'); })`;
    llamar `completarConArchivo(...)` (mismos argumentos que la prueba existente), capturar el error, pasarlo por el `errorHandler` en una app mínima:
    503 sin `details`, el cuerpo no contiene `sk-`; `err.cause.message` contiene `Incorrect API key`. Repetir con
    `obtenerCliente().audio.transcriptions.create` (transcribir de `vozClient`) y `obtenerCliente().audio.speech.create` (TTS);
    revisar en `back/src/agents/voz/vozClient.js` los nombres exactos de las funciones exportadas y de los métodos del SDK que usan.
  - A-10 (`blobClient.test.js`): `process.env.AZURE_STORAGE_CONNECTION_STRING` con una cadena falsa válida
    (`DefaultEndpointsProtocol=https;AccountName=cuentaprueba;AccountKey=QUJD;EndpointSuffix=core.windows.net`); mock de
    `BlobServiceClient.prototype.getContainerClient` (o del método que use `subir`) para que lance `new Error('cuentaprueba.blob.core.windows.net no responde')`;
    `subir(...)` rechaza 503 sin `details`; por el handler, el cuerpo no contiene `cuentaprueba`.
- **Depende de**: T1

### T3 — CAO: timeouts, falla cerrada, cuerpo no JSON → 503, keepalive seguro
- **Archivos**: modificar `back/src/infrastructure/cao/caoAuthClient.js` · ampliar `back/test/infrastructure/caoAuthClient.test.js` · crear `back/test/http/autenticacionCao.test.js`
- **Qué hacer**:
  1. `const TIMEOUT_CAO_MS = 5000;` y `const MENSAJE_CAO_NO_DISPONIBLE = 'No se pudo validar la sesión: CAO no está disponible';`
  2. `errorServicioNoDisponible(causa)` → `new Error(MENSAJE_CAO_NO_DISPONIBLE, { cause: causa })` + `status 503` + `code 'SERVICE_UNAVAILABLE'`; sin `details`.
  3. `consultarCao(token)`:
     ```js
     const signal = AbortSignal.timeout(TIMEOUT_CAO_MS);
     let response;
     try { response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal }); }
     catch (err) { throw errorServicioNoDisponible(err); }
     if ([502, 503, 504].includes(response.status)) throw errorServicioNoDisponible(new Error(`CAO status ${response.status}`));
     if (!response.ok) throw errorNoAutenticado('Sesión inválida o sin acceso al módulo');   // sin cambio (401/500 de CAO)
     let texto;
     try { texto = await response.text(); } catch (err) { throw errorServicioNoDisponible(new Error(`cuerpo ilegible (${err.name})`)); }
     let cuerpo;
     try { cuerpo = JSON.parse(texto); } catch (err) { throw errorServicioNoDisponible(new Error(`cuerpo ilegible (${err.name})`)); }
     if (cuerpo === null || typeof cuerpo !== 'object' || Array.isArray(cuerpo)) throw errorServicioNoDisponible(new Error('cuerpo de CAO no es un objeto'));
     if (respuestaIndicaInvalido(cuerpo)) throw errorNoAutenticado('Sesión inválida o sin acceso al módulo');
     return cuerpo;
     ```
     (El texto vacío cae en `JSON.parse('')` → 503. Se elimina el fallback `cuerpo = { mensaje: texto }`.)
  4. `validarToken` sin cambios de lógica: `cache.set` solo ocurre si `consultarCao` resolvió.
  5. `mantenerSesionActiva(token)`: agregar `signal: AbortSignal.timeout(TIMEOUT_CAO_MS)` al `fetch` **dentro** del `try` existente;
     el `catch` queda: `ultimoKeepAlive.delete(token); console.warn('[caoAuthClient] No se pudo enviar el keepalive a CAO:', err?.name, err?.message);`
     No tocar `cache` en el `catch`. La función nunca relanza.
  6. `module.exports = { validarToken, mantenerSesionActiva, mapearUsuario, TIMEOUT_CAO_MS };` (comentario: constantes y `mapearUsuario` solo para pruebas).
  7. `autenticacion.js` no cambia.
- **Criterios de aceptación**:
  - [ ] Timeout, corte, cuerpo ilegible, cuerpo vacío/no JSON/no objeto con 200 → 503 con el mensaje fijo, nunca 401, nunca cacheado.
  - [ ] Keepalive: nunca rechaza; tras fallo se puede reintentar; el token sigue cacheado.
  - [ ] Ningún log incluye el token.
- **Pruebas**:
  - `caoAuthClient.test.js` (directas al módulo):
    - A-01: `fetch` cuelga; vencer la señal → `validarToken(t1)` rechaza `{status:503, code:'SERVICE_UNAVAILABLE'}`, sin `details`, `err.cause.name === 'TimeoutError'`;
      `AbortSignal.timeout` registró `5000`; una segunda llamada con `t1` vuelve a llamar a `fetch` (no quedó en caché).
    - A-02: `fetch` resuelve `{ ok: true, status: 200, text: () => new Promise((_, rej) => signal.addEventListener('abort', () => rej(signal.reason))) }` (capturar `init.signal`) → 503, no cacheado.
    - A-03: JWT `t3` con payload `{ user: '999999' }` (base64url) y `fetch` → `{ ok: true, status: 200, text: async () => '<html>Mantenimiento</html>' }` → 503;
      repetir con `''`, `'[]'` y `'null'` → 503.
    - Regresión: 200 con el `cuerpo()` válido de las pruebas existentes → usuario `100702`; 401 de CAO → 401; 503 de CAO → 503 con mensaje fijo (sin `503` en `message`).
    - A-04: `fetch` del keepalive cuelga; vencer → `await mantenerSesionActiva(t4)` resuelve `undefined`; registrar un listener
      `process.on('unhandledRejection', fn)` durante la prueba y verificar que no se llamó (quitarlo al final); antes, `validarToken(t4)` con
      un `fetch` válido lo dejó cacheado y después de la falla `validarToken(t4)` no llama a `fetch`; una segunda `mantenerSesionActiva(t4)`
      sí llama a `fetch`; `util.inspect` de los argumentos de `console.warn` no contiene `t4`.
    - A-19 (CAO): `AbortSignal.timeout` recibe `5000` en validar y en keepalive.
  - `back/test/http/autenticacionCao.test.js` (app mínima: `autenticacion` + handler que hace `res.json(req.usuario)` y cuenta invocaciones + `errorHandler`):
    - A-01/A-03 por HTTP: con CAO colgado (vencer la señal) y con 200 HTML → 503 `{code:'SERVICE_UNAVAILABLE', message: MENSAJE fijo}`, el handler **no** se ejecutó y el cuerpo no contiene `999999`.
    - A-16 (CAO): JWT `jwt-prueba-secreto` (con la forma `a.b.c`); con `console.error`/`console.warn` espiados, ningún argumento inspeccionado contiene el JWT ni `Bearer `.
- **Depende de**: T1

### T4 — CATI `tokenManager`: exchange con timeout de 5 s y mensajes fijos
- **Archivos**: modificar `back/src/infrastructure/cati/tokenManager.js` · crear `back/test/infrastructure/catiClient.test.js` (compartido con T5; casos del exchange aquí)
- **Qué hacer**:
  1. `const TIMEOUT_EXCHANGE_MS = 5000;` `const MENSAJE_CATI_NO_DISPONIBLE = 'CATI no está disponible en este momento';`
  2. `errorServicioNoDisponible(causa)` → `new Error(MENSAJE_CATI_NO_DISPONIBLE, causa ? { cause: causa } : undefined)` + 503; sin `details`.
  3. `intercambiarToken(tokenCAO)`: `const signal = AbortSignal.timeout(TIMEOUT_EXCHANGE_MS);` en el `fetch`; `catch (err)` → `errorServicioNoDisponible(err)`;
     `!response.ok` → `errorServicioNoDisponible(new Error(\`CATI status ${response.status} en el exchange\`))` (también 401/403);
     `let body; try { body = await response.json(); } catch (err) { throw errorServicioNoDisponible(new Error(\`cuerpo ilegible (${err.name})\`)); }`;
     sin `accessToken` → `errorServicioNoDisponible(new Error('exchange sin accessToken'))`.
  4. `errorSinSesion` (401) sin cambios.
  5. `module.exports = { obtenerAccessToken, TIMEOUT_EXCHANGE_MS };`
- **Criterios de aceptación**:
  - [ ] Todo fallo del exchange es 503 con el mensaje fijo y la causa en `cause`; el `SyntaxError` nunca llega a `cause`.
- **Pruebas** (`catiClient.test.js`, dentro de `ejecutarConContexto({ tokenCAO: '<jwt único por prueba>' }, fn)` de `back/src/infrastructure/http/contextoSolicitud.js`; se ejercita por `catiClient.get('/Jerarquia/Area')`, no por `obtenerAreas`, para no tocar la caché de jerarquía):
  - A-05: el primer `fetch` (exchange) rechaza `new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 10.20.12.9:443') })` →
    503; por el handler, el cuerpo no contiene `10.20.12.9` ni `details`; `err.cause` es el `TypeError`.
  - A-07 (exchange): exchange responde `{ ok:false, status:401 }` y luego `403` → 503, nunca 401.
  - C-04 b: exchange responde `{ ok:true, status:200, json: async () => { throw new SyntaxError('Unexpected token e in JSON at position 0 "eyJhbGciOi..."'); } }` → 503;
    `util.inspect(err)` no contiene `eyJhbGciOi`.
  - A-19 (exchange): `AbortSignal.timeout` recibió `5000` para la llamada a `/Auth/exchange` (identificar por la URL del `fetch` falso).
- **Depende de**: T1

### T5 — CATI `solicitar` y stock en lote: timeout por defecto, cuerpo en `try`, mensajes fijos
- **Archivos**: modificar `back/src/infrastructure/cati/catiClient.js` · ampliar `back/test/infrastructure/catiClient.test.js`
- **Qué hacer**:
  1. `const TIMEOUT_CATI_POR_DEFECTO_MS = 10_000;` `const MENSAJE_CATI_NO_DISPONIBLE = 'CATI no está disponible en este momento';`
  2. `errorServicioNoDisponible({ causa, catiStatus } = {})` → `new Error(MENSAJE_CATI_NO_DISPONIBLE, causa ? { cause: causa } : undefined)`, 503,
     `if (catiStatus !== undefined) err.catiStatus = catiStatus;` sin `details`. Actualizar sus llamadas (ya no reciben mensaje).
  3. `solicitar(metodo, path, { params = {}, body, timeoutMs } = {})`:
     - Quitar `AbortController`, `setTimeout`, `clearTimeout` y el `finally`.
     - `const signal = AbortSignal.timeout(timeoutMs ?? TIMEOUT_CATI_POR_DEFECTO_MS);` en el `fetch`.
     - `catch (err)` del fetch → `errorServicioNoDisponible({ causa: err })`.
     - `404 → null` sin cambio.
     - `!response.ok` → `errorServicioNoDisponible({ causa: new Error(\`CATI status ${response.status} en ${path}\`), catiStatus: response.status })`.
     - `try { return await response.json(); } catch (err) { throw errorServicioNoDisponible({ causa: new Error(\`cuerpo ilegible (${err.name}) en ${path}\`) }); }`
     - Actualizar el JSDoc: timeout por defecto 10 s.
  4. `obtenerStockSapBulk` (~l. 604-614): el `console.warn` pasa a `('[catiClient] Falló una consulta de stock en lote a CATI:', fallo?.name, fallo?.message)`;
     el `throw` pasa a `errorServicioNoDisponible({ causa: fallo ?? new Error(\`Sin inventario de CATI para ${faltantes} SKUs\`), catiStatus: fallo?.catiStatus })`.
  5. No cambiar `obtenerProducto` (`catiStatus === 400 → null`), `listarSkusPorJerarquia`, `consultarLoteStock` ni los `timeoutMs` explícitos (5000 búsqueda/producto/stock/ficha, `TIMEOUT_SKUS_JERARQUIA_MS`, `TIMEOUT_STOCK_BULK_MS`).
  6. Agregar `TIMEOUT_CATI_POR_DEFECTO_MS` al `module.exports` (comentario: solo para pruebas).
- **Criterios de aceptación**:
  - [ ] Toda llamada a CATI tiene señal de timeout; sin `timeoutMs` es 10000.
  - [ ] Ningún mensaje público de CATI contiene status, ruta ni texto de la causa; `catiStatus` sigue disponible para `obtenerProducto`.
  - [ ] `stockEnCurso` y `skusEnVuelo` se liberan también tras un timeout.
- **Pruebas** (`catiClient.test.js`; el `fetch` falso responde el exchange con `{ ok:true, status:200, json: async () => ({ accessToken: 'x.y.z' }) }` y la segunda llamada según el caso):
  - A-06: CATI responde `{ ok:false, status:500 }` en `/Jerarquia/Area` → por el handler, cuerpo `{code:'SERVICE_UNAVAILABLE', message: fijo}`,
    `Object.keys(cuerpo.error)` es `['code','message']`, el texto no contiene `/Jerarquia`, `500` ni `catiStatus`.
  - A-07 (`solicitar`): 401 y 403 de CATI → 503.
  - A-08: `obtenerStockSapBulk(['SKU-A'])` con la respuesta del lote `{ ok:true, status:200, json: async () => { throw new SyntaxError('Unexpected token < in JSON') } }` → 503 con mensaje fijo;
    el cuerpo HTTP no contiene `Unexpected token` ni `is not valid JSON`; una segunda llamada inmediata no queda colgada (el SKU no sigue en `stockEnCurso`).
  - A-19: `catiClient.get(path)` sin `timeoutMs` → `AbortSignal.timeout` recibe `10000`; `catiClient.get(path, {}, { timeoutMs: 5000 })` → `5000`.
  - A-20: `catiClient.get` sin `timeoutMs`, `fetch` cuelga; vencer la señal → rechaza 503 con mensaje fijo y la prueba termina.
  - Regresión: `404 → null`; `obtenerProducto` con 400 de CATI → `null`.
  - A-16 (CATI): con `console.error`/`console.warn` espiados y la petición pasando por el handler (caso A-05 y A-06), `util.inspect` de los argumentos no contiene `CLAVE-PRUEBA-XYZ`, el JWT de prueba ni `Bearer `; sí contiene `ECONNREFUSED` (A-05) y la ruta sin query.
- **Depende de**: T4

### T6 — `trust proxy` y `vozLimiter` por usuario
- **Archivos**: modificar `back/src/infrastructure/http/app.js`, `back/src/infrastructure/http/middlewares/rateLimit.js` · ampliar `back/test/http/rateLimitUsuario.test.js` · crear `back/test/http/trustProxy.test.js`
- **Qué hacer**:
  1. `app.js`: inmediatamente después de `const app = express();`:
     ```js
     // H7: App Service tiene un solo proxy delante. Número, nunca `true` (confiaría en XFF falsificado).
     // Si se agrega Front Door, Application Gateway o APIM, subir el número de saltos.
     app.set('trust proxy', 1);
     ```
  2. `rateLimit.js`: eliminar `crearLimiter`; `const vozLimiter = crearLimiterPorUsuario({ windowMs: 60 * 1000, limit: 30, mensaje: 'Demasiadas solicitudes, intenta de nuevo en unos segundos' });`
     conservar el comentario del dictado; cabecera: «Limitadores de peticiones por usuario (`req.usuario.numeroEmpleado`): voz, consolidado, productos por planograma y agente extractor. Ninguno usa la IP.»
     Conservar `validate: { xForwardedForHeader: false }`. Exportaciones sin cambios.
  3. Verificar que `voz.routes.js` monta `vozLimiter` después de `autenticacion` y `requiereAnalista` (ya es así: `routes/index.js:21`, `voz.routes.js:13-16`); no tocar.
- **Criterios de aceptación**:
  - [ ] `require('../../src/infrastructure/http/app').get('trust proxy') === 1` (estricto).
  - [ ] `grep -rn "crearLimiter(" back/src` sin resultados; `grep -rn "req\.ip" back/src` sin resultados.
- **Pruebas**:
  - A-17 (`rateLimitUsuario.test.js`): ruta `/voz` con `vozLimiter` en la app de prueba existente: 30 peticiones de A → 200, la 31.ª → 429 `RATE_LIMITED`;
    B → 200; A enviando un `X-Forwarded-For` distinto en cada petición (con `app.set('trust proxy', 1)` en la app de prueba) sigue en 429.
  - A-18 (`trustProxy.test.js`): fijar `NODE_ENV='test'`, `CAO_BASE_URL`, `FILTRO_TIENDA='bloquear'` (como `back/test/http/filtroTienda.test.js`), requerir `app.js`
    (reemplazar en `require.cache` los módulos de BD si `filtroTienda.test.js` lo hace; seguir ese patrón);
    `assert.strictEqual(app.get('trust proxy'), 1)`; `GET /api/v1/health` con `X-Forwarded-For: 1.2.3.4:5678, 5.6.7.8` → 200, sin errores en `console.error`.
- **Depende de**: —

### T7 — Postman: 503 sin `details`
- **Archivos**: modificar `postman/planogramas-import.postman_collection.json` (único archivo editable de `postman/`)
- **Qué hacer**: en la petición «503 - SKU con formato invalido no reconocido por CATI» (cerca de la línea 15207) agregar a sus pruebas:
  `pm.test('503 sin details y con mensaje fijo', () => { const e = pm.response.json().error; pm.expect(e.code).to.eql('SERVICE_UNAVAILABLE'); pm.expect(e).to.not.have.property('details'); pm.expect(e.message).to.eql('CATI no está disponible en este momento'); });`
  En las peticiones «200 o 503» del consolidado (cerca de 20865, 20909, 21560), en la rama 503 agregar `pm.expect(body.error).to.not.have.property('details');`.
  Seguir `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md`. JSON válido (`node -e "JSON.parse(require('fs').readFileSync('postman/planogramas-import.postman_collection.json','utf8'))"`).
- **Criterios de aceptación**:
  - [ ] Las aserciones nuevas existen y el JSON parsea.
- **Pruebas**: corrida manual de la carpeta de catálogo/stock en DEV cuando se publique (no bloquea esta rama).
- **Depende de**: T5

### T8 — Commit de código
- **Qué hacer**: un commit con T1–T7 tras `npm test` en verde (`fix: errores 5xx sin detalle externo, timeouts de CAO/CATI y trust proxy (H4, H5, H7)`). Sin tocar docs en este commit.
- **Depende de**: T1–T7

### T9 — Documentación (commit aparte)
- **Archivos**: modificar `Arquitectura/DESPLIEGUE_AZURE.md`, `Arquitectura/ESTRUCTURA_BACKEND.md`, `Arquitectura/ESTADO_MODULOS.md`, `Arquitectura/DEUDA_TECNICA.md`
- **Qué hacer**:
  1. **`DESPLIEGUE_AZURE.md`**, fila `NODE_ENV` (~l. 189): reemplazar «Con `development` los errores 500 devuelven `details` con el mensaje interno; nunca usar ese valor en prod.» por
     «Ya no cambia las respuestas de error: ningún 5xx devuelve `details` en ningún ambiente (H4, plan `2026-12-02-hardening-back`); `development` solo habilita `/pruebas` junto con `PRUEBAS_HABILITADAS`, por eso nunca se usa en prod.»
     Agregar en la sección de configuración del App Service (o en «lo que nunca se debe hacer»): «El API usa `trust proxy = 1` porque el navegador llama directo a `*.azurewebsites.net`. Si se pone Front Door, Application Gateway, APIM o un backend enlazado de la SWA delante, hay que subir ese número en `back/src/infrastructure/http/app.js` antes de publicar.»
  2. **`ESTRUCTURA_BACKEND.md`**: nueva sección «Errores y servicios externos» después de «Reglas de dependencia (arquitectura hexagonal)» (~l. 134-143), con:
     - Forma de error; los 5xx son siempre `{ error: { code, message } }`; solo `SERVICE_UNAVAILABLE`, `GATEWAY_TIMEOUT` y `EXPORTACION_EN_CURSO` exponen su `message`; cualquier otro 5xx → 500 genérico. Agregar un código 5xx nuevo exige sumarlo a `CODIGOS_5XX_PUBLICOS` en `errorHandler.js`.
     - Clientes externos: `new Error(mensajeFijo, { cause })`; nunca `details` ni interpolar status, ruta, host o el mensaje de la causa; toda llamada con `AbortSignal.timeout` que cubra también la lectura del cuerpo; un fallo de lectura/parseo → 503 con una causa sin el texto del `SyntaxError`.
     - Logs: solo `console.*` con el error (nunca `JSON.stringify(err.cause)`, ni headers, body, query, `originalUrl`, tokens o `env.*`).
     - `trust proxy = 1`: (a) si se usa `req.ip`, normalizarlo quitando el `:puerto` de IPv4 (App Service envía `ip:puerto` en `X-Forwarded-For`); (b) no armar URLs absolutas ni decisiones de seguridad con `req.hostname`, `req.protocol` o `req.secure`.
     - Limitadores: siempre `crearLimiterPorUsuario`, montados después de `autenticacion`.
     - En el árbol (~l. 51), el comentario de `catiClient.js` puede quedar; agregar `tokenManager.js` si no aparece.
  3. **`ESTADO_MODULOS.md`**: en el apartado de `catalogo`/`jerarquia` (~l. 16-22) agregar: «Timeouts de CATI: 10 s por defecto en `solicitar` (jerarquía), 5 s en búsqueda, producto, stock y ficha, 30 s en SKUs por jerarquía, 10 s en stock en lote y 5 s en el exchange de token. Todo fallo → 503 «CATI no está disponible en este momento»; la causa solo va al log.» Si hay apartado de autenticación/CAO, agregar «validar_token y keepalive con timeout de 5 s; un 200 con cuerpo no JSON es 503».
  4. **`DEUDA_TECNICA.md`** (tabla y sección «Detalle»; fecha de cierre = la del commit):
     - **DT-15**, **DT-47**, **DT-84** → estado `Resuelta (AAAA-MM-DD, plan \`2026-12-02-hardening-back\`)`; en sus detalles, una línea con cómo se resolvió (timeouts con `AbortSignal.timeout` + `cause`; `trust proxy = 1` y `vozLimiter` por usuario).
     - **DT-55**: reemplazar en el detalle «Aceptado: el token es de servicio (`tokenManager`), no se mezclan identidades.» por «Aceptado. El token de CATI es por usuario (exchange del JWT de CAO): la promesa en vuelo comparte el resultado obtenido con el token del primer usuario. El catálogo no depende del usuario, así que no hay fuga de datos, pero un 401/403 de CATI para ese usuario se propaga como 503 a los demás que esperaban la misma clave.» Estado sin cambio.
     - **DT-09** → estado `Absorbida por DT-121 (H9)`; **DT-16** → estado `Absorbida por DT-122 (H10)`.
     - Filas nuevas (Detectada: `2026-12-02 · plan \`2026-12-02-hardening-back\``; estado `Abierta`):

       | ID | Título | Sev. | Área |
       |---|---|---|---|
       | DT-105 | `tokenManager.obtenerAccessToken` no deduplica el exchange en vuelo: con caché fría, las 3 búsquedas de catálogo en paralelo hacen 3 exchanges por usuario | Baja | back |
       | DT-111 | Sin limitador antes de `autenticacion`: cada JWT inválido distinto genera una llamada a `validar_token` de CAO (solo se cachean los válidos); con `trust proxy = 1` ya es viable un limitador por IP previo (normalizando `ip:puerto`) | Media | back |
       | DT-112 | `evidencias.controller.js:64` hace `stream.pipe(res)` sin escuchar `'error'` del stream de Blob: un corte de Azure a mitad de la descarga lanza una excepción no capturada y tumba el proceso. Usar `stream.pipeline` y registrar el error | Media | back |
       | DT-113 | Azure Blob sin timeout por intento (`retryOptions.tryTimeoutInMs`): subida o descarga de evidencias pueden colgarse hasta el corte de 230 s de App Service | Baja | back |
       | DT-114 | `mapearUsuario` completa `numeroEmpleado` y `nombre` con claims del JWT sin verificar cuando el 200 de CAO no trae `user`/`username`; exigir `user` cuando se confirme que siempre viene | Baja | back |
       | DT-115 | H3b — Token de sesión en cookie `HttpOnly` en vez de almacenamiento del navegador. Espera dominio propio bajo cemaco.com o backend enlazado de la SWA (plan Standard). Al migrar, el logout limpia la cookie y los cachés del back (SIP-02) | Media | front · back · infra |
       | DT-121 | H9 — CI/CD: OIDC separado por ambiente, `environment: produccion` con aprobación, acciones fijadas a SHA y `npm ci --omit=dev` en PROD (absorbe DT-09) | Media | CI |
       | DT-122 | H10 — Cuerpos grandes antes de autenticar: `express.json` (8/12/21 MB) parsea antes de `autenticacion` (absorbe DT-16; distinto de DT-111) | Media | back |
       | DT-123 | H11 — SAS de subida: solo permiso `c` (crear), vigencia corta y revisión de los primeros bytes del archivo subido | Media | back |
       | DT-124 | H12 — Concurrencia de cambios de estado de versión y archivar piloto sin reasignar sus tiendas (relacionada con DT-20 y DT-98) | Media | back |
       | DT-125 | H13 — Tope de SKUs en `importar-layout` y validación de `..` en los valores que se envían a CATI | Baja | back |

     - En «Detalle», una sección `### DT-105, DT-111 a DT-115 y DT-121 a DT-125 — Hardening back (H4/H5/H7) y backlog de la auditoría` con una viñeta por ID (el texto de la tabla ampliado si hace falta) y la referencia a `DECISIONES-FASE9.md` §«Hardening aprobado (2026-11-30)» para H3b y H9–H13.
     - **Numeración**: DT-106..DT-110 son de `seg/hardening-front-ci`; **DT-116..DT-120 quedan reservadas** para esa rama. Antes de escribir, comprobar en `develop` y en `seg/hardening-front-ci` (`git show seg/hardening-front-ci:Arquitectura/DEUDA_TECNICA.md | grep -o "DT-1[0-9][0-9]"`) que DT-115 y DT-121..DT-125 siguen libres; si la otra rama ya pasó de DT-120, avisar al coordinador en lugar de renumerar por cuenta propia.
  5. Commit `docs: hardening back H4/H5/H7 — convención de errores 5xx, timeouts, trust proxy y deuda DT-105, DT-111 a DT-115, DT-121 a DT-125`.
- **Criterios de aceptación**:
  - [ ] `DESPLIEGUE_AZURE.md` ya no dice que `development` devuelve `details`.
  - [ ] DT-15, DT-47, DT-84 resueltas; DT-55 con justificación nueva; DT-09 y DT-16 absorbidas; 11 filas nuevas con detalle.
  - [ ] Commit de docs separado del de código.
- **Depende de**: T8

### T10 — Verificaciones de cierre (sin archivos)
- `grep -rn "details = causa\|fallo?.message\|err.details = c" back/src` → sin resultados.
- `grep -rn "crearLimiter(\|req\.ip\b\|trust proxy', true" back/src` → sin resultados.
- `grep -rn "timeoutMs" back/src/application back/src/infrastructure/http` → sin resultados (C-13).
- `grep -rn "NODE_ENV" back/src/infrastructure/http/middlewares/errorHandler.js` → sin resultados.
- **Depende de**: T8

## Verificación final

- `cd back && npm test` (incluye los archivos nuevos: `test/http/errorHandler.test.js`, `test/http/autenticacionCao.test.js`,
  `test/http/trustProxy.test.js`, `test/infrastructure/catiClient.test.js`, `test/infrastructure/blobClient.test.js`).
- Front: sin cambios (no hace falta correr su suite salvo que el revisor lo pida).
- Postman: aserciones nuevas en catálogo/stock (503) y consolidado (rama 503); corrida en DEV al publicar.
- Prueba manual local (`npm run dev` con `.env` de DEV, sin leerlo ni editarlo): (1) apagar la VPN o apuntar a una red sin CATI →
  la pantalla de jerarquía muestra «CATI no está disponible en este momento» tras ≤ 15 s (exchange 5 + 10) y la respuesta en la
  pestaña Red no trae `details`; (2) provocar un 500 (p. ej. id inválido en una ruta que llegue a SQL) → cuerpo «Error interno del
  servidor» sin `details` y el error completo en la consola del servidor.

## Riesgos

- CAO responde 200 con cuerpo vacío o no JSON en algún caso legítimo → hoy autenticaba con claims; ahora da 503 a todos.
  Mitigación: la forma confirmada de `validar_token` siempre trae objeto; el 503 se ve en el log `[errorHandler]` con
  `cause: cuerpo ilegible`/`no es un objeto` y se diagnostica de inmediato en DEV antes de PROD.
- Timeout de 10 s demasiado corto para alguna jerarquía de CATI lenta → 503 donde antes esperaba. Mitigación: las llamadas
  lentas conocidas ya tienen su `timeoutMs` (30 s SKU por jerarquía); el log muestra `TimeoutError` y la ruta.
- Más líneas de log con CATI caído (una por 5xx). Aceptado: útil para diagnóstico.
- Se agrega en el futuro un 5xx con código propio y su mensaje se vuelve genérico sin querer. Mitigación: regla en
  `ESTRUCTURA_BACKEND.md` (T9) y prueba de A-15.
- Colisión de numeración de deuda con `seg/hardening-front-ci`. Mitigación: reserva DT-116..DT-120 y verificación previa en T9.
- `trust proxy = 1` deja de ser correcto si infraestructura agrega Front Door/APIM (H14 está en infraestructura). Mitigación:
  nota en `DESPLIEGUE_AZURE.md` y en `app.js`.

## Preguntas abiertas

Ninguna que bloquee. Para que David lo confirme al aprobar:
1. Severidades propuestas del backlog (H3b, H9, H10, H11, H12 = Media; H13 = Baja) y que DT-09/DT-16 queden **absorbidas** por
   DT-121/DT-122 en lugar de duplicarse.
