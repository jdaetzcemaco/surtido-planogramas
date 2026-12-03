# 05 — Revisión de seguridad del diff · Hardening back H4 · H5 · H7 (ronda 1)

Base `f7be696`, rama `seg/hardening-back`, árbol de trabajo sin commit (`git diff f7be696` + archivos nuevos de
`git status`). Contrastado con `02_seguridad.md`, `PLAN.md` y `04_implementacion.md`. No se leyó `back/.env`.

**Pruebas**: `cd back && npm test` → 564 pruebas, 564 pasan, 0 fallan (corrido en esta revisión).

## Resultado

**Sin hallazgos bloqueantes ni importantes.** Hay 3 hallazgos menores y una verificación pendiente para el despliegue.
Ninguno impide el merge.

## Verificación de controles

| Control | Estado | Evidencia |
|---|---|---|
| C-01 | Cumple | Los 5 clientes usan `new Error(mensajeFijo, { cause })` y ya no asignan `details`. CAO, CATI y el exchange tienen un mensaje público fijo y la causa interna (`CAO status N`, `CATI status N en <path>`) solo queda en `cause`. `obtenerStockSapBulk` ya no usa `fallo?.message` como mensaje. El grep `details = causa\|fallo?.message` en `back/src` no da resultados. `vozClient` reutiliza el `errorServicioNoDisponible` de `openaiClient`, y sus 3 llamadas (transcribir, secreto efímero y TTS) envuelven todo el SDK dentro de `try`. |
| C-02 | Cumple | `errorHandler.js`: si el status es ≥ 500, el cuerpo es `{code, message}` sin `details` en todas las ramas. Se quitaron `isDev` y `NODE_ENV`. Pruebas A-11 (a, b) y A-12. |
| C-03 | Cumple | El cuerpo se arma campo por campo, sin spread. Los 4xx (Joi, `validacion.js`, `STATUS_MAP`, 422) conservan `details`. Pruebas A-11 (c, d, e) y `Object.keys === ['code','message']` en A-06 y A-09. |
| C-04 | Cumple | El log de los 5xx registra `{status, code, metodo, ruta: baseUrl+path}` y el error. Las causas se arman a mano sin headers ni init. Los `SyntaxError` de CAO, CATI y el exchange se reemplazan por `cuerpo ilegible (<name>)`, así que no queda ningún fragmento del `accessToken`. A-16 cubre el handler, CAO y CATI. |
| C-05 | Cumple | `CODIGOS_5XX_PUBLICOS` = `SERVICE_UNAVAILABLE`, `GATEWAY_TIMEOUT` y `EXPORTACION_EN_CURSO`. Se agregó `GATEWAY_TIMEOUT` respecto a 02; es aceptable porque el único emisor (`n8nVisionClient.js:23`) usa un mensaje fijo. Cualquier otro código 5xx responde 500 `INTERNAL_ERROR` (A-15). Revisé todos los emisores de 5xx en `back/src` y todos tienen un mensaje fijo, salvo M-1. |
| C-06 | Cumple | `resolverStatus` solo acepta enteros entre 400 y 599. Con `headersSent` se llama `next(err)`. Un `err` que no es objeto se convierte en `Error` (A-13 y A-14). |
| C-07 | Cumple | En `consultarCao` hay una sola señal de 5 s para `fetch` y `text()`, y ambos están en un `try` que responde 503. `cache.set` solo ocurre después de `consultarCao` y `mapearUsuario`, así que ningún error se cachea. `autenticacion.js` no cambia. A-01 (unitaria y HTTP: el handler no corre y la segunda llamada vuelve a ir a CAO) y A-02. |
| C-08 | Cumple | Si el cuerpo no es JSON, viene vacío, es `null`, es un arreglo o es un valor primitivo, la respuesta es 503 (A-03, 6 variantes y HTTP). Nunca se usan los claims del JWT sin verificar. |
| C-09 | Cumple | `AbortSignal.timeout` va dentro del `try`. Si se vence o falla, se borra `ultimoKeepAlive` y no se toca `cache`. El `warn` solo lleva `name` y `message`. A-04 verifica que la promesa resuelve `undefined`, que no hay `unhandledRejection`, que la caché sigue y que se puede reintentar. |
| C-10 | Cumple | `solicitar` usa un timeout de 10 s por defecto, con la misma señal para el cuerpo. Un `json()` ilegible da 503. Los 401 y 403 de CATI dan 503 (A-07). El exchange tiene timeout de 5 s y `json()` dentro del `try`. Se mantienen el `404 → null` y el `catiStatus === 400 → null` de `obtenerProducto` (prueba de regresión). En A-08 el SKU no queda en vuelo. |
| C-11 | Cumple | `app.set('trust proxy', 1)` va justo después de `express()` (A-18). Las reglas (a) y (b) están en `ESTRUCTURA_BACKEND.md`. Ningún uso de `req.ip`, `req.protocol`, `req.hostname`, `req.secure` ni `req.ips` en `back/src`. |
| C-12 | Cumple | `vozLimiter` usa `crearLimiterPorUsuario` (30/min) y se eliminó `crearLimiter`. Va montado después de `autenticacion` (`routes/index.js:21`) y de `requiereAnalista`, así que `req.usuario` siempre existe. A-17 prueba que rotar el XFF no evade el límite. |
| C-13 | Cumple | `timeoutMs` no aparece en `back/src/application` ni en `http/`. Los únicos valores son literales (5000) o las constantes `TIMEOUT_SKUS_JERARQUIA_MS` (30000) y `TIMEOUT_STOCK_BULK_MS` (10000). |

Revisé que no hubiera regresiones de autenticación. Un timeout, un corte, un cuerpo inválido, un 502/503/504 de CAO o un
200 que no es objeto nunca asignan `req.usuario` ni escriben en `cache`. El keepalive captura todo, y su único llamador
(`autenticacion.js`, sin `await`) no puede recibir un rechazo. No hay fugas: los cuerpos de 5xx no llevan ni ruta, ni host,
ni status, ni `catiStatus`, ni `sk-`, y los logs no incluyen headers, query, token ni la `x-api-key`.

## Hallazgos

### M-1 · Menor · `back/src/agents/openaiClient.js:178` (fuera del diff, choca con la regla nueva)

`throw errorServicioNoDisponible(\`OpenAI rechazó analizar el archivo: ${mensaje.refusal}\`)` mete el texto que devuelve
OpenAI en el `message`. Como el código es `SERVICE_UNAVAILABLE`, ese texto es público según C-05. Escenario: un PDF con
instrucciones inyectadas hace que el modelo devuelva un `refusal` con contenido arbitrario, por ejemplo un enlace o un
texto engañoso, y ese texto llega tal cual al toast del usuario. No filtra secretos, pero contradice la regla que se acaba
de escribir en `ESTRUCTURA_BACKEND.md` («nunca se interpola … el mensaje de la causa en el mensaje público»).
**Corrección**: usar un mensaje fijo («OpenAI no pudo analizar el archivo») y pasar el `refusal` como `cause`
(`new Error(mensaje.refusal)`). Se puede hacer en esta ronda o registrarlo como deuda Baja.

### M-2 · Menor · `back/src/infrastructure/cati/catiClient.js:57` (contrato interno de `timeoutMs`)

`AbortSignal.timeout(timeoutMs ?? TIMEOUT_CATI_POR_DEFECTO_MS)` cambia el significado de `timeoutMs`. Antes, `0` o
cualquier valor falsy significaba «sin timeout». Ahora `0` aborta la petición de inmediato, y un valor negativo, decimal o
`NaN` hace que `AbortSignal.timeout` lance un `RangeError`. Ese error ocurre **fuera** del `try`, así que la respuesta
sería 500 `INTERNAL_ERROR` en lugar de 503. Hoy ningún llamador pasa esos valores (ver C-13), así que no hay un escenario
explotable, pero un llamador futuro que pase `{ timeoutMs: 0 }` para pedir «sin límite» rompería la llamada sin aviso.
**Corrección**: documentarlo en el JSDoc de `solicitar` («entero positivo; no existe "sin timeout"») o normalizar con
`Number.isInteger(timeoutMs) && timeoutMs > 0 ? timeoutMs : TIMEOUT_CATI_POR_DEFECTO_MS`.

### M-3 · Menor · `back/src/infrastructure/http/routes/voz.routes.js:4` (comentario desactualizado)

La cabecera dice «TODO(auth): proteger con el middleware de autenticación cuando exista». Ya está protegida
(`routes/index.js:21` y `requiereAnalista`), y el limitador ahora es por usuario. Escenario: alguien que lea el comentario
puede concluir que `/voz` no está autenticado, o mover el `vozLimiter` antes de `autenticacion`. En ese caso
`req.usuario.numeroEmpleado` lanzaría un `TypeError` y todas las peticiones a `/voz` darían 500. **Corrección**: actualizar
el comentario.

## Verificación pendiente para el despliegue (no es un defecto)

- **Un 200 vacío de CAO ahora da 503.** Antes, un 200 sin cuerpo se interpretaba como `{}` y autenticaba con los claims
  del JWT. Ahora falla cerrado, que es más estricto que C-08 y es lo correcto. Al publicar a DEV, confirmar con una
  sesión real que `validar_token` siempre devuelve un cuerpo JSON. Si no, todos los inicios de sesión responderían 503.
  Si eso pasa, revertir el cambio sería volver a abrir la autenticación por claims; en su lugar habría que tratar el
  cuerpo vacío según DT-114.

## Deuda

No hay deuda nueva aparte de M-1, si se decide registrarla. DT-111 a DT-114 siguen vigentes como se describen en `02_seguridad.md`.
