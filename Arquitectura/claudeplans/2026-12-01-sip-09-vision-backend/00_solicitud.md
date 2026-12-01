# Solicitud — SIP-09: extractor visual por el back (sin webhook n8n en el front)

- **Fecha**: 2026-12-01
- **Rama**: `seg/sip-09-vision-backend` (convención de remediación de seguridad, desde `develop`) · **Commit base**: `2bff656fcc72601e5b950e44b106d81086946946`
- **Tamaño**: L — integración externa (n8n) con endpoint nuevo, permisos y limitadores; hallazgo de seguridad P0.
- **Etapas**: arquitecto (1, 3) · seguridad-integridad (2, 5) · desarrollador · revisor-calidad. **Sin disenador-ux**: no cambia ninguna pantalla.

## Solicitud del usuario

Remediar el hallazgo **SIP-09** de la auditoría de seguridad (P0): el webhook de n8n
`planograma-vision` era anónimo, con CORS `*`, actuaba como proxy a la API de Anthropic con la
credencial de la organización, y su URL real está versionada en `front/.env.example` y se incrusta en
el bundle público. Mitigación ya aplicada (2026-11-30): Header Auth en el webhook de n8n; el secreto
está en `back/.env` local.

Fuentes (fuera del repo, OneDrive `00-SEGURIDAD/PROYECTOS/06-PLANOGRAMAS-SIP/analisis/sip-main-20261127-124213/`):
`DECISIONES-FASE9.md` (fuente de verdad) y `POR-VALIDAR.md` §1 (traza del hallazgo). Incluye también
el hardening **H5** y **H6**.

## Acuerdo de la discusión (etapa 0)

**Qué se hará**

1. **Back — endpoint nuevo** `POST /api/v1/agente-extractor/vision`, dentro del router de
   `/agente-extractor` (ya aplica `requiereAnalista` = regla A, sesión CAO). Reenvía el cuerpo a n8n
   (servidor a servidor) con la URL y el header secreto leídos desde `back/src/config/env.js`, y
   devuelve la respuesta de n8n tal cual. Sirve a los dos consumidores actuales (Visión catálogo y
   JC V2 / Lienzo usan el mismo webhook; la diferencia es solo el payload).
2. **Variables del back** (nunca en el código; en `back/.env` y App Settings de Azure):
   - `N8N_API_KEY` — **ya existe** en `back/.env` local: valor del Header Auth de n8n.
   - URL del webhook (nueva, p. ej. `N8N_VISION_WEBHOOK_URL`) — pasa del front al back.
   - Nombre del header: ver pregunta abierta abajo.
   - Documentar en `back/.env.example` solo con marcadores (sin URL real ni secreto).
3. **Tiempo de espera hacia n8n**: `AbortSignal.timeout` de **180 s** (App Service corta a 230 s; n8n
   espera hasta 300 s a Anthropic). Si se agota → **504** con mensaje claro en la forma de error del repo.
4. **H6 — limitador por usuario** con `crearLimiterPorUsuario` (`back/src/infrastructure/http/middlewares/rateLimit.js`):
   ~**30 solicitudes/min** en todo `/agente-extractor/*` y uno más estricto en `/vision`
   (~**10 cada 5 min**). Respuesta 429.
5. **H5 — cliente OpenAI** (`back/src/agents/openaiClient.js`): `timeout` y `maxRetries` explícitos,
   al estilo de `back/src/agents/voz/vozClient.js`.
6. **Front**: `extractorVisionCatalogo.service.ts` y `extractorJCv2.service.ts` llaman al back (cliente
   HTTP con la sesión CAO) en vez de a n8n. Los modales funcionan igual para el usuario.
   Quitar `VITE_N8N_VISION_WEBHOOK_URL` de `front/src/config/env.ts`, de
   `.github/workflows/develop_planogramas-front-dev.yml` y `main_planogramas-front-prod.yml`, y de
   `front/.env.example`. Quitar también `VITE_N8N_JCV2_WEBHOOK_URL` de `front/.env.example`
   (no existe en n8n ni se usa).
7. **Copia del flujo en el repo** `n8n/planograma-vision-workflow.json`: reflejar `headerAuth` en el
   nodo Webhook y quitar los CORS `*` (`allowedOrigins` y el header `Access-Control-Allow-Origin` de
   la respuesta), sin ninguna URL ni secreto real.

**Criterios de aceptación**

- Sin sesión → 401; usuario solo regla I → 403; sobre el límite → 429; n8n no responde a tiempo → 504;
  n8n responde error → error controlado sin filtrar detalles internos ni la URL.
- El back envía el header secreto a n8n; el front ya no conoce ninguna URL de n8n (ni en el repo ni
  en el bundle). Búsqueda de `app.n8n.cloud` en el repo (fuera del historial) sin resultados.
- Pruebas `node:test` de regresión: la de permisos/límite/timeout falla antes del cambio y pasa
  después. `npm test` en back; `npm test`, `npx tsc -b` y `npm run lint` en front.
- Postman: carpeta del endpoint nuevo en `postman/planogramas-import.postman_collection.json` si el
  plan lo considera (agente-extractor aún no tiene Postman).

**Fuera de alcance** (lo hacen David o infraestructura)

- Cargar las variables nuevas en App Settings de `planogramas-api-dev` y `planogramas-api-prod`
  (dejar anotado cuáles).
- Borrar la variable `VITE_N8N_VISION_WEBHOOK_URL` del repo fork en GitHub.
- Ajustar CORS en la instancia real de n8n.
- Reescribir el historial de git (la URL queda en el historial; ya está protegida con Header Auth).
- P10 (revisar consumo de Anthropic), demás hallazgos SIP y hardening H1–H4, H7, H8.
- No publicar ni desplegar; nada contra PROD.

## Contexto adicional

- El front llama hoy a n8n directo desde `front/src/services/extractorVisionCatalogo.service.ts:10` y
  `extractorJCv2.service.ts:13`; consumidores: `ExtractorVisionCatalogoModal`, `ExtractorJCv2Modal`,
  `ExtractorLienzoModal`.
- Límite de cuerpo JSON global en `back/src/infrastructure/http/app.js` es 8 MB (el PDF tiene 21 MB):
  revisar si el payload de visión (hasta 4 imágenes + catálogo de hasta 400 items) cabe.
- La guarda del repo bloquea leer/editar `back/.env`: no intentar leerlo.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| Nombre de la variable del secreto | `N8N_API_KEY` (ya en `back/.env` local) |
| ¿Quitar `VITE_N8N_JCV2_WEBHOOK_URL`? | Sí; ese webhook no existe |
| ¿Incluir H5 y H6 en este plan? | Sí, con los valores propuestos |
| Timeout hacia n8n | 180 s con `AbortSignal.timeout`, 504 al agotarse |
| Actualizar la copia del flujo n8n del repo | Aprobado |
| ¿Reescribir historial de git? | No; la URL ya está protegida |
| Clasificación L sin UX | Aceptado |

| Nombre del header del Header Auth en n8n | `SIP` (valor de `N8N_AUTH_HEADER_NAME`; no es secreto) |
| Nombre de la credencial n8n en el JSON del flujo | Sin respuesta: usar un nombre genérico de marcador (p. ej. `Header Auth SIP`) sin id real |
| URL en `front/.env.local` y `front/dist/` (ignorados por git) | No se tocan; el criterio se verifica con `git grep`. Se recomienda a David limpiarlos a mano |

## Cambios pedidos en la aprobación 1

