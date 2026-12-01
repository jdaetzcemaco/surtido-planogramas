# PLAN — SIP-09: extractor visual por el back (sin webhook n8n en el front)

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Rama `seg/sip-09-vision-backend` · commit base `2bff656` · tamaño L · sin cambios de UI ni de BD.
> Entradas: `00_solicitud.md`, `01_arquitectura.md`, `02_seguridad.md` (misma carpeta).

## Objetivo

Los extractores visuales (Visión catálogo, JC V2 y Lienzo) dejan de llamar desde el navegador al
webhook de n8n `planograma-vision` (URL pública en el bundle, CORS `*`, proxy anónimo a Anthropic) y
pasan a llamar a un endpoint del back con sesión CAO, regla A y limitadores por usuario; el back
reenvía a n8n servidor a servidor con el header secreto. Para el usuario los modales funcionan igual.
Se incluyen H6 (limitador por usuario en `/agente-extractor/*`) y la parte OpenAI de H5.

## Decisiones

| Decisión | Razón |
|---|---|
| Endpoint dedicado `POST /api/v1/agente-extractor/vision`, no un proxy genérico `/n8n/*` | Un proxy genérico abre otra superficie de reenvío arbitrario. |
| El cliente n8n vive en infraestructura (`back/src/infrastructure/n8n/n8nVisionClient.js`) como fábrica inyectable `crearN8nVisionClient(...)` + funciones de módulo que usan una instancia perezosa leída de `env` | Permite probar con `fetchImpl` falso y valores ficticios; las pruebas HTTP reemplazan el módulo en `require.cache` (mismo patrón que `catiClient`/`blobClient` en `matrizPermisos.test.js`). |
| Validación **estricta** del cuerpo (`validarCuerpo` → `validarQueryEstricta`, clave desconocida = 400), no `stripUnknown` como decía `01_arquitectura.md` §4 | Más fuerte (C4). El esquema acepta las dos formas de ítem del catálogo (Visión con `specs`, JC V2 con `imagen_url`), ambas opcionales. El controller revalida con `validarConJoi` y reenvía solo el valor validado. |
| `imagen_url` se valida con patrón `^https?://` y `max(1000)`, **no** con `Joi.string().uri()` | `uri()` rechazaría URLs de CATI con espacios u otros caracteres y rompería JC V2; el back nunca descarga esa URL (sin SSRF), así que basta con excluir `file:`, `javascript:` y similares (C4-h). |
| La respuesta de n8n **no** se reenvía tal cual: el cliente exige JSON, ≤ 2 MB y forma validada con Joi (`stripUnknown`) | C9: descarta `raw` y claves extra, evita reenviar HTML o cuerpos enormes. |
| En la respuesta, `alternatives` se acepta hasta **10** elementos (no 3 como propone C9) | El prompt pide "hasta 3" pero el esquema de salida del modelo no impone `maxItems`; una 4.ª alternativa convertiría un análisis ya pagado en 503. 10 sigue acotando el tamaño. |
| `https:` obligatorio en `N8N_VISION_WEBHOOK_URL` en todos los ambientes, incluidas las pruebas | C11. Las pruebas usan `https://n8n.test/webhook/x` con `fetchImpl` falso; no hace falta una excepción por `NODE_ENV`. |
| Configuración inválida o incompleta se detecta al invocar `analizar`, no al cargar el módulo | C3: no tumba el arranque del API si faltan las variables; responde 503 sin llamar a n8n. |
| 503 `SERVICE_UNAVAILABLE` para toda falla del servicio externo (red, no-2xx, no JSON, forma inválida, redirección); 504 `GATEWAY_TIMEOUT` solo por `TimeoutError` | Consistencia con CATI/OpenAI (503). Ninguno lleva `details` ni `cause`. |
| Tope de 400 ítems y 4 fotos: el **front recorta** antes de enviar (mismo resultado efectivo que el `slice` actual del nodo n8n) y el **back rechaza** lo que exceda | C5: sin recorte en el front, JC V2/Lienzo con > 400 SKU darían 400. El front también recorta `specs` a 2000 y `label` a 100 para no chocar con los topes del back. |
| Limitadores: general `agenteExtractorLimiter` 30/min y `visionLimiter` 10 cada 5 min, ambos por usuario, sin `skipFailedRequests` | H6 / C7. Las 503/504 de n8n sí gastan cupo (pudieron costar una llamada a Anthropic). |
| Orden en el router: `requiereAnalista` → `agenteExtractorLimiter` → (en `/vision`) `validarCuerpo` → `visionLimiter` → controller | C6: un 403 no gasta cupo ni toca n8n; un 400 no gasta cupo de visión (sí del general, que es barato). |
| Parser propio `express.json({ limit: '12mb' })` para `/vision`, montado antes del global de 8 MB | 4 fotos JPEG ≤ 2000 px en base64 + catálogo de 400 ítems pueden pasar de 8 MB. |
| H5: `new OpenAI({ apiKey, timeout: 60_000, maxRetries: 1 })`; `completarConArchivo` por request `{ timeout: 200_000, maxRetries: 0 }`; `vozClient.js` no cambia | C14: el PDF lento con 2 reintentos por defecto supera los 230 s de App Service. Verificación por prueba unitaria (no solo revisión de diff). |
| **No** se implementa el tope de solicitudes simultáneas por usuario (C17) | Los modales deshabilitan el botón mientras analizan y hay pocos analistas; el limitador 10/5 min acota el costo. Se registra como deuda DT-82. |
| C18 verificado: el limitador general de 30/min no rompe flujos legítimos | `/mensaje` se llama una vez por mensaje del chat (`useAgenteExtractor.ts:75`); `/imagen` y `/pdf-planograma` una vez por acción del usuario; `/facings` no tiene consumidor en el front hoy. |
| Nombre del header: `N8N_AUTH_HEADER_NAME`, valor `SIP` (no secreto; confirmado por el usuario). Credencial en el JSON del flujo: `Header Auth SIP`, sin `id` | Respuestas de `00_solicitud.md`. |
| Postman: los casos 200 (consume créditos de Anthropic) y 403 (necesita un token sin regla A) se omiten por defecto en el Runner | C15 y `ESTANDAR_PRUEBAS_POSTMAN.md` §3. |
| Docs en commit separado del código | Convención del repo (`CLAUDE.md`). |

## Fuera de alcance

- Cargar `N8N_VISION_WEBHOOK_URL`, `N8N_API_KEY` y `N8N_AUTH_HEADER_NAME` en App Settings de
  `planogramas-api-dev` y `planogramas-api-prod` (lo hace David/infraestructura; queda anotado en
  `DESPLIEGUE_AZURE.md`). El back debe desplegarse con las variables **antes o junto** con el front.
- Borrar la variable `VITE_N8N_VISION_WEBHOOK_URL` del repo fork en GitHub.
- Ajustar CORS y rotar la ruta del webhook en la instancia real de n8n (recomendación C19 para David:
  cambiar el `path` a uno no adivinable y usar un `N8N_API_KEY` aleatorio de ≥ 32 bytes).
- Reescribir el historial de git.
- Limpiar `front/.env.local` y `front/dist/` locales (ignorados por git; recomendado a David).
- Tope de solicitudes simultáneas por usuario (DT-82), cancelación encadenada al cerrar el modal
  (DT-83), parseo antes de autenticar (DT-16), `details` con `causa.message` en `openaiClient`
  (DT-15/H4), timeouts uniformes de CAO/CATI (resto de H5), P10, H1–H4, H7, H8 y demás SIP.
- Documentar en `ENDPOINTS.md` los otros endpoints de `agente-extractor` (DT-85).
- Publicar o desplegar; nada contra PROD.

## Contratos

### `POST /api/v1/agente-extractor/vision` (nuevo)

- **Permiso**: regla A (`requiereAnalista`, transitoria DT-11), heredada del `router.use` de
  `agenteExtractor.routes.js`. Sesión CAO obligatoria (middleware de autenticación existente).
- **Límite de cuerpo**: 12 MB (`application/json`).
- **Limitadores**: 30/min por usuario en todo `/agente-extractor/*`; 10 cada 5 min por usuario en `/vision`.

**Request** (nombres en inglés: frontera con n8n, igual que hoy). Clave desconocida en cualquier nivel → 400.

| Campo | Regla Joi |
|---|---|
| `store` | `string().min(1).max(100).required()` |
| `category` | `string().allow('', null).max(200)` (opcional) |
| `fixture` | `object({ name: string().allow('', null).max(200), width: number().min(0).max(10000).allow(null), levels: number().integer().min(0).max(50).allow(null), depth: number().min(0).max(10000).allow(null) }).required()` |
| `photos` | `array().min(1).max(4).items(object({ id: string().min(1).max(50).required(), label: string().allow('').max(100).required(), dataUrl })).required()` |
| `photos[].dataUrl` | `string().max(4_000_000).pattern(/^data:image\/(jpeg\|png\|webp);base64,[A-Za-z0-9+/=]+$/).required()` con `.messages()` propios (ver T2) |
| `catalog` | `array().max(400).items(item).required()` |
| `catalog[]` (item) | `sku: string().min(1).max(50).required()`, `name: string().allow('', null).max(300)`, `brand: string().allow('', null).max(200)`, `category: string().allow('', null).max(200)`, `price: number().min(0).allow(null)`, `dimensions: string().allow('', null).max(200)`, `specs: string().allow('', null).max(2000)` (opcional, Visión), `imagen_url: string().allow('', null).max(1000).pattern(/^https?:\/\//i)` (opcional, JC V2) |

**Response 200**: `ResultadoExtraccionVision` validado (las claves no listadas se descartan, p. ej. `raw`):

```json
{ "fixtureSummary": "string ≤ 2000", "rows": [ { "name": "…", "confidence": 0-100, "items": [
  { "sku": "string|null", "detectedName": "…", "facings": 0-1000, "confidence": 0-100,
    "moduleId": "…", "reason": "…", "alternatives": [ { "sku": "…", "name": "…", "confidence": 0-100 } ] } ] } ],
  "error": "string ≤ 300 (opcional: el modelo declinó o no produjo JSON)" }
```

**Errores** (forma `{ error: { code, message, details? } }`; solo el 400 lleva `details`):

| Status | `code` | Cuándo | `message` |
|---|---|---|---|
| 400 | `VALIDATION_ERROR` | Cuerpo inválido; antes del limitador de visión | `Datos de entrada inválidos` (+ `details` con mensajes que **no** repiten el valor) |
| 401 | `UNAUTHORIZED` | Sin sesión CAO | (existente) |
| 403 | `FORBIDDEN` | Usuario sin regla A | (existente) |
| 413 | `ERROR` | Cuerpo > 12 MB | (body-parser) |
| 429 | `RATE_LIMITED` | > 30/min en `/agente-extractor/*` | `Demasiadas solicitudes, intenta de nuevo en unos segundos` |
| 429 | `RATE_LIMITED` | > 10 cada 5 min en `/vision` | `Alcanzaste el límite de análisis visuales (10 cada 5 minutos); espera unos minutos e inténtalo de nuevo` |
| 503 | `SERVICE_UNAVAILABLE` | Variables n8n ausentes o inválidas (sin llamar a n8n); error de red; redirección; n8n no-2xx (incl. 401/403); respuesta no JSON, > 2 MB o con forma inválida | `El extractor visual no está disponible, intenta más tarde` |
| 504 | `GATEWAY_TIMEOUT` | `AbortSignal.timeout(180_000)` agotado (conexión o lectura del cuerpo) | `El extractor visual tardó demasiado en responder; intenta con menos fotos` |

**Front**: los tipos `SolicitudExtraccionVision`, `SolicitudExtraccionJCv2`, `ResultadoExtraccionVision`
(`front/src/types/extractorVisionCatalogo.ts`, `extractorJCv2.ts`) **no cambian**. Se quita
`N8N_VISION_WEBHOOK_URL` de `front/src/config/env.ts`.

## Datos

Sin cambios de BD (no se usa la migración `019`). Variables nuevas del back (solo vía
`back/src/config/env.js`): `N8N_VISION_WEBHOOK_URL` (sensible), `N8N_API_KEY` (secreto, ya existe en
`back/.env` local), `N8N_AUTH_HEADER_NAME` (= `SIP`, no secreto). Sin valores por defecto.

## Seguridad (controles obligatorios)

Los IDs `C*` y `A*` remiten a `02_seguridad.md`.

| # | Control | Dónde | Cómo se prueba |
|---|---|---|---|
| C1 | El front no conoce ninguna URL de n8n | `front/src/config/env.ts`, los dos services, `front/.env.example`, workflows de CI, `DESPLIEGUE_AZURE.md` | `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` vacío (tras T8, T9 y T12); `npx tsc -b`; tras `npm run build`, `grep -ri "webhook" front/dist/assets` sin la ruta de n8n (A16) |
| C2 | URL, nombre del header y secreto nunca salen del cliente: ni en respuesta, `details`, `cause`, logs ni pruebas. Log permitido: status de n8n, `err.name`, `err.cause?.code` (solo si cumple `/^[A-Z_]+$/`). No reutilizar `errorServicioNoDisponible` de `openaiClient.js` | `n8nVisionClient.js` | `n8nVisionClient.test.js` (A9, A10) con valores ficticios y captura de logs |
| C3 | Sin configuración válida no se llama a n8n (503) | `n8nVisionClient.js` | `n8nVisionClient.test.js` (A14): `fetchImpl` con contador en 0 |
| C4 | Esquema Joi con topes en todo campo, estricto, mensajes sin eco del valor, `imagen_url` sin fetch (comentado) | `extractorVision.schemas.js` | `extractorVisionSchemas.test.js` (A6, A7) + prueba HTTP del cuerpo de 9 MB |
| C5 | Tope 400 ítems / 4 fotos coherente front–back | `front/src/utils/topesExtractorVision.ts`, `construirCatalogo*.ts`, services | `topesExtractorVision.test.ts` (A15) |
| C6 | Orden auth → regla A → limitador general → validación → limitador visión → controller | `agenteExtractor.routes.js` | `matrizPermisos.test.js` (A1, A2, A3) con contador `n8n`; `rutasProtegidas.test.js` sigue en verde |
| C7 | Limitadores por usuario con cupo verificable | `rateLimit.js` | `agenteExtractorVision.test.js` (A4, A5) |
| C8 | Timeout de 180 s cubre conexión y lectura del cuerpo; nunca 500 | `n8nVisionClient.js` | `n8nVisionClient.test.js` (A11) |
| C9 | Respuesta de n8n validada en tipo, tamaño y forma | `n8nVisionClient.js` + `schemaRespuestaVision` | `n8nVisionClient.test.js` (A13) |
| C10 | Flujo n8n del repo con Header Auth, sin CORS `*`, sin secretos ni ids | `n8n/planograma-vision-workflow.json` | `node -e "JSON.parse(...)"`; `git grep -n -i "allowedOrigins\|Access-Control-Allow-Origin\|n8n.cloud" n8n/` vacío |
| C11 | `https:` obligatorio en la URL | `n8nVisionClient.js` | `http://n8n.test/x` → 503 sin `fetchImpl` |
| C12 | `redirect: 'error'` en el `fetch` | `n8nVisionClient.js` | `init.redirect === 'error'`; rechazo por redirección → 503 (A12) |
| C13 | Nombre y valor del header validados | `n8nVisionClient.js` | `headerNombre: 'SIP X'` y `apiKey` con `\n` → 503 sin `fetchImpl` |
| C14 | OpenAI con timeout y reintentos explícitos | `openaiClient.js` | `back/test/agents/openaiClient.test.js` |
| C15 | Postman sin secretos ni URL de n8n, 200 manual | `postman/planogramas-import.postman_collection.json` | Revisión del diff + `git grep -n -i "n8n" postman/planogramas-import.postman_collection.json` sin URL |
| C16 | `back/.env.example` solo con marcadores | `back/.env.example` | Revisión del diff |

## UX (resumen para implementar)

Sin cambios de UI. Los mensajes de 429/503/504 llegan al toast existente vía `mensajeDeError`
(`front/src/utils/errors.ts`), que ya usa `ApiError.message` y el texto estándar de 403. Los
modales siguen revisando `respuesta.error` para el caso "el modelo declinó".

## Tareas

### T1 — Variables de entorno del back
- **Archivos**: modificar `back/src/config/env.js` · modificar `back/.env.example`
- **Qué hacer**:
  - En `env.js`, después del bloque `openai`, agregar:
    ```js
    // n8n — flujo de extracción visual (Claude Vision). El back llama al webhook servidor a servidor
    // con Header Auth; la URL y la clave nunca llegan al front (SIP-09).
    n8n: {
      visionWebhookUrl: process.env.N8N_VISION_WEBHOOK_URL,
      apiKey:           process.env.N8N_API_KEY,
      headerNombre:     process.env.N8N_AUTH_HEADER_NAME,
    },
    ```
    Sin valores por defecto.
  - En `back/.env.example`, reemplazar la línea agregada sin commit (`N8N_API_KEY=valor_de_api_key_n8n`)
    por esta sección, con salto de línea final:
    ```
    # ─── N8N (extractor visual) ───────────────────────────────────────────────────
    # Webhook del flujo planograma-vision (solo https). Header Auth: nombre y valor del header.
    N8N_VISION_WEBHOOK_URL=https://<instancia>/webhook/<ruta>
    N8N_API_KEY=<api-key>
    N8N_AUTH_HEADER_NAME=<nombre-header>
    ```
- **Criterios de aceptación**:
  - [ ] Ningún otro archivo lee `process.env.N8N_*`.
  - [ ] `back/.env.example` sin URL real ni valor real; termina en salto de línea (C16).
  - [ ] El API arranca sin las variables definidas.
- **Pruebas**: cubiertas por T3 (configuración ausente → 503) y `npm test` en verde.
- **Depende de**: —

### T2 — Esquemas Joi de solicitud y respuesta
- **Archivos**: crear `back/src/application/agenteExtractor/extractorVision.schemas.js` · crear `back/test/application/extractorVisionSchemas.test.js`
- **Qué hacer**:
  - Exportar `{ schemaSolicitudVision, schemaRespuestaVision, MAX_FOTOS_VISION: 4, MAX_ITEMS_CATALOGO_VISION: 400 }`.
  - `schemaSolicitudVision`: exactamente la tabla "Request" de Contratos. Para `dataUrl` e `imagen_url`
    definir `.messages()` que usen solo `{{#label}}` (nunca `{:[.]}` ni `{{#value}}`):
    ```js
    const MENSAJES_DATA_URL = {
      'string.base':         '{{#label}} debe ser texto',
      'string.max':          '{{#label}} supera el tamaño máximo permitido',
      'string.pattern.base': '{{#label}} debe ser una imagen JPEG, PNG o WebP en base64',
    };
    const MENSAJES_IMAGEN_URL = {
      'string.base':         '{{#label}} debe ser texto',
      'string.max':          '{{#label}} supera el largo máximo permitido',
      'string.pattern.base': '{{#label}} debe ser una URL http o https',
    };
    ```
    Comentario obligatorio sobre `imagen_url`: "El back NO descarga esta URL (sin SSRF): solo se reenvía
    a n8n. No agregar un fetch sin revisión de seguridad."
  - `schemaRespuestaVision` (se valida con `stripUnknown: true` en T3):
    `fixtureSummary: string().allow('').max(2000).required()`;
    `rows: array().max(50).items(object({ name: string().allow('').max(300).required(), confidence: number().min(0).max(100).required(), items: array().max(200).items(itemRespuesta).required() })).required()`;
    `itemRespuesta = object({ sku: string().allow('', null).max(50).required(), detectedName: string().allow('').max(300).required(), facings: number().integer().min(0).max(1000).required(), confidence: number().min(0).max(100).required(), moduleId: string().allow('').max(50).required(), reason: string().allow('').max(500).required(), alternatives: array().max(10).items(object({ sku: string().allow('').max(50).required(), name: string().allow('').max(300).required(), confidence: number().min(0).max(100).required() })).required() })`;
    `error: string().max(300)` opcional.
- **Criterios de aceptación**:
  - [ ] Un payload real de Visión (ítems con `specs`) y uno real de JC V2 (ítems con `imagen_url`) pasan `validarQueryEstricta`.
  - [ ] Ningún mensaje de error de `dataUrl` o `imagen_url` contiene el valor recibido.
- **Pruebas** (`extractorVisionSchemas.test.js`, con `validarQueryEstricta` de `back/src/application/compartido/validacion.js`):
  (a) payload Visión válido; (b) payload JC V2 válido; (c) 5 fotos → error; (d) 401 ítems → error;
  (e) `data:image/svg+xml;base64,AAAA` → error; (f) `dataUrl` inválido de 1 MB (`'x'.repeat(1_000_000)`) → error cuyo `JSON.stringify(err.details.map(d => d.message))` mide < 2 KB;
  (g) clave extra en la raíz → error; (h) `imagen_url: 'file:///etc/passwd'` y `'javascript:alert(1)'` → error;
  (i) `photos: []` → error; (j) respuesta con `raw` y clave extra validada con `stripUnknown` → salida sin esas claves;
  (k) respuesta con 4 alternativas → válida.
- **Depende de**: —

### T3 — Cliente n8n del extractor visual
- **Archivos**: crear `back/src/infrastructure/n8n/n8nVisionClient.js` · crear `back/test/infrastructure/n8nVisionClient.test.js`
- **Qué hacer**:
  - Firma:
    ```js
    /**
     * @param {{ url?: string, apiKey?: string, headerNombre?: string, timeoutMs?: number,
     *           fetchImpl?: typeof fetch, registrar?: (msg: string) => void }} opciones
     * @returns {{ analizar: (payload: object) => Promise<object> }}
     */
    function crearN8nVisionClient({ url, apiKey, headerNombre, timeoutMs = 180_000, fetchImpl = fetch, registrar = (m) => console.warn(m) })
    ```
    Exportar `module.exports = { crearN8nVisionClient, analizar }`, donde `analizar(payload)` crea de forma
    perezosa (primera llamada) un cliente con `env.n8n.visionWebhookUrl/apiKey/headerNombre` y delega.
    Ninguna prueba usa la instancia por defecto.
  - Clase interna `class ErrorExtractorVision extends Error` con `status` y `code`; **sin** `details` ni `cause`.
    Fábricas: `noDisponible()` → 503 `SERVICE_UNAVAILABLE` + mensaje de Contratos; `tiempoAgotado()` → 504 `GATEWAY_TIMEOUT`.
  - `configuracionValida()`: `url` string que `new URL(url)` acepta y `protocol === 'https:'` (C11);
    `apiKey` string no vacía sin `\r` ni `\n` (C13); `headerNombre` cumple `/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/` (C13).
    Si no → `registrar('[n8nVision] configuración incompleta o inválida')` y lanzar `noDisponible()` sin llamar a `fetchImpl` (C3).
  - Flujo de `analizar(payload)`, **todo dentro de un único `try`** (C2, C8):
    1. `const respuesta = await fetchImpl(url, { method: 'POST', headers: { 'Content-Type': 'application/json', [headerNombre]: apiKey }, body: JSON.stringify(payload), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) })` (C12).
    2. `!respuesta.ok` → `registrar(\`[n8nVision] n8n respondió ${respuesta.status}\`)` y `noDisponible()`.
    3. `content-type` sin `application/json` → `noDisponible()`. `content-length` > `2 * 1024 * 1024` → `noDisponible()`.
    4. `const texto = await respuesta.text()` (mismo `try`, la señal también corta la lectura); `Buffer.byteLength(texto) > 2 MB` → `noDisponible()`.
    5. `JSON.parse(texto)`; validar con `schemaRespuestaVision` (`abortEarly: true, stripUnknown: true`); error → `noDisponible()`; devolver `value`.
  - `catch (err)`: si `err instanceof ErrorExtractorVision` → relanzar; si `err?.name === 'TimeoutError'` →
    `registrar('[n8nVision] tiempo agotado')` y `tiempoAgotado()`; cualquier otro →
    `registrar(\`[n8nVision] falla de conexión: ${err?.name ?? 'Error'}${codigoSeguro}\`)` (donde `codigoSeguro` es
    ` ${err.cause.code}` solo si cumple `/^[A-Z_]+$/`) y `noDisponible()`. Nunca registrar `err`, `err.message`,
    `err.cause.message`, la URL ni los headers.
- **Criterios de aceptación**:
  - [ ] Ninguna ruta de error termina en 500 ni en `console.error(err)`.
  - [ ] Los errores lanzados no tienen `details` ni `cause`.
  - [ ] Ninguna prueba contiene la URL ni la clave reales (solo `https://n8n.test/webhook/x`, `clave-de-prueba`, `SIP`).
- **Pruebas** (`n8nVisionClient.test.js`, `node:test`, `fetchImpl` falso; `t.mock.method(console, 'warn'|'error')` y `registrar` capturado):
  - Éxito: el `fetchImpl` recibe la URL, `init.headers.SIP === 'clave-de-prueba'`, `init.redirect === 'error'`, `init.signal` definido; la salida no trae `raw` ni claves extra (A13).
  - A9: `fetchImpl` → `{ ok: false, status: 401 }` → 503, `details === undefined`, log solo con `401`.
  - A10: `fetchImpl` lanza `TypeError('fetch failed … https://n8n.test/webhook/x clave-de-prueba')` con `cause = Object.assign(new Error('getaddrinfo ENOTFOUND n8n.test'), { code: 'ENOTFOUND' })` → 503; `err.cause === undefined`; ni `err.message`, `JSON.stringify(err)` ni ningún log capturado contienen `n8n.test` ni `clave-de-prueba`.
  - A11: `timeoutMs: 20` y (a) `fetchImpl` que nunca resuelve y rechaza con `init.signal.reason` al abortar → 504; (b) `fetchImpl` que resuelve `ok: true` con `text()` que rechaza con `init.signal.reason` al abortar → 504; (c) `fetchImpl` que rechaza con `TypeError` → 503.
  - A12: `fetchImpl` que rechaza con `TypeError('redirect mode is set to error')` → 503.
  - A13: `content-type: text/html` → 503; cuerpo de 3 MB → 503; JSON con forma inválida (`rows` no array) → 503.
  - A14 / C11 / C13: `url: ''`, `apiKey: undefined`, `headerNombre: ''`, `url: 'http://n8n.test/x'`, `headerNombre: 'SIP X'`, `apiKey: 'a\nb'` → 503 cada uno con contador de `fetchImpl` en 0.
- **Depende de**: T1, T2

### T4 — Limitadores del agente extractor (H6)
- **Archivos**: modificar `back/src/infrastructure/http/middlewares/rateLimit.js`
- **Qué hacer**: agregar y exportar dos instancias con `crearLimiterPorUsuario` (sin `skipFailedRequests`):
  ```js
  // Agente extractor (H6): cada llamada consume créditos de OpenAI o Anthropic. General para todo
  // /agente-extractor/* y uno más estricto para /vision (cada análisis es una llamada a Claude Opus).
  const agenteExtractorLimiter = crearLimiterPorUsuario({
    windowMs: 60 * 1000, limit: 30, mensaje: 'Demasiadas solicitudes, intenta de nuevo en unos segundos',
  });
  const visionLimiter = crearLimiterPorUsuario({
    windowMs: 5 * 60 * 1000, limit: 10,
    mensaje: 'Alcanzaste el límite de análisis visuales (10 cada 5 minutos); espera unos minutos e inténtalo de nuevo',
  });
  ```
  Actualizar el comentario de cabecera del archivo para mencionar el agente extractor.
- **Criterios de aceptación**:
  - [ ] Ambos exportados; los limitadores existentes no cambian.
- **Pruebas**: en T5 (`agenteExtractorVision.test.js`), contra el router real; `rateLimitUsuario.test.js` sigue en verde.
- **Depende de**: —

### T5 — Controller, ruta y parser de `/vision`
- **Archivos**: crear `back/src/application/agenteExtractor/extractorVision.controller.js` · modificar `back/src/infrastructure/http/routes/agenteExtractor.routes.js` · modificar `back/src/infrastructure/http/app.js` · crear `back/test/http/agenteExtractorVision.test.js` · modificar `back/test/http/matrizPermisos.test.js`
- **Qué hacer**:
  - Controller (patrón de `extractorImagenNumerada.controller.js`, sin lógica extra):
    ```js
    const { schemaSolicitudVision } = require('./extractorVision.schemas');
    const { validarConJoi } = require('../compartido/validacion');
    const n8nVisionClient = require('../../infrastructure/n8n/n8nVisionClient');

    /** POST /agente-extractor/vision — reenvía a n8n solo el cuerpo validado. Sin persistencia. */
    async function analizar(req, res, next) {
      try {
        const datos = validarConJoi(schemaSolicitudVision, req.body);
        res.json(await n8nVisionClient.analizar(datos));
      } catch (err) { next(err); }
    }
    module.exports = { analizar };
    ```
    Llamar siempre `n8nVisionClient.analizar(...)` sobre el objeto del módulo (no desestructurar al cargar), para que el stub de las pruebas funcione.
  - Ruta: después de `router.use(requiereAnalista)` agregar `router.use(agenteExtractorLimiter)` y
    `router.post('/vision', validarCuerpo(schemaSolicitudVision), visionLimiter, controllerVision.analizar)`
    con comentario `// POST /agente-extractor/vision — extractor visual (Claude vía n8n, servidor a servidor). Body de 12 MB: ver app.js`.
    Importar `validarCuerpo` de `../middlewares/validarCuerpo` y los limitadores de `../middlewares/rateLimit`.
  - `app.js`: junto a la línea del parser de `pdf-planograma` (antes del global de 8 MB) agregar
    `app.use('/api/v1/agente-extractor/vision', express.json({ limit: '12mb' }));`.
- **Criterios de aceptación**:
  - [ ] Sin token → 401; regla I o sin permisos → 403 sin tocar n8n ni gastar cupo; regla I con cuerpo inválido → 403 (no 400).
  - [ ] Cuerpo de 9 MB inválido de analista → 400 (no 413) con respuesta < 2 KB; cuerpo > 12 MB → 413 con forma estándar.
  - [ ] 11.ª solicitud válida del mismo usuario en 5 min → 429 y el cliente invocado exactamente 10 veces.
- **Pruebas**:
  - `matrizPermisos.test.js`: agregar `n8n: 0` a `accesos`; `reemplazarModulo('infrastructure/n8n/n8nVisionClient.js', crearStub('n8n'))`;
    incluir `accesos.n8n` en las sumas de `verificar` (mensaje "tocó BD/CATI/Blob/n8n"); agregar `['POST', '/agente-extractor/vision']`
    a `PROHIBIDAS_TIENDA` (cubre A2/A3 para `tienda` y `sinPermisos`, el cuerpo `{}` es inválido); agregar
    `verificar('noexiste', 'POST', '/agente-extractor/vision', 401)` (A1) y `verificar('analista', 'POST', '/agente-extractor/vision', 'pasa')` (llega a validación: 400; **falla antes del cambio** con 404).
    Nuevo test `'extractor visual: 9 MB inválido → 400 corto; 13 MB → 413'`: cuerpo `{ photos: [{ id: 'a', label: '', dataUrl: 'x'.repeat(9_000_000) }] }` con `Bearer analista` → 400, `texto.length < 2048`, sin `xxxx` en el texto; cuerpo de 13 MB → 413 con `error.code` y `error.message` (A7, A8).
  - `agenteExtractorVision.test.js` (nuevo; **falla antes del cambio**: la ruta no existe): reemplazar en `require.cache`
    `src/infrastructure/n8n/n8nVisionClient.js` por `{ analizar: async () => { llamadas++; return { fixtureSummary: '', rows: [] }; } }`;
    montar `express()` con `express.json({ limit: '12mb' })`, un middleware que pone `req.usuario` desde el header `x-empleado`
    con permisos `PLA001`–`PLA010`, `app.use('/agente-extractor', require('.../agenteExtractor.routes'))` y el `errorHandler`. Casos:
    (A4) usuario `V1`: 10 válidas → 200, la 11.ª → 429 `RATE_LIMITED`, `llamadas === 10`;
    (A5) usuario `V2` en la misma ventana → 200;
    (C7) usuario `V3`: 15 cuerpos inválidos → 400 ×15, la siguiente válida → 200;
    (C7) usuario `V4`: 30 cuerpos inválidos a `/vision` → 400 ×30, la 31.ª → 429 (limitador general);
    clave extra en la raíz → 400. Usar un payload válido mínimo (1 foto `data:image/jpeg;base64,AAAA`, `catalog: []`).
  - `rutasProtegidas.test.js` sigue en verde sin cambios.
- **Depende de**: T2, T3, T4

### T6 — H5: timeouts y reintentos de OpenAI
- **Archivos**: modificar `back/src/agents/openaiClient.js` · crear `back/test/agents/openaiClient.test.js`
- **Qué hacer**:
  - `obtenerCliente()`: `new OpenAI({ apiKey: env.openai.apiKey, timeout: 60_000, maxRetries: 1 })` con comentario
    "H5: explícitos para quedar bajo el corte de 230 s de App Service".
  - `completarConArchivo`: pasar segundo argumento a `openai.chat.completions.create(body, { timeout: 200_000, maxRetries: 0 })`
    con comentario (PDF con gpt-5: un reintento superaría los 230 s).
  - No tocar `errorServicioNoDisponible` (DT-15) ni `back/src/agents/voz/vozClient.js`.
- **Criterios de aceptación**:
  - [ ] Cliente con `timeout === 60000` y `maxRetries === 1`; `completarConArchivo` llama con `{ timeout: 200_000, maxRetries: 0 }`.
- **Pruebas** (`openaiClient.test.js`; antes de `require`, `process.env.OPENIA_TOKEN = 'sk-prueba'`):
  (a) `obtenerCliente().timeout === 60_000` y `.maxRetries === 1`;
  (b) `t.mock.method(obtenerCliente().chat.completions, 'create', async () => ({ choices: [{ message: { content: '{"ok":true}' } }] }))`,
  llamar `completarConArchivo({ instrucciones: 'i', texto: 't', archivoBase64: 'AA', nombreArchivo: 'a.pdf', mimeType: 'application/pdf', jsonSchema: { name: 'x', schema: {} }, modelo: 'gpt-4o-mini' })`
  y afirmar que `create.mock.calls[0].arguments[1]` es `{ timeout: 200_000, maxRetries: 0 }`. Ambas fallan antes del cambio.
- **Depende de**: —

### T7 — Front: topes compartidos del extractor visual
- **Archivos**: crear `front/src/utils/topesExtractorVision.ts` · crear `front/src/utils/topesExtractorVision.test.ts` · modificar `front/src/utils/construirCatalogoVision.ts` · modificar `front/src/utils/construirCatalogoJCv2.ts`
- **Qué hacer**:
  - `topesExtractorVision.ts`:
    ```ts
    // Topes del POST /agente-extractor/vision. Deben coincidir con extractorVision.schemas.js del back:
    // si el front envía más, el back responde 400. Antes los aplicaba n8n en silencio (slice).
    export const MAX_FOTOS_EXTRACTOR_VISION = 4;
    export const MAX_ITEMS_CATALOGO_VISION = 400;
    export const MAX_LARGO_SPECS_VISION = 2000;
    export const MAX_LARGO_ETIQUETA_FOTO_VISION = 100;

    export function recortarSolicitudVision<T extends { photos: FotoMuebleVision[]; catalog: Array<{ specs?: string | null }> }>(solicitud: T): T
    ```
    Devuelve una copia con `photos.slice(0, 4)` (cada `label` recortado a 100), `catalog.slice(0, 400)` y, en los
    ítems que tengan `specs` string, `specs.slice(0, 2000)`. No muta la entrada.
  - `construirCatalogoVision`: recortar `[...porSku.values()].slice(0, MAX_ITEMS_CATALOGO_VISION)` **antes** de `enLotes`
    (evita pedir fichas técnicas de SKU que no se enviarán; mismo orden que el `slice` que hacía n8n).
  - `construirCatalogoJCv2`: `.slice(0, MAX_ITEMS_CATALOGO_VISION)` antes del `.map(aProductoJCv2)`.
- **Criterios de aceptación**:
  - [ ] Con 450 productos se envían los primeros 400, en el mismo orden.
- **Pruebas** (`topesExtractorVision.test.ts`, Vitest): 450 ítems → 400 (primero y último esperados) (A15);
  6 fotos → 4; `specs` de 3000 → 2000; `label` de 150 → 100; ítems JC V2 sin `specs` intactos; la entrada no se muta.
- **Depende de**: —

### T8 — Front: services contra el back y limpieza de la URL de n8n
- **Archivos**: modificar `front/src/services/extractorVisionCatalogo.service.ts` · modificar `front/src/services/extractorJCv2.service.ts` · modificar `front/src/config/env.ts` · modificar `front/.env.example` · modificar `front/src/components/dominio/modales/ExtractorVisionCatalogoModal/ExtractorVisionCatalogoModal.tsx` · modificar `front/src/components/dominio/modales/ExtractorJCv2Modal/ExtractorJCv2Modal.tsx`
- **Qué hacer**:
  - Services (sin chequeo de URL ni mensajes que mencionen n8n):
    ```ts
    export const extractorVisionCatalogoService = {
      analizar: (solicitud: SolicitudExtraccionVision) =>
        httpClient.post<ResultadoExtraccionVision>('/agente-extractor/vision', recortarSolicitudVision(solicitud)),
    };
    ```
    Igual en `extractorJCv2Service` con sus tipos. Actualizar el comentario de cabecera de `extractorJCv2.service.ts`:
    "JC V2 usa el mismo endpoint del back que Visión catálogo; la diferencia está en el payload (catalog con imagen_url)".
  - `env.ts`: quitar `N8N_VISION_WEBHOOK_URL` y su comentario.
  - `front/.env.example`: quitar las líneas `VITE_N8N_VISION_WEBHOOK_URL=…`, `VITE_N8N_JCV2_WEBHOOK_URL=…` y el comentario del webhook JC V2.
  - Modales Visión y JC V2: reemplazar la constante local `MAX_FOTOS = 4` por `MAX_FOTOS_EXTRACTOR_VISION` importada de `utils/topesExtractorVision`. `ExtractorLienzoModal` no cambia.
- **Criterios de aceptación**:
  - [ ] `git grep -n -i "n8n.cloud\|VITE_N8N\|N8N_VISION" front/` sin resultados (los comentarios de `types/` que mencionan el contrato de n8n se quedan).
  - [ ] Los tres modales siguen mostrando el toast de error vía `mensajeDeError` y manejando `respuesta.error`.
- **Pruebas**: `topesExtractorVision.test.ts` (T7); `npx tsc -b` falla si queda una importación de `N8N_VISION_WEBHOOK_URL`; `npm test`, `npm run lint`.
- **Depende de**: T7

### T9 — CI del front sin la variable de n8n
- **Archivos**: modificar `.github/workflows/develop_planogramas-front-dev.yml` · modificar `.github/workflows/main_planogramas-front-prod.yml`
- **Qué hacer**: quitar `VITE_N8N_VISION_WEBHOOK_URL` del `env` del paso de build (líneas ~42/43) y del comentario de cabecera (líneas ~7/8). No tocar nada más del workflow.
- **Criterios de aceptación**:
  - [ ] `git grep -n "VITE_N8N" .github/` vacío; YAML válido (mismo indentado).
- **Pruebas**: `git grep` anterior (regresión de C1).
- **Depende de**: —

### T10 — Copia del flujo n8n con Header Auth y sin CORS `*`
- **Archivos**: modificar `n8n/planograma-vision-workflow.json`
- **Qué hacer**:
  - Nodo Webhook: agregar `"authentication": "headerAuth"` en `parameters`; quitar `options.allowedOrigins`;
    agregar al nodo `"credentials": { "httpHeaderAuth": { "name": "Header Auth SIP" } }` **sin `id`**.
    No cambiar `"webhookId": "planograma-vision"`.
  - Nodo "Responder a la app": quitar el `responseHeaders` con `Access-Control-Allow-Origin` (si queda vacío, quitar el objeto).
  - No agregar URLs, ids de instancia ni secretos.
- **Criterios de aceptación**:
  - [ ] `node -e "JSON.parse(require('fs').readFileSync('n8n/planograma-vision-workflow.json','utf8'))"` sin error.
  - [ ] `git grep -n -i "allowedOrigins\|Access-Control-Allow-Origin\|n8n.cloud" n8n/` vacío (C10).
- **Pruebas**: los dos comandos anteriores.
- **Depende de**: —

### T11 — Postman: carpeta del extractor visual
- **Archivos**: modificar `postman/planogramas-import.postman_collection.json` (único archivo editable de `postman/`)
- **Qué hacer**: nueva carpeta `22 - Agente extractor — visión`, antes de `voz`, con la subcarpeta
  `Analizar fotos (POST /agente-extractor/vision)` y estos requests (auth de la colección `{{TOKEN_CAO}}`, URL base
  según `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md`; cuerpo válido mínimo con 1 foto `data:image/jpeg;base64,` de un JPEG
  1×1 y `catalog: []`):
  1. `401 - Sin token` (auth `noauth`): status 401, `error.code === 'UNAUTHORIZED'`.
  2. `403 - Usuario sin regla A`: usa `{{TOKEN_CAO_SIN_REGLA_A}}`; pre-request con `pm.execution.skipRequest()` si la variable está vacía (seed manual documentado en el request). `error.code === 'FORBIDDEN'`.
  3. `400 - Más de 4 fotos`, `400 - dataUrl no es imagen (svg)`, `400 - Clave desconocida`: `error.code === 'VALIDATION_ERROR'`; en el de `dataUrl`, que `JSON.stringify(pm.response.json())` no contenga el valor enviado.
  4. `200 - Análisis real (manual, consume créditos de Anthropic)`: pre-request con `pm.execution.skipRequest()` salvo que `pm.collectionVariables.get('EJECUTAR_VISION_REAL') === 'true'`; asserts de forma `fixtureSummary` string y `rows` array.
  5. `429 - Límite general del agente extractor` (último de la carpeta): pre-request que envía 30 cuerpos inválidos con `pm.sendRequest` (no llegan a n8n); el request → 429 `RATE_LIMITED`. Descripción: "bloquea el agente extractor del usuario por 1 minuto".
  Agregar la variable de colección `EJECUTAR_VISION_REAL` con valor `false`. Ninguna URL de n8n ni valor de `N8N_API_KEY` en el JSON (C15).
- **Criterios de aceptación**:
  - [ ] El JSON parsea; el Runner completo no consume créditos con los valores por defecto.
  - [ ] `git grep -n -i "n8n" postman/planogramas-import.postman_collection.json` sin URL de n8n.
- **Pruebas**: correr la carpeta en DEV local (con el back de este cambio) y obtener 401/400/429 en verde, 200 y 403 omitidos.
- **Depende de**: T5

### T12 — Documentación (commit separado)
- **Archivos**: crear `Arquitectura/Contratos/22_agente_extractor/POST_vision.md` · modificar `Arquitectura/ENDPOINTS.md` · `Arquitectura/ESTADO_MODULOS.md` · `Arquitectura/DESPLIEGUE_AZURE.md` · `Arquitectura/SEGURIDAD_PERMISOS.md` · `Arquitectura/DEUDA_TECNICA.md`
- **Qué hacer**:
  - Contrato `POST_vision.md` con la sección Contratos de este plan (request, response, tabla de errores, limitadores, permiso).
  - `ENDPOINTS.md`: fila de `POST /agente-extractor/vision` (regla A).
  - `ESTADO_MODULOS.md`, apartado del agente extractor: el extractor visual pasa por el back; el cliente n8n está en
    `infrastructure/n8n/`; los topes viven en `extractorVision.schemas.js` (back) y `utils/topesExtractorVision.ts` (front) y deben coincidir.
  - `DESPLIEGUE_AZURE.md`: en las líneas 245-246 quitar `VITE_N8N_VISION_WEBHOOK_URL`; en la tabla de App Settings del
    back (cerca de la fila `OPENIA_TOKEN`) agregar `N8N_VISION_WEBHOOK_URL` (URL https del webhook, sensible),
    `N8N_API_KEY` (secreto del Header Auth) y `N8N_AUTH_HEADER_NAME` (`SIP`). Nota: desplegar el back con estas variables
    antes o junto con el front; sin ellas el extractor responde 503. Sin valores reales.
  - `SEGURIDAD_PERMISOS.md`: si lista rutas, agregar `/agente-extractor/vision` = A (router).
  - `DEUDA_TECNICA.md`: actualizar DT-07 (vision ya tiene Postman; `mensaje`, `imagen`, `facings`, `pdf-planograma` no),
    DT-16 (agregar el parser de 12 MB de `/vision`) y DT-11 (`/vision` nace con regla A); registrar DT-81 a DT-85 (ver "Deuda" abajo).
- **Criterios de aceptación**:
  - [ ] `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` vacío (C1 completo).
  - [ ] Ningún documento contiene la URL real del webhook ni el valor de `N8N_API_KEY`.
- **Pruebas**: el `git grep` anterior.
- **Depende de**: T1–T11

## Verificación final

- `cd back && npm test` (incluye `extractorVisionSchemas`, `n8nVisionClient`, `agenteExtractorVision`, `matrizPermisos`, `rateLimitUsuario`, `rutasProtegidas`, `openaiClient`).
- `cd front && npm test && npx tsc -b && npm run lint`.
- `cd front && npm run build` y `grep -ri "webhook" front/dist/assets` sin la ruta de n8n.
- `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` vacío.
- Postman: carpeta `22 - Agente extractor — visión`.
- Prueba manual en local (con las tres variables en `back/.env`): abrir Visión catálogo, JC V2 y Lienzo desde el
  editor de una versión, analizar fotos y aplicar el resultado como antes; en DevTools → Network la llamada va a
  `/api/v1/agente-extractor/vision` y no hay ninguna petición a n8n. Con `N8N_API_KEY` vacía, el modal muestra
  "El extractor visual no está disponible, intenta más tarde".

## Riesgos

- El front se despliega antes que las variables del back → los extractores responden 503 controlado. Mitigación: nota en `DESPLIEGUE_AZURE.md`; cargar App Settings antes de publicar.
- Un análisis legítimo devuelve una forma que el esquema de respuesta no admite (p. ej. más de 200 ítems en un nivel) → 503 tras haber pagado. Mitigación: topes holgados respecto del `max_tokens: 16000` del flujo; si aparece, ajustar el esquema.
- Un SKU de CATI con `name`/`brand` > tope o `imagen_url` sin `http(s)://` → 400 en JC V2. Mitigación: topes holgados (300/200/1000) y `''`/`null` permitidos; el mensaje 400 identifica el campo.
- `completarConImagen`/`completarConTools` quedan con 60 s: si `OPENAI_MODEL` pasa a un modelo de razonamiento lento, `/imagen` y `/mensaje` podrían agotar el tiempo. Mitigación: el valor por defecto es `gpt-4o-mini`; revisar si cambia el modelo.
- La prueba 429 de Postman bloquea al usuario de pruebas 1 minuto en `/agente-extractor/*`. Mitigación: último request de la carpeta y descrito.
- `node --test` corre cada archivo en su propio proceso: los limitadores (singleton de módulo) no se comparten entre `matrizPermisos.test.js` y `agenteExtractorVision.test.js`; dentro de cada archivo, usar un usuario distinto por caso.

## Deuda

- Actualizar **DT-07** (se reduce), **DT-16** (agrega `/vision` 12 MB), **DT-11** (`/vision` con regla A transitoria). DT-15 sigue igual (no se copia al cliente n8n).
- **DT-81** (Baja, back): limitadores en memoria del proceso; con varias instancias de App Service el cupo es por instancia.
- **DT-82** (Baja, back): sin tope de solicitudes simultáneas por usuario en `/vision` (C17).
- **DT-83** (Baja, back): sin cancelación encadenada; si el usuario cierra el modal, el back sigue esperando a n8n y Anthropic cobra.
- **DT-84** (Baja, back): timeouts de CAO/CATI sin `AbortSignal.timeout` uniforme (resto de H5; `catiClient` solo lo aplica con `timeoutMs`).
- **DT-85** (Baja, docs): `ENDPOINTS.md` y `Contratos/` no documentan `mensaje`, `imagen`, `facings` ni `pdf-planograma` de `agente-extractor`.
