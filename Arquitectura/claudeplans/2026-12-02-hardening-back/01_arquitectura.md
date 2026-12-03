# 01 — Arquitectura (impacto) · Hardening back H4 · H5 · H7

Commit base `f7be696` · rama `seg/hardening-back` · Tamaño M, sin BD ni pantallas.

## 1. Entendimiento

Tres endurecimientos del back aprobados en la auditoría:
- **H4**: las respuestas 5xx no deben revelar la causa que dio un servicio externo.
- **H5**: toda llamada a CAO y CATI tiene un timeout.
- **H7**: Express debe confiar en un solo proxy (el de App Service) y `/voz` limita las peticiones por usuario.

No cambia ningún caso de uso funcional. Toca de forma transversal la autenticación (CAO), el catálogo y la
jerarquía (CU de módulos 08 y 11 y todo lo que consulta CATI: consolidado 21, implementación 16, agentes), los
adjuntos y evidencias (Blob) y la voz y los agentes (OpenAI). Cierra **DT-15**, **DT-47** y **DT-84**.

## 2. Flujo de proceso

El proceso de negocio no cambia. Cambia el comportamiento ante fallos:

| Situación | Hoy | Después |
|---|---|---|
| CAO no responde (validar_token) | la petición queda colgada hasta que el socket se cae (puede superar el corte de 230 s de App Service) | 503 `SERVICE_UNAVAILABLE` a los 5 s |
| CAO no responde al keepalive | promesa colgada en memoria (no bloquea al usuario) | se aborta a los 5 s, se registra un `warn` y se reintenta en la siguiente petición (igual que hoy ante un fallo de red) |
| CATI no responde en jerarquía o en el exchange | petición colgada | 503 a los 10 s (jerarquía) o a los 5 s (exchange) |
| CATI corta a mitad del cuerpo de la respuesta | el `clearTimeout` en `finally` ocurre **antes** de `response.json()`; la lectura del cuerpo queda sin timeout y un cuerpo inválido termina en 500 | la señal cubre también la lectura del cuerpo; cualquier fallo de lectura o de parseo → 503 |
| 503 de un servicio externo | `details: causa.message` (host interno, IP:puerto, texto de OpenAI o de Azure) | sin `details`; la causa solo queda en el log del servidor |
| 500 inesperado con `NODE_ENV=development` (DEV en Azure lo usa) | `details: err.message` (SQL, rutas, etc.) | nunca trae `details` |

## 3. Impacto por capa

| Capa | Archivo | Cambio |
|---|---|---|
| Infraestructura HTTP | `back/src/infrastructure/http/middlewares/errorHandler.js` | (a) si el status final es ≥ 500, no incluir `details` en ninguna rama; (b) quitar `isDev`/`details` del 500 y con eso la dependencia de `NODE_ENV`; (c) registrar con `console.error` todo error con status ≥ 500 (hoy solo registra el 500 inesperado), con `status`, `code`, `req.method` y `req.path` (sin query) más el `err` (que incluye `err.cause`) |
| Infraestructura HTTP | `back/src/infrastructure/http/app.js` | `app.set('trust proxy', 1)` justo después de `express()` |
| Infraestructura HTTP | `back/src/infrastructure/http/middlewares/rateLimit.js` | `vozLimiter = crearLimiterPorUsuario({ windowMs: 60_000, limit: 30, mensaje })`; **eliminar `crearLimiter`** (queda sin uso) y corregir el comentario de cabecera ("por IP") |
| Infraestructura CAO | `back/src/infrastructure/cao/caoAuthClient.js` | `errorServicioNoDisponible(mensaje, causa)` usa `new Error(mensaje, { cause })` en vez de `details`; `signal: AbortSignal.timeout(TIMEOUT_CAO_MS)` (5000) en validar y keepalive; la lectura `response.text()` entra en el `try` (un fallo → 503) |
| Infraestructura CATI | `back/src/infrastructure/cati/catiClient.js` | igual con `cause`; `solicitar` usa `signal: AbortSignal.timeout(timeoutMs ?? TIMEOUT_CATI_POR_DEFECTO_MS)` (10000) y quita el `AbortController`, `setTimeout` y `clearTimeout`; `response.json()` entra en el `try`; los mensajes del 503 son fijos (ver §4) y el status o la ruta de CATI van a `cause` o a una propiedad interna; `obtenerStockSapBulk` deja de usar `fallo.message` como mensaje público |
| Infraestructura CATI | `back/src/infrastructure/cati/tokenManager.js` | igual con `cause`; `signal: AbortSignal.timeout(TIMEOUT_EXCHANGE_MS)` (5000) en `/Auth/exchange`; `response.json()` entra en el `try` |
| Infraestructura Storage | `back/src/infrastructure/storage/blobClient.js` | **quinto lugar, no estaba en la solicitud**: `err.details = causa.message` → `cause` |
| Agentes | `back/src/agents/openaiClient.js` | `errorServicioNoDisponible` con `cause` (lo reutiliza `agents/voz/vozClient.js`, por lo que la voz queda cubierta sin tocar ese archivo) |
| Pruebas | `back/test/http/errorHandler.test.js` (nuevo), `back/test/infrastructure/caoAuthClient.test.js` (ampliar), `back/test/infrastructure/catiClient.test.js` (nuevo), `back/test/http/rateLimitUsuario.test.js` (ampliar), `back/test/agents/openaiClient.test.js` (ampliar) | ver §6 y los criterios de 00 |
| BD | — | sin cambios |
| Front | — | sin cambios de código (ver §4 "Consumidores") |
| Docs | `Arquitectura/DESPLIEGUE_AZURE.md` (fila `NODE_ENV`, línea ~189: hoy dice que con `development` los 500 devuelven `details`), `Arquitectura/ESTRUCTURA_BACKEND.md` (convención de errores y clientes externos: `cause`, timeout obligatorio, `trust proxy`), `Arquitectura/ESTADO_MODULOS.md` (CATI: timeout por defecto), `Arquitectura/DEUDA_TECNICA.md` (cerrar DT-15, DT-47, DT-84; registrar H3b, H9–H13 y la deuda de §10 desde DT-105) | commit de docs aparte |

### Inventario completo de `details` con la causa externa (evidencia)

Búsqueda de `err.details =` en `back/src`: además de los 4 lugares listados en la solicitud, solo
`infrastructure/storage/blobClient.js:18` pone la causa externa. Todos los demás (`domain/**`,
`application/compartido/validacion.js`, `erroresExportacion.js`) son `details` propios de la app en errores 4xx y
se conservan. `n8nVisionClient.js` ya cumple. No hay controladores que respondan con `err.message` o `details`
saltándose el `errorHandler` (búsqueda de `res.status(err…` y `message: err.` sin resultados).

**Otras fugas por `message` (no por `details`), dentro del mismo objetivo de H4:**
- `catiClient.solicitar`: `CATI respondió con status ${status} en ${path}` → expone la ruta interna y el status de
  CATI en el mensaje público.
- `catiClient.obtenerStockSapBulk` (~l. 611): `fallo?.message` se usa como mensaje público; si el fallo no salió de
  `errorServicioNoDisponible` (p. ej. `SyntaxError` de `response.json()` o un `TimeoutError`), el texto de la librería
  llega al cliente.
- `caoAuthClient`: `CAO respondió con status ${status}` (bajo riesgo, se uniformiza igual).
- `tokenManager`: `CATI respondió con status … en el exchange`.

Decisión: los 503 de CAO y CATI usan mensajes fijos en español ("No se pudo validar la sesión: CAO no está
disponible", "CATI no está disponible en este momento"); el status, la ruta y la causa van a `cause` (o a
`catiStatus`, que ya existe como propiedad interna y que usa `obtenerProducto` para el 400 → `null`) y se ven en el log.

### Consumidores del front que leen `details` (evidencia)

`front/src` lee `details` solo en respuestas 4xx: `ImportarExcelProductosModal.tsx` (400 y 422 `codigos`),
`filtrosConsolidado.ts` y `descargaPorVersion.ts` (422 `filas/maximo`, 400), `AccesoriosListado.tsx` (409) y
`useVersiones.ts:143` (array de errores bloqueantes al publicar, que es un 422; un 503 de hoy trae `details` como
string, así que `Array.isArray` ya lo descartaba). Ningún consumidor lee `details` de un 5xx; los 503 se resuelven por
`status`/`code` (`MENSAJE_JERARQUIA_NO_DISPONIBLE`, `EXPORTACION_EN_CURSO`) o mostrando `err.message` con
`mensajeDeError`. **Retrocompatible.** El único efecto visible es que el toast de un 503 de CATI pasa de
"CATI respondió con status 500 en /Jerarquia/Area" a un mensaje fijo, lo que además mejora la UX. El piloto `src/main.jsx`
no lee `error.details`.

## 4. Contratos

Sin endpoints nuevos. Cambios en la forma de error, transversales:
- **5xx (500, 503, 504)**: `{ error: { code, message } }` siempre, sin `details`. Los contratos de
  `Arquitectura/Contratos/` no documentan `details` en ningún 503 (verificado: no aparece "causa", "respondió con status" ni
  `details` de texto), así que no hay contrato que cambiar; sí la convención en `ESTRUCTURA_BACKEND.md`.
- **4xx**: sin cambios; conservan `details` (validación de Joi, ids, `filas/maximo`, `codigos`, etc.).
- **`/voz/*`**: el 429 `RATE_LIMITED` pasa de "por IP" a "por usuario", con el mismo cupo de 30/min y el mismo cuerpo.
  Sigue después de `autenticacion` y `requiereAnalista` (`routes/index.js:21` y `voz.routes.js:13`), así que
  `req.usuario.numeroEmpleado` siempre existe.
- Los timeouts no cambian contratos: el 503 ya estaba documentado como "CATI/CAO no disponible".

## 5. Datos

Sin migraciones ni índices. La siguiente migración disponible seguiría siendo `021`. Retrocompatible.

## 6. Rendimiento, escalabilidad y pruebas

- **Tiempos máximos por petición** (sin contar reintentos del front): validar CAO 5 s + exchange 5 s + llamada a CATI
  (5 s en búsqueda, 10 s por defecto, 30 s en SKU por jerarquía, 10 s en stock bulk). Todo por debajo de los 230 s de App Service.
- `AbortSignal.timeout` no deja timers colgados (se libera solo) y cubre la lectura del cuerpo, cosa que el `clearTimeout`
  actual no hacía.
- Logs: cada 5xx registra una línea. Si CATI se cae, el volumen de log crece con el tráfico, lo cual es aceptable y útil
  para el diagnóstico.
- Sin N+1 ni paginación involucrados.

**Cómo probar los timeouts sin esperar de verdad** (los `mock.timers` de `node:test` **no** controlan
`AbortSignal.timeout`, así que no sirven aquí):
1. `t.mock.method(AbortSignal, 'timeout', (ms) => { registro.push(ms); return controlador.signal; })`: así se
   comprueba el valor (5000, 10000, o el `timeoutMs` explícito) y la prueba decide cuándo "vence" con
   `controlador.abort(new DOMException('vencido', 'TimeoutError'))`.
2. `t.mock.method(globalThis, 'fetch', fetchFalso)`: un `fetch` que nunca resuelve y rechaza cuando su `signal` se aborta.
   Los tres clientes usan el `fetch` global, así que no hace falta inyección de dependencias.
3. CATI necesita contexto: correr dentro de `ejecutarConContexto({ tokenCAO: '<jwt único por prueba>' }, …)` de
   `contextoSolicitud.js`; el primer `fetch` falso responde el `/Auth/exchange` y el segundo cuelga. Usar `catiClient.get`
   (exportado) y no `obtenerAreas`, para no chocar con la caché de jerarquía del módulo.
4. CAO: un token distinto por prueba (los caches `cache` y `ultimoKeepAlive` son del módulo). Keepalive: `await
   mantenerSesionActiva(token)` resuelve `undefined` sin lanzar cuando el `fetch` falso rechaza por timeout.
5. Las aserciones de H4: el 503 no tiene `details`, `err.cause` es la causa y el cuerpo HTTP (por el `errorHandler`
   montado en una app mínima) no contiene el texto de la causa.

Constantes exportadas solo para pruebas (patrón ya usado con `mapearUsuario`): `TIMEOUT_CAO_MS`,
`TIMEOUT_CATI_POR_DEFECTO_MS` y `TIMEOUT_EXCHANGE_MS`. No se pasan por `env.js`, porque no hay necesidad operativa de cambiarlas por ambiente.

## 7. `trust proxy` y `X-Forwarded-For` (H7)

- **Plataforma**: el workflow despliega con `startup-command: 'node index.js'`, que es configuración de App Service
  **Linux** (en Windows sería iisnode/`web.config`, que no existe en el repo).
- **Formato de XFF**: los front ends de App Service (ARR) agregan la IP del cliente **con puerto** (`203.0.113.5:51234`).
  Está documentado para Windows y la comunidad lo reporta también en Linux; App Service además envía `X-Client-IP` y `X-Client-Port`.
  Con `trust proxy = 1`, Express toma la entrada más a la derecha de XFF (la que agrega App Service; las que el
  cliente falsifique a la izquierda se ignoran) **sin validarla**, así que `req.ip` puede valer `ip:puerto`.
- **Efecto en el código**: no hay ningún uso de `req.ip`, `req.ips`, `req.protocol`, `req.secure`, `req.hostname` ni
  `x-forwarded-*` en `back/src` (búsqueda verificada; tampoco hay morgan, pino ni winston). El registro de accesos fuera de tienda (019) no
  guarda IP. Por lo tanto, el formato `ip:puerto` no afecta nada hoy.
- **express-rate-limit 8.7.0**: con `vozLimiter` por usuario, ningún limitador usa la IP; `keyGenerator` propio no
  referencia `req.ip`, así que tampoco aplica la validación `keyGeneratorIpFallback`. `trust proxy = 1` (número, no
  `true`) evita el error `ERR_ERL_PERMISSIVE_TRUST_PROXY`. Se conserva `validate: { xForwardedForHeader: false }` en
  `crearLimiterPorUsuario` por si alguna validación de IP corriera con el header presente (solo registran, no lanzan).
- **Regla para el futuro** (va a `ESTRUCTURA_BACKEND.md`): si algún día se usa `req.ip` (logs o auditoría), hay que
  normalizarlo quitando el `:puerto` en IPv4. Y si se agrega Front Door, Application Gateway o APIM delante del API, hay que subir el número de saltos.
- **`crearLimiter`**: queda sin uso y se elimina. No se exporta hoy, así que no rompe nada.

Prueba: `app.get('trust proxy') === 1` importando `app.js` (como ya hacen las pruebas de `test/http`); `vozLimiter`
con dos `x-empleado` distintos: la petición 31 de A → 429 y la de B → 200, más una petición con `X-Forwarded-For:
1.2.3.4:5678` que responde 200 sin lanzar.

## 8. Alternativas descartadas y decisión

- Filtrar `details` solo en el `errorHandler` sin tocar los clientes: se descarta porque la causa seguiría en el objeto y
  la perdería el log; además, depender de un único filtro es frágil.
- Mantener `details` en el 500 cuando `NODE_ENV=development`: se descarta porque DEV en Azure corre con `development` y es
  accesible; el desarrollador local tiene el `console.error`.
- `mock.timers` de `node:test` para los timeouts: no controla `AbortSignal.timeout`.
- Inyectar `fetchImpl` en CAO, CATI y tokenManager (como en n8n): exige convertir módulos singleton en fábricas; el mock de
  `globalThis.fetch` basta.
- Timeouts en `env.js`: no hay necesidad de configurarlos por ambiente.
- `trust proxy = true`: confiaría en cualquier XFF falsificado y express-rate-limit lo rechaza.
- Normalizar `req.ip` ya: nada lo usa (YAGNI); se documenta como regla.

**Decisión recomendada**:
- Causa externa en `err.cause` (estándar ES2022) y nunca en `details`.
- El `errorHandler` corta `details` en todo 5xx y registra todo 5xx.
- Mensajes fijos en los 503 de CAO y CATI.
- `AbortSignal.timeout` con 5 s en CAO (validar y keepalive), 5 s en el exchange de CATI y 10 s por defecto en `solicitar`, cubriendo también la lectura del cuerpo.
- `trust proxy = 1`, `vozLimiter` por usuario y eliminación de `crearLimiter`.

## 9. Preguntas abiertas (para David)

1. ¿Hay algo delante de `planogramas-api-dev`/`-prod` además del front end de App Service, como Front Door, Application
   Gateway, APIM o un backend enlazado de la SWA? `trust proxy = 1` asume que el navegador llama directo a `*.azurewebsites.net`.
2. Timeout del exchange de CATI: propongo **5 s**, como CAO, porque es una operación de autenticación y se suma al timeout
   de la llamada. ¿Lo dejamos en 5 s o en los 10 s por defecto de CATI?
3. ¿Está bien que el toast de un 503 de CATI muestre un mensaje fijo en vez de "CATI respondió con status N en /ruta"?
   (No hay pantalla que dependa del texto.)

## 10. Para Seguridad

1. Lo que se escribe en el log a partir de `err.cause`: confirmar que ni las causas de `fetch` (undici), ni las del SDK de OpenAI, ni
   las de Azure Blob incluyen el `Authorization`, la `x-api-key`, el `ek_` ni el SAS. En especial, que `RestError` de Azure
   no serialice la URL con la firma SAS ni la connection string.
2. Que la rama `err.status` del `errorHandler` siga devolviendo el `message` de errores de terceros que traen `.status`
   (body-parser, `APIError` de OpenAI si alguna escapara sin envolver). Hoy todos los `create` de OpenAI están envueltos;
   decidir si un 5xx sin `code` conocido debe usar un mensaje genérico.
3. Validar los mensajes fijos de CAO y CATI y que `catiStatus` nunca se serialice.
4. `trust proxy = 1` frente a XFF falsificado (solo se confía en la entrada más a la derecha) y la regla de normalización de `ip:puerto`.
5. `vozLimiter` por usuario: el cupo de 30/min se comparte entre `/transcribir`, `/sesion-streaming` y `/tts`. Confirmar que
   alcanza para el dictado (~22/min) más el TTS, o si el TTS necesita su propia instancia.

## 11. Deuda detectada

- **Cierra**: DT-15 (CAO sin timeout y `details` con la causa), DT-47 (limitadores por IP sin `trust proxy`) y DT-84 (timeouts no uniformes).
- **Nueva — Baja (back)**: `tokenManager.obtenerAccessToken` no deduplica el exchange en vuelo. El `Promise.all` de las 3
  búsquedas de catálogo con caché fría hace 3 exchanges simultáneos por usuario.
- **Corrección de DT-55 — Baja**: su justificación ("el token es de servicio") quedó desactualizada. El token de CATI ahora es
  por usuario (exchange del JWT de CAO), así que la promesa en vuelo de `listarSkusPorJerarquia` comparte el resultado de
  la llamada hecha con el token del primer usuario. El catálogo no depende del usuario, así que no hay fuga, pero un 401 o
  403 de CATI para ese usuario se propaga como 503 a los demás. Actualizar el texto de la deuda.
- **Backlog a registrar** (DT-105 en adelante, en el commit de docs): H3b, H9, H10, H11, H12, H13, con los textos de
  `DECISIONES-FASE9.md` §"Backlog".
