# 01 — Arquitectura (impacto) · SIP-09 extractor visual por el back

- **Fecha**: 2026-12-01 · **Rama**: `seg/sip-09-vision-backend` · **Base**: `2bff656`
- **Tamaño**: L · **Siguiente etapa**: seguridad-integridad (sin UX)

## 1. Entendimiento

El front llama hoy directo al webhook n8n `planograma-vision` (URL en el bundle público, sin auth en
origen, CORS `*`), que actúa como proxy a Anthropic con la credencial de la organización. Se mueve la
llamada al back: `POST /api/v1/agente-extractor/vision` con sesión CAO + regla A + limitadores por
usuario, que reenvía a n8n servidor a servidor con un header secreto. Se suma H6 (limitador por
usuario en todo `/agente-extractor/*`) y la parte OpenAI de H5 (timeout y `maxRetries` explícitos).

Casos de uso: no hay `CU-XX` vigente que lo cubra. Los extractores (Visión catálogo, JC V2, Lienzo)
son una implementación adelantada de **CU-08-06/07** (fase "Siguiente"), sin cambio funcional aquí.

## 2. Flujo de proceso

No cambia el proceso de negocio ni ninguna pantalla. Cambia solo el camino técnico:

| Antes | Después |
|---|---|
| Modal → `fetch(VITE_N8N_VISION_WEBHOOK_URL)` → n8n → Anthropic | Modal → `httpClient.post('/agente-extractor/vision')` (Bearer CAO) → back: autenticación → `requiereAnalista` → limitador general → validación → limitador visión → `n8nVisionClient` (header secreto, 180 s) → n8n → Anthropic |

Sin estados ni persistencia: el resultado sigue siendo efímero en el modal (revisión y aplicación
existentes no cambian).

## 3. Impacto por capa

| Capa | Archivo / módulo | Cambio |
|---|---|---|
| Config | `back/src/config/env.js` | Nuevo bloque `n8n: { visionWebhookUrl, apiKey, headerNombre }` desde `N8N_VISION_WEBHOOK_URL`, `N8N_API_KEY`, `N8N_AUTH_HEADER_NAME`. Sin valores por defecto. |
| Config | `back/.env.example` | Completar el cambio ya iniciado: sección `# ─── N8N (extractor visual) ───` con las tres variables y marcadores (`https://<instancia>/webhook/<ruta>`, `<api-key>`, `<nombre-header>`). Arreglar el salto de línea final. |
| Infraestructura | **nuevo** `back/src/infrastructure/n8n/n8nVisionClient.js` | Fábrica `crearN8nVisionClient({ url, apiKey, headerNombre, timeoutMs = 180_000, fetchImpl = fetch })` → `{ analizar(payload) }` + instancia por defecto desde `env`. Mapea errores (ver §4). Nunca incluye la URL ni el header en mensajes, `details` ni logs. |
| Aplicación | **nuevo** `back/src/application/agenteExtractor/extractorVision.controller.js` | Esquema Joi del payload (`stripUnknown`), llama a `n8nVisionClient.analizar`, `res.json(respuesta)`. Patrón de `extractorImagenNumerada.controller.js` (los controllers ya importan clientes de `infrastructure/`, p. ej. `catiClient`). |
| HTTP | `back/src/infrastructure/http/routes/agenteExtractor.routes.js` | `router.use(requiereAnalista)` → `router.use(agenteExtractorLimiter)` → `router.post('/vision', validarCuerpo(schemaVision), visionLimiter, controllerVision.analizar)`. |
| HTTP | `back/src/infrastructure/http/middlewares/rateLimit.js` | Dos instancias con `crearLimiterPorUsuario`: `agenteExtractorLimiter` (60 s, 30) y `visionLimiter` (5 min, 10). |
| HTTP | `back/src/infrastructure/http/app.js` | Parser propio `app.use('/api/v1/agente-extractor/vision', express.json({ limit: '12mb' }))` antes del global (mismo patrón que `pdf-planograma`). Ver §6. |
| Agentes (H5) | `back/src/agents/openaiClient.js` | `new OpenAI({ apiKey, timeout: 60_000, maxRetries: 1 })`; `completarConArchivo` (PDF, gpt-5) pasa opciones por request `{ timeout: 200_000, maxRetries: 0 }` para quedar bajo el corte de 230 s de App Service. `vozClient.js` ya sobrescribe por request: no cambia. |
| Front | `front/src/services/extractorVisionCatalogo.service.ts`, `extractorJCv2.service.ts` | `analizar: (s) => httpClient.post<Resultado>('/agente-extractor/vision', s)`. Se borran el chequeo de URL y los mensajes que mencionan n8n. |
| Front | `front/src/config/env.ts` | Quitar `N8N_VISION_WEBHOOK_URL` y su comentario. |
| Front | Modales `ExtractorVisionCatalogoModal`, `ExtractorJCv2Modal`, `ExtractorLienzoModal` | Sin cambio de código: ya usan `mensajeDeError` (entiende `ApiError`, 403 estándar) y siguen revisando `respuesta.error`. |
| Front | `front/.env.example` | Quitar `VITE_N8N_VISION_WEBHOOK_URL` y `VITE_N8N_JCV2_WEBHOOK_URL` (y sus comentarios). |
| CI | `.github/workflows/develop_planogramas-front-dev.yml` (l. 7 y 42), `main_planogramas-front-prod.yml` (l. 8 y 43) | Quitar la variable del `env` del build y del comentario de cabecera. |
| n8n | `n8n/planograma-vision-workflow.json` | Nodo Webhook: `"authentication": "headerAuth"` + `"credentials": { "httpHeaderAuth": { "name": "<Header Auth planograma-vision>" } }`, quitar `options.allowedOrigins`. Nodo "Responder a la app": quitar `responseHeaders` con `Access-Control-Allow-Origin`. Sin URL ni secreto. |
| Pruebas back | `back/test/infrastructure/n8nVisionClient.test.js` (nuevo), `back/test/http/matrizPermisos.test.js`, `back/test/http/rateLimitUsuario.test.js`, `back/test/application/` (esquema) | Ver §6 y criterios. |
| Postman | `postman/planogramas-import.postman_collection.json` | Carpeta nueva "Agente extractor — visión" (reduce DT-07). |
| Docs | `Arquitectura/ENDPOINTS.md`, `ESTADO_MODULOS.md`, `DESPLIEGUE_AZURE.md` (l. 245-246 y App Settings del back), `Contratos/22_agente_extractor/POST_vision.md` (nuevo), `DEUDA_TECNICA.md` | Commit de docs separado. |
| BD | — | Sin cambios. |

## 4. Contratos

No existe contrato previo de `agente-extractor` en `Arquitectura/Contratos/` ni en `ENDPOINTS.md`;
se crea `Contratos/22_agente_extractor/POST_vision.md`.

**`POST /api/v1/agente-extractor/vision`** — regla A (`requiereAnalista`, transitoria DT-11).

Request (`application/json`, ≤ 12 MB; nombres en inglés por ser frontera con n8n, igual que hoy):

| Campo | Regla |
|---|---|
| `store` | string 1–100 |
| `category` | string 0–200 |
| `fixture` | `{ name: string 0–200, width: number ≥0, levels: integer ≥0, depth: number ≥0 }` |
| `photos` | array 1–4 de `{ id: string 1–50, label: string 0–100, dataUrl }`; `dataUrl` con patrón `^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$` |
| `catalog` | array 0–400 de `{ sku: string 1–50, name: string 0–300, brand, category: string|null ≤200, price: number|null, dimensions: string|null ≤200, specs?: string|null ≤2000, imagen_url?: string|null (uri http/https) ≤1000 }` |

`stripUnknown: true`: el back reenvía solo lo validado. El back **no** descarga `imagen_url` (sin SSRF);
pasa al flujo, que hoy no la usa.

Response 200: el JSON de n8n tal cual (`ResultadoExtraccionVision`: `{ fixtureSummary, rows[] }`, o
`{ rows: [], fixtureSummary: '', error }` si el modelo declina — el front ya lo maneja).

Errores (forma `{ error: { code, message } }`, **sin `details`**):

| Status | code | Cuándo |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Payload inválido (Joi vía `validarCuerpo`, antes del limitador de visión: no gasta cupo) |
| 401 | `UNAUTHORIZED` | Sin sesión CAO |
| 403 | `FORBIDDEN` | Usuario sin regla A (p. ej. solo regla I) |
| 413 | `ERROR` | Cuerpo > 12 MB (body-parser) |
| 429 | `RATE_LIMITED` | > 30/min en `/agente-extractor/*` o > 10 cada 5 min en `/vision`, por usuario |
| 503 | `SERVICE_UNAVAILABLE` | Variables n8n sin configurar (no se llama a n8n); error de red; n8n responde no-2xx (incl. 401/403 por header incorrecto); respuesta no JSON. Mensaje genérico: "El extractor visual no está disponible, intenta más tarde". Se registra en servidor solo `status` de n8n y el tipo de error. |
| 504 | `GATEWAY_TIMEOUT` | `AbortSignal.timeout(180_000)` agotado (`err.name === 'TimeoutError'`). Mensaje: "El extractor visual tardó demasiado en responder; intenta con menos fotos". |

Se usa 503 (no 502) para fallas del servicio externo por consistencia con CATI y OpenAI.

## 5. Datos

Sin migraciones (siguiente número libre sería `019`, no se usa). Variables nuevas del back, a cargar
por infraestructura en App Settings de `planogramas-api-dev` y `planogramas-api-prod` (fuera de
alcance): `N8N_VISION_WEBHOOK_URL`, `N8N_API_KEY`, `N8N_AUTH_HEADER_NAME`. Retrocompatibilidad: el
despliegue del back con las variables debe ir **antes o junto** con el del front; si el front llega
primero sin las variables en el back, los extractores responden 503 controlado (no hay rotura de
datos). Quitar `vars.VITE_N8N_VISION_WEBHOOK_URL` del fork: fuera de alcance.

## 6. Rendimiento y escalabilidad

- **Tamaño del cuerpo**: las fotos salen como JPEG ≤ 2000 px, calidad 0.85 (`utils/imagenRedimensionar.ts`):
  ~0.5–1.5 MB cada una, ×1.33 en base64 → hasta ~8 MB con 4 fotos, más el catálogo (400 ítems con
  `specs` ≈ 0.2–0.8 MB). El 8 MB global queda justo: parser propio de **12 MB** para `/vision`.
- **Memoria y conexiones**: cada solicitud retiene el cuerpo (≤ 12 MB) y un socket hasta 180 s. Con
  10 por 5 min por usuario y pocos analistas, el pico es bajo; el límite general de 30/min protege
  los demás endpoints de OpenAI.
- **Tiempos**: 180 s hacia n8n < 230 s de App Service. El navegador no tiene timeout propio; no se
  agrega. Si el usuario cierra el modal, el back sigue esperando a n8n (sin cancelación encadenada;
  aceptado, el costo en Anthropic ya se incurrió).
- **H5**: con 60 s y 1 reintento, el chat con tools (hasta 5 vueltas) puede superar 230 s en el
  peor caso; App Service lo corta. Aceptado: el caso normal es de segundos.
- **Limitadores**: memoria del proceso (`express-rate-limit` por defecto); con varias instancias el
  cupo es por instancia — hoy hay una.
- **Cuerpos grandes antes de autenticar** (H10, backlog): el parser de 12 MB corre antes de la
  autenticación, igual que el de 21 MB del PDF. No se corrige aquí.
- Sin BD, sin N+1, sin paginación, sin transacciones.

## 7. Alternativas descartadas y decisión

- Proxy genérico `/n8n/*` en el back: abre otra superficie de proxy abierto; se descarta.
- Llamar a Anthropic directo desde el back (sin n8n): cambia el flujo y la credencial; fuera de alcance.
- Reenviar el cuerpo crudo sin validar: deja al back como proxy de costo arbitrario; se valida y se recorta.
- 502 para errores de n8n: inconsistente con CATI/OpenAI (503).
- Montar el parser después de la autenticación: requiere excluir la ruta del parser global; es H10.

**Decisión**: endpoint dedicado `POST /agente-extractor/vision` con cliente de infraestructura
inyectable (`crearN8nVisionClient`), validación Joi con `stripUnknown`, parser de 12 MB, limitador
general 30/min + visión 10/5 min por usuario, 503/504 sin `details`, y el front vía `httpClient`.

## 8. Preguntas abiertas

1. **Nombre del header** configurado en el Header Auth de n8n (p. ej. `X-API-Key`). El plan usa
   `N8N_AUTH_HEADER_NAME` sin valor por defecto; ¿confirmas el nombre para documentarlo en
   `DESPLIEGUE_AZURE.md` (solo el nombre, no el valor)?
2. ¿El nombre de la credencial Header Auth en n8n que se reflejará en el JSON del flujo? Si no se
   sabe, se usa un marcador `<Header Auth planograma-vision>`.
3. `front/.env.local` (ignorado por git) y `front/dist/` locales todavía contienen la URL de n8n:
   ¿los limpias tú? El criterio "sin `app.n8n.cloud` en el repo" se verificará con `git grep`
   (archivos versionados).

## 9. Para UX y para Seguridad

**UX**: no aplica (no cambia ninguna pantalla; los mensajes de 429/503/504 llegan por el toast existente).

**Seguridad** — revisar específicamente:
1. Que ni la URL de n8n ni el header aparezcan en respuestas, `details`, logs ni pruebas; y que
   `errorServicioNoDisponible` de `openaiClient.js` (que hoy pone `causa.message` en `details`) no
   se reutilice en el cliente n8n (H4 queda aparte).
2. Esquema del payload: topes (4 fotos, 400 ítems, longitudes, 12 MB) y `stripUnknown` como control
   de costo; `imagen_url` sin fetch en el back.
3. Orden de middlewares y valores de los limitadores (30/min general, 10/5 min visión); 400 antes
   del limitador de visión.
4. Manejo de variables vacías (503 sin llamar a n8n) y si exigir `https://` en `N8N_VISION_WEBHOOK_URL`.
5. Cambios del JSON del flujo n8n (Header Auth en el nodo, sin CORS `*`) y que no lleve secretos.

## 10. Deuda detectada

- **DT-07** (Media): se reduce — `agente-extractor/vision` gana Postman; `mensaje`, `imagen`,
  `facings`, `pdf-planograma` siguen sin carpeta. Actualizar la entrada, no cerrarla.
- **Nueva** (Media, back): cuerpos grandes (12 MB visión, 21 MB PDF, 8 MB global) se parsean antes de
  autenticar — corresponde a **H10** del backlog de seguridad; registrar si aún no tiene ID.
- **Nueva** (Baja, back): timeouts de CAO y CATI sin `AbortSignal.timeout` uniforme (resto de H5,
  fuera de este plan); `catiClient` solo lo aplica cuando se pasa `timeoutMs`.
- **Nueva** (Baja, back): `ENDPOINTS.md` no documenta ningún endpoint de `agente-extractor`
  (`mensaje`, `imagen`, `facings`, `pdf-planograma`); este plan solo agrega `vision`.
