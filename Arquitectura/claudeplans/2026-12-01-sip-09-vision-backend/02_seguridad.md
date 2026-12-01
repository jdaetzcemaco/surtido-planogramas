# 02 — Seguridad e integridad (diseño) · SIP-09 extractor visual por el back

- **Fecha**: 2026-12-01 · **Rama**: `seg/sip-09-vision-backend` · **Base**: `2bff656`
- **Entradas**: `00_solicitud.md`, `01_arquitectura.md` y el código citado (por fragmentos).
- **Resumen**: el diseño del arquitecto es correcto en lo esencial (endpoint dedicado, regla A heredada
  del router, cliente inyectable, 503/504 sin `details`). Hay **3 huecos que rompen o filtran** si se
  implementa tal cual: el tope de 400 ítems del catálogo no existe en el front (JC V2 / Lienzo darían
  400), los mensajes de Joi devuelven el valor del `dataUrl` completo, y los errores de red de `fetch`
  llevan el host de n8n en `cause` (riesgo de fuga en logs). Se agregan `redirect: 'error'` y
  validación de `https` para que el secreto nunca viaje en claro ni a otro host.

## 1. Superficie afectada

| Elemento | Detalle |
|---|---|
| Endpoint nuevo | `POST /api/v1/agente-extractor/vision` (sin parámetros en URL: no hay IDOR posible) |
| Endpoints existentes | `POST /agente-extractor/{mensaje,imagen,facings,pdf-planograma}`: ganan el limitador general por usuario (H6) |
| Permisos | Regla **A** (`requiereAnalista`, `router.use` en `agenteExtractor.routes.js:13`), transitoria DT-11. `SEGURIDAD_PERMISOS.md:67` ya declara `agenteExtractor` = A (router): no cambia la matriz, solo agregar la fila `/vision` si el documento lista rutas |
| Tiendas | No aplica: el endpoint no lee ni escribe datos por tienda (`store` es texto libre de contexto para el prompt, hoy siempre `'Cemaco'`) |
| Tablas | Ninguna (sin BD, sin migraciones) |
| Secretos / config | `N8N_API_KEY` (secreto), `N8N_VISION_WEBHOOK_URL` (sensible: la URL fue pública), `N8N_AUTH_HEADER_NAME` (`SIP`, no secreto). Solo vía `back/src/config/env.js` |
| Integración | Back → n8n (Header Auth) → Anthropic (credencial de la organización, costo por llamada con `claude-opus` y `max_tokens: 16000`) |
| Front | `extractorVisionCatalogo.service.ts`, `extractorJCv2.service.ts`, `config/env.ts`, `.env.example`, workflows de CI |
| Artefacto | `n8n/planograma-vision-workflow.json` |

## 2. Controles requeridos

### Bloqueantes

**C1. El front no debe conocer ninguna URL de n8n.**
Dónde: `front/src/config/env.ts:6`, los dos services, `front/.env.example:2` y `:5`,
`.github/workflows/develop_planogramas-front-dev.yml:7,42`, `main_planogramas-front-prod.yml:8,43`,
`Arquitectura/DESPLIEGUE_AZURE.md:245-246`.
Verificación: `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` sin resultados;
`npx tsc -b` en front (si queda una importación de `N8N_VISION_WEBHOOK_URL` falla la compilación).
Tras el build, `grep -r "webhook" front/dist/assets` sin coincidencias con la ruta de n8n.

**C2. El secreto, el nombre del header y la URL nunca salen del cliente n8n: ni en la respuesta, ni en
`details`, ni en logs, ni en pruebas.**
Dónde: nuevo `back/src/infrastructure/n8n/n8nVisionClient.js`.
- Escenario de fuga concreto: con un host que no resuelve, `fetch` (undici) lanza
  `TypeError('fetch failed')` con `cause = Error('getaddrinfo ENOTFOUND <host-de-n8n>')`. Si el
  cliente hace `console.error(err)` o deja escapar el error sin `status`, el `errorHandler`
  (`errorHandler.js:56`) imprime el objeto completo con el `cause` y el host. En `NODE_ENV=development`
  además devuelve `err.message` en `details` (`errorHandler.js:62`).
- Regla: el cliente **envuelve todo** (fetch, lectura del cuerpo, parseo) en `try/catch` y siempre
  lanza un error propio con `status` + `code` + mensaje fijo, **sin `details` y sin `cause`**. El log
  permitido es solo: `status` HTTP de n8n, `err.name` y `err.cause?.code` (p. ej. `ENOTFOUND`), nunca
  `err.message`, `err.cause.message`, la URL ni los headers.
- **No** reutilizar `errorServicioNoDisponible` de `openaiClient.js:18-24` (pone `causa.message` en
  `details`; DT-15/H4).
- Las pruebas usan valores ficticios (`https://n8n.test/webhook/x`, `clave-de-prueba`), nunca los reales.
Verificación (prueba `n8nVisionClient.test.js`): con `fetchImpl` falso que lanza un error cuyo
`message` y `cause.message` contienen la URL ficticia y la clave ficticia, el error lanzado por
`analizar` cumple `status === 503`, `details === undefined`, `cause === undefined`, y
`JSON.stringify` + `message` no contienen ni la URL ni la clave. Capturar `console.error/warn` en la
prueba y afirmar que tampoco las contienen.

**C3. Sin configuración no se llama a n8n.**
Dónde: `n8nVisionClient.js` (al invocar `analizar`, no al cargar el módulo, para no tumbar el arranque).
Si falta cualquiera de las tres variables → 503 `SERVICE_UNAVAILABLE` sin invocar `fetchImpl`.
Verificación: prueba con `url: ''` / `apiKey: undefined` / `headerNombre: ''` → 503 y el `fetchImpl`
falso con contador en 0.

**C4. Esquema Joi del payload con topes en todo campo y mensajes que no repiten el valor.**
Dónde: `back/src/application/agenteExtractor/extractorVision.controller.js` (esquema exportado y usado
por `validarCuerpo` en la ruta y re-validado en el controller con `validarConJoi`).
- Topes de `01_arquitectura.md` §4, más los que faltan: `brand` string ≤ 200 o null; `photos[].dataUrl`
  con **`.max(4_000_000)`** (≈ 3 MB decodificado) además del patrón; `price` `number().min(0)` o null;
  `fixture.width/depth` `number().min(0).max(10000)`, `levels` `integer().min(0).max(50)`.
- **Escenario de fallo**: el mensaje por defecto de Joi para `string.pattern.base` es
  `"photos[0].dataUrl" with value "<valor completo>" fails to match...`. `validarCuerpo` usa
  `abortEarly: false`, así que un `dataUrl` mal formado (o 4 de ellos) devuelve en el 400 hasta
  varios MB de base64 reflejados, y el `errorHandler` los pone en `details`. Lo mismo para
  `imagen_url` con `string.uri`. Corrección: `.messages({ 'string.pattern.base': 'dataUrl debe ser
  una imagen JPEG, PNG o WebP en base64', 'string.max': ... })` en `dataUrl` e `imagen_url`.
- `validarCuerpo` es **estricto** (`validarQueryEstricta`, `allowUnknown: false`): una clave
  desconocida da 400, no se recorta. Eso contradice el "`stripUnknown`" de `01_arquitectura.md` §4 y
  es lo correcto aquí (más fuerte). El plan debe decirlo así y el esquema debe aceptar las dos formas
  de ítem: Visión catálogo (`specs`, sin `imagen_url`) y JC V2 (`imagen_url`, sin `specs`), ambos
  opcionales y `allow(null)`.
- El back **no** descarga `imagen_url` (sin SSRF). Debe quedar comentado en el esquema para que nadie
  lo agregue después sin revisión.
Verificación: pruebas del esquema con (a) payload real de Visión, (b) payload real de JC V2, (c) 5
fotos → 400, (d) 401 ítems → 400, (e) `dataUrl` `data:image/svg+xml;base64,...` → 400, (f) `dataUrl`
inválido de 1 MB → 400 cuyo cuerpo serializado mide < 2 KB, (g) clave extra en raíz → 400,
(h) `imagen_url: 'file:///etc/passwd'` o `javascript:` → 400.

**C5. Tope de 400 ítems coherente entre front y back (si no, el cambio rompe JC V2 y Lienzo).**
Escenario: `construirCatalogoJCv2.ts:46-54` y `construirCatalogoVision.ts:71` devuelven **todos** los
productos de las subcategorías, sin límite. Hoy funciona porque el nodo n8n recorta en silencio
(`catalog.slice(0, 400)`). Con el tope estricto del back, un planograma con > 400 SKU en sus
subcategorías recibe 400 y el extractor deja de funcionar; la salida fácil sería subir el tope del
back, lo que reabre el costo arbitrario.
Corrección: el front recorta a 400 antes de enviar (mismo comportamiento efectivo que hoy) con una
constante compartida y comentada; el back mantiene `max(400)` estricto. Ídem `photos.slice(0, 4)`
(Visión permite elegir fotos: verificar que la UI ya limita a 4).
Verificación: prueba Vitest de los dos `construirCatalogo*` (o del service) con 450 productos → 400
enviados.

**C6. Orden de middlewares: autenticación → regla A → limitador general → validación → limitador
visión → controller.**
Dónde: `agenteExtractor.routes.js`. `router.use(requiereAnalista)` debe quedar **antes** de
`router.use(agenteExtractorLimiter)`: el `keyGenerator` usa `req.usuario.numeroEmpleado`
(`rateLimit.js:37`), garantizado por `autenticacion.js:34` y por el guard. Un 403 no debe consumir
cupo ni tocar n8n.
Verificación: (a) `rutasProtegidas.test.js` sigue en verde (el guard es capa raíz previa); (b) en
`matrizPermisos.test.js` agregar `POST /agente-extractor/vision` con: sin token → 401, usuario
`tienda` (regla I) → 403, `sinPermisos` → 403, y un contador `n8n` (stub del cliente, igual que
`bd/cati/blob`) que queda en 0 en los tres casos; (c) 403 va antes que 400 (enviar cuerpo inválido con
usuario `tienda` → 403).

**C7. Limitadores por usuario (H6) con cupo verificable.**
Dónde: `rateLimit.js` — `agenteExtractorLimiter` (60 s, 30) y `visionLimiter` (5 min, 10), ambos con
`crearLimiterPorUsuario`, sin `skipFailedRequests` (comentario existente en `rateLimit.js:38`: si se
devuelve el cupo al fallar, abortar desde el cliente evade el límite). Las respuestas 503/504 de n8n
**sí** gastan cupo (cada una pudo costar una llamada a Anthropic).
Verificación (`rateLimitUsuario.test.js`): con `fetchImpl`/cliente falso, la 11.ª llamada válida del
usuario 1 en la ventana → 429 `RATE_LIMITED` y el cliente se invocó exactamente 10 veces; el usuario 2
en la misma ventana → 200 (cupo independiente); 15 cuerpos inválidos seguidos → 15 × 400 y la
siguiente válida → 200 (los 400 no gastan cupo de visión); 31 llamadas a cualquier ruta de
`/agente-extractor/*` → 429 en la 31.ª.

**C8. Timeout de 180 s que cubra también la lectura del cuerpo y nunca termine en 500.**
Dónde: `n8nVisionClient.js`. La misma `AbortSignal.timeout(timeoutMs)` se pasa a `fetch` y la
lectura (`await respuesta.text()`/`json()`) ocurre dentro del mismo `try`: si n8n envía headers a
tiempo y el cuerpo se cuelga, la lectura rechaza con `TimeoutError`. Si esa lectura quedara fuera del
`try`, el error escapa sin `status` → 500 + `console.error` completo (C2).
Mapeo: `err.name === 'TimeoutError'` → 504 `GATEWAY_TIMEOUT`; cualquier otro → 503.
Verificación: prueba con `timeoutMs: 20` y `fetchImpl` que (a) nunca resuelve respetando `signal` →
504; (b) resuelve con `ok: true` pero `text()` se cuelga hasta el abort → 504; (c) rechaza con
`TypeError` → 503.

**C9. La respuesta de n8n no se reenvía "tal cual": se valida forma y tamaño.**
Dónde: `n8nVisionClient.js` o el controller.
Escenarios: (a) el nodo "Formatear respuesta" del flujo devuelve `raw: text.slice(0, 500)` cuando el
modelo no produce JSON — texto del modelo que no forma parte del contrato; (b) si n8n (o un error de
configuración que apunte a otro servicio) responde 200 con HTML o con un JSON enorme, el back lo
retiene completo en memoria y lo reenvía al navegador.
Corrección: exigir `content-type` JSON, rechazar cuerpos > 2 MB (`content-length` y longitud del
texto leído) → 503; validar con Joi (`stripUnknown`) `{ fixtureSummary: string ≤ 2000, rows: array ≤ 50
de { name, confidence, items ≤ 200 de { sku|null, detectedName, facings, confidence, moduleId,
reason, alternatives ≤ 3 } } , error?: string ≤ 300 }`; si no cumple → 503 genérico. Se devuelve
solo el valor validado.
Verificación: prueba con respuesta que incluye `raw` y una clave extra → la salida no las trae;
respuesta `text/html` → 503; respuesta de 3 MB → 503.

**C10. La copia del flujo n8n en el repo no lleva secretos ni identificadores reales.**
Dónde: `n8n/planograma-vision-workflow.json`. Nodo Webhook: `"authentication": "headerAuth"` y
`"credentials": { "httpHeaderAuth": { "name": "Header Auth SIP" } }` **sin `id`** (igual que la
credencial "Anthropic API Key" actual); quitar `options.allowedOrigins`; en "Responder a la app"
quitar `responseHeaders` con `Access-Control-Allow-Origin: *`. No agregar el `webhookId`/URL de la
instancia real (el actual `"webhookId": "planograma-vision"` es la ruta, ya pública, no cambia).
Verificación: `node -e "JSON.parse(require('fs').readFileSync('n8n/planograma-vision-workflow.json'))"`
y `git grep -n -i "allowedOrigins\|Access-Control-Allow-Origin\|n8n.cloud" n8n/` sin resultados.

### Importantes

**C11. Exigir `https:` en `N8N_VISION_WEBHOOK_URL`.**
Escenario: una URL mal cargada en App Settings con `http://` envía el header secreto en claro.
Dónde: `n8nVisionClient.js` (o `env.js`): si `new URL(url).protocol !== 'https:'` → tratar como "no
configurado" (503, C3) y registrar una advertencia sin la URL. Permitir `http:` solo si
`NODE_ENV === 'test'` (o no permitirlo y usar `https://n8n.test` en pruebas con `fetchImpl` falso).
Verificación: prueba con `http://n8n.test/x` → 503 sin invocar `fetchImpl`.

**C12. `redirect: 'error'` en el `fetch` hacia n8n.**
Escenario: `fetch` sigue redirecciones por defecto y, en cambio de origen, solo quita `Authorization`
y cookies; el header personalizado `SIP` **se reenvía** al destino de la redirección. Un 3xx de n8n
(cambio de dominio, proxy, error de configuración) entregaría el secreto a un tercero.
Verificación: prueba que el `fetchImpl` falso recibe `init.redirect === 'error'`; y que un rechazo por
redirección se mapea a 503.

**C13. Validar el nombre y valor del header antes de usarlos.**
`N8N_AUTH_HEADER_NAME` debe cumplir `^[A-Za-z0-9!#$%&'*+.^_`|~-]+$` y `N8N_API_KEY` no puede tener
`\r`/`\n` ni estar vacío; si no → 503 "no configurado" (hoy `fetch` lanzaría `TypeError` con el
valor en el mensaje en algunas versiones de undici). Verificación: prueba con `headerNombre: 'SIP X'`
→ 503 sin `fetchImpl`.

**C14. H5 — OpenAI con timeout y reintentos explícitos y acotados.**
Dónde: `back/src/agents/openaiClient.js:14` → `new OpenAI({ apiKey, timeout: 60_000, maxRetries: 1 })`;
`completarConArchivo` por request `{ timeout: 200_000, maxRetries: 0 }` (con `maxRetries` por defecto
2, un PDF lento ocupa hasta 3 × 200 s y App Service corta a los 230 s dejando a OpenAI cobrando).
No cambiar `vozClient.js`. Verificación: prueba unitaria que inyecte/espíe el constructor o, como
mínimo, revisión de diff; el plan debe decir cuál.

**C15. Postman sin secretos y sin gastar créditos por defecto.**
Carpeta "Agente extractor — visión" con `{{token}}`/`{{baseUrl}}`; casos 401, 403 (si hay token de
implementador), 400 (cuerpo inválido) y 429. El caso 200 marcado como manual (cada ejecución cuesta
una llamada a Anthropic). Ninguna URL de n8n ni valor de `N8N_API_KEY` en el JSON.

**C16. `back/.env.example` solo con marcadores.**
El diff actual (`N8N_API_KEY=valor_de_api_key_n8n`, sin salto de línea final) se reemplaza por la
sección con `N8N_VISION_WEBHOOK_URL=https://<instancia>/webhook/<ruta>`, `N8N_API_KEY=<api-key>`,
`N8N_AUTH_HEADER_NAME=<nombre-header>`. Verificación: revisión del diff.

### Menores

**C17. Concurrencia por usuario.** Con 10 solicitudes/5 min y 180 s cada una, un usuario puede tener
10 sockets abiertos con ~12 MB retenidos cada uno (~120 MB). Recomendado: tope de 2 solicitudes
simultáneas por usuario (contador en memoria en el controller → 429). Si no se hace, registrarlo
como deuda.

**C18. Verificar que el limitador general (30/min) no rompe flujos legítimos.** Revisar si el Lienzo o
el chat del agente llaman a `/facings` o `/mensaje` en ráfaga (p. ej. una llamada por imagen o por
vuelta). Si alguno supera 30/min en uso normal, ajustar antes de aprobar el plan.

**C19. Rotación de la ruta del webhook (fuera de alcance, recomendación a David).** La URL sigue en el
historial de git; el único control es el Header Auth. Cambiar el `path` del webhook en n8n a uno no
adivinable y cargarlo solo en `N8N_VISION_WEBHOOK_URL` deja muerta la URL histórica sin reescribir
historial. `N8N_API_KEY` debe ser aleatorio (≥ 32 bytes) y no reutilizado en otro sistema.

**C20. Inyección en el prompt.** `store`, `category`, `fixture.name` y los campos del catálogo se
interpolan en el prompt del nodo "Construir request Claude". El riesgo está acotado (el resultado pasa
por la pantalla de revisión antes de aplicarse y React escapa el texto; no hay
`dangerouslySetInnerHTML` en `front/src`), pero las longitudes de C4 son el control. Sin acción extra.

## 3. Pruebas de abuso (el desarrollador debe cubrirlas)

| # | Caso | Resultado esperado | Prueba |
|---|---|---|---|
| A1 | `POST /agente-extractor/vision` sin `Authorization` | 401, n8n no invocado | `matrizPermisos.test.js` |
| A2 | Usuario solo PLA009/PLA010 (regla I) con cuerpo válido | 403, n8n no invocado, sin gastar cupo | `matrizPermisos.test.js` |
| A3 | Usuario regla I con cuerpo inválido | 403 (no 400) | `matrizPermisos.test.js` |
| A4 | Analista, 11.ª solicitud válida en 5 min | 429; cliente n8n invocado 10 veces | `rateLimitUsuario.test.js` |
| A5 | Analista B mientras A está en 429 | 200 | `rateLimitUsuario.test.js` |
| A6 | 5 fotos / 401 ítems / `image/svg+xml` / clave extra / `imagen_url` `javascript:` | 400 | prueba de esquema |
| A7 | `dataUrl` inválido de 1 MB | 400 con cuerpo < 2 KB (sin eco del valor) | prueba de esquema / HTTP |
| A8 | Cuerpo de 13 MB | 413, sin llegar al controller | prueba HTTP opcional |
| A9 | n8n responde 401/403 (header incorrecto) | 503 mensaje genérico, sin `details`; log solo con el status | `n8nVisionClient.test.js` |
| A10 | `fetch` falla con `ENOTFOUND <host>` | 503; ni respuesta ni logs contienen el host ni la clave | `n8nVisionClient.test.js` |
| A11 | n8n no responde / cuerpo colgado | 504 en ambos casos, nunca 500 | `n8nVisionClient.test.js` |
| A12 | n8n responde 302 a otro host | 503; `init.redirect === 'error'` | `n8nVisionClient.test.js` |
| A13 | n8n responde 200 con HTML, con 3 MB, o con `raw`/claves extra | 503 / 503 / salida sin `raw` | `n8nVisionClient.test.js` |
| A14 | Variables vacías o URL `http://` | 503 sin invocar `fetch` | `n8nVisionClient.test.js` |
| A15 | Catálogo de 450 productos en JC V2 | front envía 400, back responde 200 | Vitest del front |
| A16 | Búsqueda de la URL/variables en el repo | `git grep -i "n8n.cloud\|VITE_N8N"` vacío | criterio manual |

Regresión pedida en la solicitud: A1/A2 fallan hoy (la ruta no existe → 404) y A4/A11 también;
pasan después del cambio.

## 4. Deuda detectada

- **DT-16** (existente, "Parseo de body antes de autenticar"): el parser nuevo de 12 MB para
  `/vision` corre antes de la autenticación, igual que el de 21 MB del PDF. Es la misma deuda (H10 del
  backlog SIP): **actualizar DT-16** agregando `/vision`, no abrir una nueva.
- **DT-15** (existente): `errorServicioNoDisponible` de `openaiClient.js` sigue poniendo
  `causa.message` en `details` (H4). Este plan no lo corrige; C2 impide copiarlo al cliente n8n.
- **DT-07** (existente): se reduce con la carpeta Postman de `/vision`; no se cierra.
- **DT-11** (existente): `/vision` nace con regla A transitoria, sin permiso propio en CAO.
- **Nueva — DT-81** (Baja, back): limitadores en memoria del proceso; con más de una instancia de App
  Service el cupo es por instancia (ya aceptado en `01_arquitectura.md` §6, pero no registrado).
- **Nueva — DT-82** (Baja, back), solo si no se implementa C17: sin tope de solicitudes simultáneas
  por usuario en `/vision`.
- **Nueva — DT-83** (Baja, back): no hay cancelación encadenada; si el usuario cierra el modal, el
  back sigue esperando a n8n y Anthropic sigue cobrando (aceptado en `01_arquitectura.md` §6).
