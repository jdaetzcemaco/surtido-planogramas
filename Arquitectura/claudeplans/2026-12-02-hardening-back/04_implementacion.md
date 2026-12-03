# 04 — Implementación · Hardening back H4 · H5 · H7

Rama `seg/hardening-back` (base `f7be696`). Sin commits ni push: todo queda en el árbol de trabajo para T8 y T9.

## Tareas

| ID | Estado | Archivos |
|---|---|---|
| T1 | Hecha | `back/src/infrastructure/http/middlewares/errorHandler.js` · `back/test/http/errorHandler.test.js` (nuevo, 14 pruebas) |
| T2 | Hecha | `back/src/agents/openaiClient.js`, `back/src/infrastructure/storage/blobClient.js` · `back/test/agents/openaiClient.test.js` (+3, A-09), `back/test/infrastructure/blobClient.test.js` (nuevo, A-10) |
| T3 | Hecha | `back/src/infrastructure/cao/caoAuthClient.js` · `back/test/infrastructure/caoAuthClient.test.js` (+6), `back/test/http/autenticacionCao.test.js` (nuevo, 3) |
| T4 | Hecha | `back/src/infrastructure/cati/tokenManager.js` · `back/test/infrastructure/catiClient.test.js` (nuevo, casos del exchange) |
| T5 | Hecha | `back/src/infrastructure/cati/catiClient.js` · `back/test/infrastructure/catiClient.test.js` (casos de solicitar y stock en lote) |
| T6 | Hecha | `back/src/infrastructure/http/app.js`, `back/src/infrastructure/http/middlewares/rateLimit.js` · `back/test/http/rateLimitUsuario.test.js` (+A-17), `back/test/http/trustProxy.test.js` (nuevo, A-18) |
| T7 | Hecha | `postman/planogramas-import.postman_collection.json` (aserciones `sin details` en el 503 de stock y en la rama 503 de las 3 peticiones del consolidado; JSON válido) |
| T8 | Pendiente (coordinador) | — |
| T9 | Preparada en el árbol, sin commit | `Arquitectura/DESPLIEGUE_AZURE.md`, `ESTRUCTURA_BACKEND.md`, `ESTADO_MODULOS.md`, `DEUDA_TECNICA.md` |
| T10 | Hecha (lo que no requiere commit) | ver abajo |

Pruebas por escenario del plan: A-01 a A-20 cubiertas (A-12 con `NODE_ENV=development`; A-16 en handler, CAO y CATI; A-17 con XFF rotando).

## Verificación

- `cd back && npm test`: **564 pruebas, 564 pasan, 0 fallan** (antes de los cambios de docs, que no afectan al código).
- Postman: `JSON.parse` del archivo editado → válido.
- T10 greps, todos sin resultados: `details = causa|fallo?.message|err.details = c` en `back/src`; `crearLimiter(|req\.ip\b|trust proxy', true`; `timeoutMs` en `back/src/application` y `back/src/infrastructure/http`; `NODE_ENV` en `errorHandler.js`.
- No se corrió front (sin cambios, como indica el plan). No se leyó ni editó `back/.env`.

## Documentación (T9, sin commit)

- `DESPLIEGUE_AZURE.md`: fila `NODE_ENV` corregida; nueva sección «`trust proxy` (H7)» en la configuración y una línea en «Lo que nunca se hace».
- `ESTRUCTURA_BACKEND.md`: sección «Errores y servicios externos»; árbol con el comentario de `catiClient`/`tokenManager` actualizado.
- `ESTADO_MODULOS.md`: timeouts de CATI (en catálogo/jerarquía) y de CAO (en Autorización).
- `DEUDA_TECNICA.md`: DT-15, DT-47, DT-84 → `Resuelta (2026-12-03, ...)`; DT-55 con el texto nuevo; DT-09 → `Absorbida por DT-121 (H9)`; DT-16 → `Absorbida por DT-122 (H10)`; 11 filas nuevas (DT-105, DT-111..DT-115, DT-121..DT-125) y su sección de detalle. Numeración verificada: DT-105, DT-111..DT-115 y DT-121..DT-125 libres en `DEUDA_TECNICA.md` (máximo actual DT-104); `seg/hardening-front-ci` no existe como rama local, y los documentos de su carpeta de plan solo reservan DT-106..DT-110 y DT-116..DT-120 y reconocen que DT-105/111..115 son de esta rama. No se usó ninguno de los reservados. La fecha de cierre usada es 2026-12-03; el coordinador debe ajustarla si el commit sale otro día.

## Desvíos respecto al plan

1. `errorHandler`: la rama Joi se evalúa solo si el error no trae `status` entero (igual que antes, donde `err.status` tenía precedencia); un error con status 4xx conserva `details` por la rama general.
2. Las pruebas de `openaiClient` y `blobClient` (y las de CATI para el cuerpo) pasan el error por el `errorHandler` real llamándolo directo con un `res` falso, en vez de levantar una app mínima; equivale en cuerpo y status y evita servidores extra. Las pruebas de CAO sí usan HTTP (`autenticacionCao.test.js`).
3. En `errorHandler.test.js` se usa `mock` global de `node:test` (con `restoreAll` en `after`) porque los hooks de `describe` no reciben `t`.
4. `trustProxy.test.js` reemplaza en `require.cache` solo `connection.js`, `catiClient.js` y `n8nVisionClient.js` (no hizo falta más del patrón de `filtroTienda.test.js`).
5. Postman: no se tocó la petición «200 o 503» de la línea ~28769 (jerarquía de implementación) porque el plan solo lista tres del consolidado.

## Bloqueos

Ninguno.

## Deuda detectada

Sin deuda nueva respecto a la registrada por el plan (DT-105, DT-111..DT-115, DT-121..DT-125). Observación menor: `crearErrorServicio` de `n8nVisionClient.js` sigue con su propio formato (ya cumplía H4); la regla de `ESTRUCTURA_BACKEND.md` aplica también a él.

## Correcciones ronda 1

Resultado: `cd back && npm test` → 568 pruebas, 568 pasan, 0 fallan. Sin commits ni push.

| # | Hallazgo | Corrección | Archivos |
|---|---|---|---|
| 1 | Calidad, Importante | Los `console.warn` del stock en lote y del modo degradado del inventario registran el error completo (con `cause`). Prueba: el log contiene `CATI status 500` y no contiene `CLAVE-PRUEBA-XYZ`, el JWT, `Bearer ` ni `Authorization`. | `catiClient.js`, `inventarioTienda.js`, `catiClient.test.js` |
| 2 | Calidad, Menor | La regla de «Clientes externos» ahora dice que CAO y CATI usan `AbortSignal.timeout`, OpenAI el timeout del SDK y Blob no tiene timeout propio (DT-113); `openaiClient` pasa su `SyntaxError` como `cause` (solo al log). | `Arquitectura/ESTRUCTURA_BACKEND.md` |
| 3 | Calidad, Menor | El `warn` del keepalive agrega `err?.cause?.code` (sin token). | `caoAuthClient.js` |
| 4 | Seguridad M-1 | Mensaje público fijo «OpenAI no pudo analizar el archivo»; el `refusal` va como `cause`. Prueba: el cuerpo HTTP no contiene el texto del rechazo. | `openaiClient.js`, `openaiClient.test.js` |
| 5 | Seguridad M-2 | `timeoutMs` que no es entero positivo (0, negativo, NaN, Infinity, decimal, texto) usa 10000; `AbortSignal.timeout` pasó al interior del `try`, así que cualquier fallo es 503. Pruebas de ambos casos. | `catiClient.js`, `catiClient.test.js` |
| 6 | Seguridad M-3 | Se reemplazó el comentario `TODO(auth)` por la nota de que la ruta ya está protegida en `routes/index.js` y el limitador debe ir después. | `voz.routes.js` |

El hallazgo 3 de calidad (el timeout explícito de CATI ahora cubre la lectura del cuerpo) no requiere código; queda anotado como riesgo a vigilar en DEV (`cuerpo ilegible (TimeoutError)` en el log).
