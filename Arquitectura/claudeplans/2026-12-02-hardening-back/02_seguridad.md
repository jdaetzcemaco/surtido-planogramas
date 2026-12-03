# 02 — Seguridad e integridad · Hardening back H4 · H5 · H7

Commit base `f7be696` · rama `seg/hardening-back`. Entradas: `00_solicitud.md` (con preguntas resueltas) y
`01_arquitectura.md`. Revisado el código citado por fragmentos; no se leyó `back/.env`.

## 1. Superficie afectada

- **Endpoints**: todos los de `/api/v1` detrás de `autenticacion` (validar_token y keepalive de CAO en cada petición);
  todo lo que consulta CATI (catálogo 08, jerarquía 11, consolidado 21, implementación 16, agentes); adjuntos/evidencias
  (Blob); `/voz/*` (limitador) y agentes (OpenAI). Sin endpoints nuevos.
- **Archivos**: `middlewares/errorHandler.js`, `middlewares/rateLimit.js`, `http/app.js`, `cao/caoAuthClient.js`,
  `cati/catiClient.js`, `cati/tokenManager.js`, `storage/blobClient.js`, `agents/openaiClient.js` (y por reutilización
  `agents/voz/vozClient.js`).
- **Tablas**: ninguna. **Permisos/tiendas**: no cambian; el riesgo de acceso es solo de autenticación (que un fallo de
  CAO nunca deje pasar una petición).
- **Secretos en juego**: JWT de CAO del usuario (header `Authorization` a CAO y cuerpo `tokenCemacoAllInOne` del exchange),
  `accessToken` de CATI, `x-api-key` de CATI, API key de OpenAI, secreto efímero `ek_` de Realtime, connection string /
  SharedKey de Storage y URLs SAS.

### Respuestas a §10 del arquitecto

1. **Causas en el log**: verificado en `node_modules`.
   - `fetch` (undici): `TypeError: fetch failed` con `cause` de red (`ECONNREFUSED 10.20.12.9:443`, `ConnectTimeoutError`).
     No lleva headers ni cuerpo de la petición.
   - `AbortSignal.timeout`: `DOMException TimeoutError` con texto fijo.
   - `RestError` de Azure (`@typespec/ts-http-runtime`, vía `@azure/core-rest-pipeline` 1.24.0): `request` y `response`
     no son enumerables y el `[util.inspect.custom]` pasa todo por el `Sanitizer`, que redacta los headers (incluido
     `Authorization: SharedKey …`) y los query params fuera de la lista permitida (incluido `sig`). `console.error`
     usa `util.inspect`, que respeta ese custom también cuando el `RestError` va anidado en `cause`. Las llamadas del
     servidor usan SharedKey de la connection string, no SAS. **Aceptable**, con la condición de C-04 (solo
     `console.*`/`util.inspect`, nunca `JSON.stringify(err.cause)` ni copiar `err.cause.request`).
   - `APIError` de OpenAI 6.48.0: el `message` puede traer la key **enmascarada** (`sk-…abcd`) y `headers` son de la
     **respuesta** (incluyen `openai-organization`/`openai-project`). Aceptable en el log interno; nunca en la respuesta
     HTTP (C-01, C-05).
   - Un riesgo residual: un `SyntaxError` de `response.json()` incluye los primeros caracteres del cuerpo. Si el
     exchange de CATI devuelve un cuerpo truncado, el log podría traer un fragmento del `accessToken`. Es de severidad
     Menor (C-04 b).
2. **Rama `err.status` con terceros**: sí, hay que endurecerla (C-05). Un 5xx cuyo `code` no esté en la lista
   permitida de la app debe responder con un mensaje genérico. Además, el handler nunca debe lanzar: un `status` no
   numérico haría que `res.status()` lance y el `finalhandler` de Express, con `NODE_ENV=development` (DEV en Azure),
   respondería con el **stack en HTML**.
3. **Mensajes fijos**: aprobados los dos propuestos. `catiStatus` y `cause` no se serializan, porque el handler arma
   el cuerpo campo por campo (C-03). Queda cubierto por la prueba A-06.
4. **`trust proxy = 1`**: correcto con la respuesta P1 (no hay nada delante además del front end de App Service).
   - El valor debe ser el número `1`, nunca `true`.
   - Además de `req.ip`, con `trust proxy` activo Express toma `X-Forwarded-Proto` y `X-Forwarded-Host` para
     `req.protocol`, `req.secure` y `req.hostname`. Hoy nada los usa. La regla de `ESTRUCTURA_BACKEND.md` debe
     prohibir armar URLs absolutas con ellos, por riesgo de inyección de host (C-11).
5. **Cupo de `/voz`**: 30/min por usuario alcanza para el dictado (~22/min) más el TTS de las respuestas. Hoy el
   cupo de 30/min por IP se comparte, en la práctica, entre **todos** los usuarios (la IP es la del proxy), así que el
   cambio solo afloja el límite por persona. Se mantiene una sola instancia; si en piloto aparece un 429 legítimo, se
   separa el TTS.

## 2. Controles requeridos

| # | Severidad | Control | Dónde | Cómo se verifica |
|---|---|---|---|---|
| C-01 | **Bloqueante** | Ningún cliente externo pone la causa en `details` ni en `message`. Se usa `new Error(mensajeFijo, { cause })` en los **5** sitios (`caoAuthClient.js:35`, `catiClient.js:21`, `tokenManager.js:20`, `openaiClient.js:23`, `blobClient.js:18`). Los mensajes públicos no interpolan `status`, `path`, host ni `fallo.message`: `catiClient.js:78`, `catiClient.js:611` (`fallo?.message` → mensaje fijo), `caoAuthClient.js:107` y `tokenManager.js:253`. | los 5 clientes | A-05, A-06, A-08, A-09, A-10. Además, `grep -rn "details = causa\|fallo?.message" back/src` sin resultados |
| C-02 | **Bloqueante** | `errorHandler`: si el status final es ≥ 500, el cuerpo es exactamente `{ error: { code, message } }`, sin `details`, en **todas** las ramas (`err.status`, `STATUS_MAP`, 500 inesperado). Se elimina `isDev` y la dependencia de `NODE_ENV`. | `errorHandler.js:25-67` | A-11, A-12 |
| C-03 | **Bloqueante** | El cuerpo de error se arma campo por campo; nunca se hace spread de `err` ni se serializa `err.cause`, `err.catiStatus`, `err.stack` ni `err.request`. Las 4xx (Joi, `validacion.js`, `STATUS_MAP`, `erroresExportacion` 422) conservan `details`. | `errorHandler.js` | A-06 (claves del cuerpo `=== ['code','message']`) y A-11 (422 conserva `{filas, maximo}`; 400 de Joi conserva su arreglo) |
| C-04 | **Bloqueante** | **Logs sin secretos**. (a) El `console.error` de los 5xx registra `status`, `code`, `req.method`, `req.baseUrl + req.path` (sin query) y el `err` (con `cause` por `util.inspect`). Nunca registra `req.headers`, `req.body`, `req.query`, `req.originalUrl`, el token, `env.*` ni el `init` de `fetch`. Ningún `cause` se arma a mano con `{ url, headers }`; solo se pasa el error original o un `Error` con status y ruta. (b) Menor: en el exchange de CATI, un fallo de `response.json()` se envuelve con una causa sin el texto del `SyntaxError` (p. ej. `new Error('cuerpo no JSON')`), para no registrar fragmentos del `accessToken`. | `errorHandler.js`, `tokenManager.js`, `catiClient.js`, `caoAuthClient.js:191` | A-16: espiar `console.error`/`console.warn` y verificar que la salida de `util.inspect` de los argumentos no contiene el JWT de prueba, la `x-api-key` de prueba ni `Bearer` |
| C-05 | Importante | En `errorHandler`, el `message` de un error con status ≥ 500 solo se devuelve si `err.code` está en la lista permitida de la app (`SERVICE_UNAVAILABLE`, `EXPORTACION_EN_CURSO`); con cualquier otro valor se responde `INTERNAL_ERROR`/«Error interno del servidor» (o el status 503 con un mensaje genérico). Así, un `APIError` de OpenAI que escape sin envolver (`status` 500, `code: 'server_error'`) no filtra su texto. | `errorHandler.js:25` | A-15 |
| C-06 | Importante | **El `errorHandler` nunca lanza.** Se acepta `err.status` solo si es un entero entre 400 y 599; si no, se trata como 500 inesperado. Si `res.headersSent`, se llama `return next(err)` sin escribir (Express cierra la conexión sin enviar stack). | `errorHandler.js` | A-13, A-14 |
| C-07 | **Bloqueante** | **CAO falla cerrado.** En `consultarCao` van dentro de un `try` que lanza 503 tanto `fetch` (con `signal: AbortSignal.timeout(5000)`) como `response.text()`. La misma señal cubre la lectura del cuerpo. Un timeout, un corte o un error de lectura → 503. **Nunca** se tratan como 401 (el front cerraría la sesión) ni se autentican. No se escribe en `cache` en ningún camino de error. `autenticacion.js` no cambia: `next(err)` sin `req.usuario` ni contexto. | `caoAuthClient.js:94-126` | A-01, A-02 |
| C-08 | Importante | **200 de CAO con cuerpo no JSON → 503.** Hoy `JSON.parse` falla, deja `cuerpo = { mensaje: texto }`, `respuestaIndicaInvalido` devuelve `false` y el usuario se arma con los **claims sin verificar** del JWT (`mapearUsuario`, fallback `c.user`/`c.sub`), que además se cachea 2 min. Por ejemplo, una página HTML de un proxy o de mantenimiento con 200 autentica cualquier JWT con `user` falsificado (sin permisos, pero con identidad en `/auth/sesion`). Corrección: si el cuerpo no es un objeto JSON → `errorServicioNoDisponible(mensajeFijo, { cause })`. | `caoAuthClient.js:113-119` | A-03 |
| C-09 | **Bloqueante** | **El keepalive nunca rompe ni tumba el proceso.** `AbortSignal.timeout(5000)` va dentro del `try` existente. Ante un timeout o un error: `ultimoKeepAlive.delete(token)`, **no** `cache.delete(token)` (un timeout no es un 401), y un `console.warn` solo con `err.name`/`err.message`. La promesa nunca se rechaza, porque se dispara sin `await` desde `autenticacion.js:41` y un rechazo sin manejar terminaría el proceso de Node. | `caoAuthClient.js:168-193` | A-04 |
| C-10 | **Bloqueante** | **Timeouts de CATI.** `solicitar` usa `signal: AbortSignal.timeout(timeoutMs ?? 10000)` y mete `response.json()` en el `try` (un fallo de lectura o parseo → 503 con mensaje fijo). El exchange usa `AbortSignal.timeout(5000)` y su `response.json()` también entra al `try`. Cualquier status no OK de CATI (incluidos 401 y 403) sigue siendo **503**, nunca 401, para no cerrar la sesión del usuario por un problema entre servidores. Se mantiene el `404 → null` y el `catiStatus` interno que usa `obtenerProducto`. Ningún `stockEnCurso` ni `skusEnVuelo` queda colgado: hoy se liberan en `finally` (`catiClient.js:387`, `:568`), y con el timeout la promesa siempre termina. | `catiClient.js:48-84`, `tokenManager.js:237-266` | A-07, A-19, A-20 |
| C-11 | **Bloqueante** | `app.set('trust proxy', 1)`, con el número `1` y nunca `true`, justo después de `express()`. En `ESTRUCTURA_BACKEND.md` quedan dos reglas: (a) normalizar `req.ip` (quitar el `:puerto` de IPv4) antes de usarlo y (b) no armar URLs absolutas ni decisiones de seguridad con `req.hostname`, `req.protocol` o `req.secure`. | `app.js:16` | A-18 |
| C-12 | Importante | `vozLimiter = crearLimiterPorUsuario(...)` con 30/min y el mensaje estándar. Se elimina `crearLimiter` y se corrige la cabecera ("por IP"). Ningún limitador usa `req.ip` como clave. | `rateLimit.js:8-48` | A-17 |
| C-13 | Menor | Las constantes `TIMEOUT_*` se exportan solo para pruebas. No van a `env.js` ni se aceptan desde la petición (ningún `timeoutMs` sale de query o body). | los 3 clientes | Revisión del diff: `grep -rn "timeoutMs" back/src/application` sin resultados |

## 3. Pruebas de abuso (deben quedar en `back/test/**`)

Usar el método del §6 de `01_arquitectura.md`: mock de `AbortSignal.timeout` que devuelve una señal controlada, mock de
`globalThis.fetch` y un token distinto por prueba.

| # | Escenario | Resultado esperado |
|---|---|---|
| A-01 | `fetch` a validar_token nunca resuelve; se vence la señal | `validarToken` rechaza con `status 503`, `code SERVICE_UNAVAILABLE` y sin `details`. Por HTTP (app mínima con `autenticacion` + handler espía + `errorHandler`): 503, el handler **no** se ejecuta y la segunda llamada con el mismo token vuelve a llamar a `fetch` (no quedó en caché). `AbortSignal.timeout` se llamó con `5000` |
| A-02 | CAO responde 200 con headers, pero `text()` rechaza al vencer la señal | 503 (no 401, no autenticado, no cacheado) |
| A-03 | CAO responde 200 con `<html>Mantenimiento</html>` y el JWT trae `user: '999999'` en los claims | 503; `req.usuario` no se asigna; `/auth/sesion` no devuelve `999999` |
| A-04 | `fetch` del keepalive cuelga y se vence | `await mantenerSesionActiva(t)` resuelve `undefined`; ningún `unhandledRejection` (espía `process.on`); `validarToken(t)` cacheado sigue sin llamar a `fetch`; una segunda llamada a `mantenerSesionActiva(t)` sí vuelve a llamar a `fetch` (se borró `ultimoKeepAlive`). El `warn` no contiene el token |
| A-05 | El exchange de CATI rechaza con `TypeError('fetch failed', { cause: Error('connect ECONNREFUSED 10.20.12.9:443') })` | Cuerpo HTTP 503 sin `details` y sin `10.20.12.9`; `err.cause` es la causa |
| A-06 | `catiClient.get('/Jerarquia/Area')` y CATI responde 500 | `message` fijo; el cuerpo no contiene `/Jerarquia`, `500` ni `catiStatus`; `Object.keys(cuerpo.error)` es `['code','message']` |
| A-07 | CATI responde 401 o 403 en `solicitar` o en el exchange | 503, no 401 (el front no cierra la sesión) |
| A-08 | `obtenerStockSapBulk` con un lote cuyo `response.json()` lanza `SyntaxError` | 503 con mensaje fijo; el cuerpo no contiene `Unexpected token` ni `is not valid JSON` |
| A-09 | `openai.chat.completions.create` lanza un error con el mensaje `401 Incorrect API key provided: sk-proj-****abcd` (igual en `vozClient` transcribir y TTS) | 503 sin `details`; el cuerpo no contiene `sk-` |
| A-10 | `blobClient.subir` con un error de Azure cuyo `message` trae el nombre de la cuenta | 503 sin `details` y sin ese texto |
| A-11 | `errorHandler` en una app mínima: (a) `{status:503, code:'SERVICE_UNAVAILABLE', details:'x'}`; (b) `{status:500, details:'x'}`; (c) 400 de `validacion.js` con `details`; (d) 422 `EXPORTACION_DEMASIADO_GRANDE`; (e) Joi | (a) y (b) sin `details`; (c), (d) y (e) conservan `details` |
| A-12 | `new Error('SELECT * FROM Planograma WHERE …')` con `NODE_ENV=development` | 500 `INTERNAL_ERROR` con «Error interno del servidor»; el cuerpo no contiene `SELECT` |
| A-13 | `err.status = 'ECONNRESET'` y, en otro caso, `err.status = 302` | 500 genérico; el handler no lanza; la respuesta es JSON, no HTML con stack |
| A-14 | Error que llega con `res.headersSent === true` | No hay `ERR_HTTP_HEADERS_SENT` y se delega en `next(err)` |
| A-15 | `{ status: 502, code: 'server_error', message: 'upstream openai detalle interno' }` | 5xx con mensaje genérico; el cuerpo no contiene `detalle interno` |
| A-16 | Errores de A-05, A-06 y A-09 con `console.error`/`console.warn` espiados, `env.cati.apiKey='CLAVE-PRUEBA-XYZ'` y JWT `jwt-prueba-secreto` | `util.inspect` de todos los argumentos registrados no contiene `CLAVE-PRUEBA-XYZ`, `jwt-prueba-secreto` ni `Bearer `; sí contiene la causa (ECONNREFUSED) y la ruta sin query |
| A-17 | `/voz`: 30 peticiones del usuario A → 200 y la 31.ª → 429 `RATE_LIMITED`; B → 200; A rotando `X-Forwarded-For` distinto en cada petición sigue en 429 | Cupo por usuario; falsificar XFF no lo evade |
| A-18 | `require(app).get('trust proxy') === 1` (estricto, no `true`); petición con `X-Forwarded-For: 1.2.3.4:5678, 5.6.7.8` a `/health` | 200, sin error de `express-rate-limit` ni de Express |
| A-19 | `AbortSignal.timeout` espiado: `catiClient.get` sin `timeoutMs` → `10000`; con `{timeoutMs: 5000}` → `5000`; exchange → `5000`; validar y keepalive de CAO → `5000` | Valores exactos registrados |
| A-20 | `catiClient.get` sin `timeoutMs`: `fetch` cuelga y se vence la señal | 503 con mensaje fijo (no cuelga la prueba) |

## 4. Deuda detectada

Numeración desde DT-111 (DT-105 es del arquitecto; DT-106..DT-110 están reservadas por `seg/hardening-front-ci`).

| ID | Severidad | Área | Descripción |
|---|---|---|---|
| DT-111 | Media | back | **No hay limitador antes de `autenticacion`.** Cada JWT inválido distinto genera una llamada a validar_token de CAO (solo se cachean los válidos), así que un cliente sin sesión puede amplificar tráfico hacia CAO, ahora con un tope de 5 s por llamada. Con `trust proxy = 1` ya es viable un limitador por IP previo a `autenticacion` (normalizando `ip:puerto`). Es distinto de H10 (cuerpos grandes antes de autenticar). |
| DT-112 | Media | back | **`evidencias.controller.js:64` hace `stream.pipe(res)` sin escuchar el `'error'` del stream de Blob.** Si Azure corta a mitad de la descarga (el `RetriableReadableStream` agota sus reintentos), se emite un `'error'` sin listener, lo que causa una excepción no capturada y la caída del proceso para todos los usuarios. Corrección: `stream.pipeline(stream, res, cb)` y registrar el error. |
| DT-113 | Baja | back | **Azure Blob sin timeout por intento.** `BlobServiceClient.fromConnectionString` sin `retryOptions.tryTimeoutInMs`, así que la subida de evidencias o la descarga podrían colgarse hasta el corte de 230 s de App Service. Queda fuera de H5 (que solo cubre CAO y CATI). |
| DT-114 | Baja | back | **`mapearUsuario` completa `numeroEmpleado` y `nombre` con claims del JWT sin verificar** cuando la respuesta 200 de CAO no trae `user`/`username`. C-08 cierra el caso de cuerpo no JSON, pero un JSON válido sin `user` sigue tomando la identidad del token. Exigir `user` en la respuesta de CAO cuando se confirme que siempre viene. |

Se cierran con esta rama DT-15, DT-47 y DT-84, si se cumplen C-01, C-07, C-09, C-10, C-11 y C-12.
