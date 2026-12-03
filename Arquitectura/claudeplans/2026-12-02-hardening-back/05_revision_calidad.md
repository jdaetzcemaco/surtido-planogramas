# 05 — Revisión de calidad · Hardening back H4 · H5 · H7 (ronda 1)

- **Diff revisado**: `git diff f7be696` (árbol de trabajo, sin commit) + archivos nuevos de `back/test/`.
- **Contra**: `PLAN.md` (T1–T7, T9, T10) y `04_implementacion.md`.
- **Verificación propia**: `cd back && npm test` → **564 pruebas, 564 pasan, 0 fallan**. Greps de T10 sin resultados
  (`details = causa`, `err.details = c`, `crearLimiter(`, `req.ip`, `timeoutMs` en `application/` y `infrastructure/http`,
  `NODE_ENV` en `errorHandler.js`).

## Resumen

El cambio cumple los criterios de aceptación de T1–T7 y la documentación de T9 coincide con el código (timeouts de
CATI verificados contra las constantes). `errorHandler` arma el cuerpo campo por campo, no lanza, respeta la lista
`CODIGOS_5XX_PUBLICOS` y conserva `details` en 4xx; las firmas nuevas de `errorServicioNoDisponible` están actualizadas
en todos sus llamados (CAO, CATI, `tokenManager`); `catiStatus` sigue llegando a `obtenerProducto`; `vozLimiter` queda
después de `autenticacion` y `requiereAnalista`. Las pruebas comprueban el comportamiento pedido (cuerpo exacto,
ausencia de secretos en el log, no caché tras fallo, `stockEnCurso` liberado, `unhandledRejection` ausente), no solo
que no truene. Los desvíos declarados en `04_implementacion.md` son razonables.

Queda un hallazgo importante de diagnóstico y tres menores.

## Hallazgos

### 1. Importante — El modo degradado del inventario pierde la causa del fallo de CATI en el log

- **Dónde**: `back/src/infrastructure/cati/catiClient.js:612` y `back/src/infrastructure/cati/inventarioTienda.js:28`
  (este último fuera del diff, pero su comportamiento cambia por el diff).
- **Problema**: ambos `console.warn` registran `fallo.message` / `err.message`. Con H4 ese mensaje es siempre el fijo
  «CATI no está disponible en este momento»; el status, la ruta, el `TimeoutError` o el `ECONNREFUSED` quedaron solo en
  `err.cause`, que estos logs no imprimen. En la ruta del implementador el error **nunca llega al `errorHandler`**:
  `consultarInventario` (`back/src/domain/implementacion/implementacion.usecases.js:94-103`) lo traga y responde en modo
  degradado. Antes el log decía, p. ej., «CATI respondió con status 500 en /Stock/...»; ahora no queda ninguna línea en
  todo el servidor que diga por qué falló.
- **Escenario**: CATI responde 500 (o se cuelga más de 10 s) en el stock en lote. La vista del implementador muestra
  inventario no disponible y el log de App Service solo tiene dos líneas
  `Error CATI no está disponible en este momento`. No hay forma de distinguir caída, timeout, 401 del exchange o cuerpo
  ilegible. Lo mismo pasa cuando el caché viejo cubre la respuesta (`faltantes === 0`): solo queda el `warn` sin causa.
- **Corrección sugerida**: pasar el error completo al `warn` para que `util.inspect` muestre la `cause` (es lo que pide
  la regla nueva de `ESTRUCTURA_BACKEND.md`, «solo `console.*` con el error»):
  `console.warn('[catiClient] Falló una consulta de stock en lote a CATI:', fallo);` y
  `console.warn('[inventarioTienda] Inventario CATI no disponible, se responde en modo degradado:', err);`.
  Las causas que arma el diff no llevan token, API key ni cuerpo (solo status, ruta y nombre del error), así que no hay
  riesgo de fuga en el log. Agregar en `catiClient.test.js` (caso A-06 o A-08) que el `warn` espiado contenga
  `CATI status 500` y siga sin `CLAVE-PRUEBA-XYZ`, el JWT ni `Bearer `.

### 2. Menor — La regla nueva de `ESTRUCTURA_BACKEND.md` es más amplia que lo implementado

- **Dónde**: `Arquitectura/ESTRUCTURA_BACKEND.md`, sección «Errores y servicios externos», viñeta «Clientes externos».
- **Problema**: dice que **toda** llamada externa (CAO, CATI, OpenAI, Blob, n8n) lleva `AbortSignal.timeout` y que un
  fallo de parseo nunca deja el texto del `SyntaxError` en la causa. OpenAI usa el timeout del SDK (60 s), Blob no tiene
  timeout (DT-113), y `back/src/agents/openaiClient.js:64,125,184` sí pasan el `SyntaxError` como `cause` (trae un
  fragmento de la salida del modelo, que va al log). No es una fuga hacia el cliente, pero la convención y el código
  no coinciden, y el siguiente que la lea va a suponer que ya se cumple.
- **Corrección sugerida**: acotar el texto («CAO y CATI con `AbortSignal.timeout`; OpenAI con el timeout del SDK; Blob
  pendiente en DT-113») o, si se quiere la regla completa, cambiar esos tres sitios de `openaiClient` a
  `new Error(\`respuesta ilegible (${err.name})\`)` como en CATI.

### 3. Menor — El timeout explícito de CATI ahora también cuenta la descarga del cuerpo

- **Dónde**: `back/src/infrastructure/cati/catiClient.js:57` (`solicitar`).
- **Problema**: antes el `setTimeout` se limpiaba en el `finally` en cuanto llegaban los encabezados; ahora la señal
  cubre también `response.json()`. Es lo que pide el plan (C-10), pero cambia el presupuesto real de las llamadas con
  `timeoutMs` propio, sobre todo `TIMEOUT_SKUS_JERARQUIA_MS` (30 s, listas de SKUs grandes) y el stock en lote (10 s).
  El riesgo del plan solo menciona el nuevo valor por defecto de 10 s.
- **Corrección sugerida**: sin cambio de código; anotarlo en «Riesgos» del cierre y vigilar `TimeoutError` con
  `cuerpo ilegible (TimeoutError) en /...` en el log de DEV tras publicar (con el hallazgo 1 resuelto, se verá).

### 4. Menor — El `warn` del keepalive no muestra la causa de red

- **Dónde**: `back/src/infrastructure/cao/caoAuthClient.js:206`.
- **Problema**: ante un corte, undici lanza `TypeError: fetch failed` y el motivo (`ECONNREFUSED`, `ENOTFOUND`) va en
  `err.cause`; el log solo imprime `TypeError fetch failed`. Es lo que prescribe el plan y no afecta la sesión, pero
  limita el diagnóstico.
- **Corrección sugerida** (opcional): agregar `err?.cause?.code` a los argumentos del `warn`. Sigue sin incluir el token.

## Cobertura del plan

| Tarea | Estado | Nota |
|---|---|---|
| T1 errorHandler | Cumple | 14 pruebas; A-11 a A-16 por HTTP real; `NODE_ENV=development` en A-12 |
| T2 OpenAI y Blob | Cumple | A-09 (chat, transcripción, TTS) y A-10 |
| T3 CAO | Cumple | A-01 a A-04, A-19, regresiones y prueba HTTP sin ejecutar el handler |
| T4 exchange | Cumple | A-05, A-07, C-04 b, A-19, A-20 |
| T5 `solicitar` y lote | Cumple | A-06, A-07, A-08 (sin cuelgue), A-19 (`[5000, 10000, 5000, 5000]`), A-20, 404/400 |
| T6 trust proxy y voz | Cumple | `strictEqual(…, 1)`; A-17 con XFF rotando sigue en 429 |
| T7 Postman | Cumple | JSON válido; aserciones en stock y en las tres ramas 503 del consolidado |
| T9 docs | Cumple | Numeración DT-105, DT-111..115, DT-121..125; DT-55 reescrita; DT-09/DT-16 absorbidas |
| T10 greps | Cumple | Verificado en esta revisión |

## Deuda técnica

Sin deuda nueva además de la ya registrada por el plan. Si el hallazgo 2 se resuelve acotando el documento, la parte de
OpenAI (causa con fragmento del modelo en el log) puede quedar como nota en DT-113 o en una DT nueva de severidad Baja.

## Veredicto

**Requiere cambios** — un hallazgo Importante (1). Es un cambio de dos líneas más una aserción; los menores pueden
quedar a criterio del coordinador.

| Severidad | Cantidad |
|---|---|
| Bloqueante | 0 |
| Importante | 1 |
| Menor | 3 |
