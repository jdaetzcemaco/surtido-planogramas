# 05 — Revisión de seguridad del diff · SIP-09 extractor visual por el back

- **Fecha**: 2026-12-01 · **Rama**: `seg/sip-09-vision-backend` · **Base**: `2bff656` (diff + archivos sin commit)
- **Contra**: `PLAN.md`, `02_seguridad.md` (C1–C20, A1–A16), `04_implementacion.md`.
- **Verificado por ejecución**: `cd back && npm test` → 364/364 ok; `npx vitest run src/utils/topesExtractorVision.test.ts` → 4/4 ok;
  `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` vacío; JSON del flujo n8n y de Postman parsean;
  el flujo n8n no tiene `id` de credenciales, `instanceId`, `allowedOrigins` ni `Access-Control-Allow-Origin`.

## Veredicto

**Aprobado con un hallazgo Importante** (no bloquea el código del back ni del front; afecta solo la colección
Postman). Sin hallazgos Bloqueantes. Los controles C1–C16 están implementados y probados como pide el plan.

| Severidad | Cantidad |
|---|---|
| Bloqueante | 0 |
| Importante | 1 |
| Menor | 2 |

## Hallazgos

### I1 (Importante) — El request "429" de Postman manda un cuerpo **válido**: si el limitador no está agotado, llega a n8n y consume créditos (C15)

- **Dónde**: `postman/planogramas-import.postman_collection.json:30075-30121` (request `429 - Límite general del agente
  extractor`: cuerpo con 1 foto JPEG válida y `catalog: []`; pre-request con 30 `pm.sendRequest` y `Promise.all(lote)` sin
  `await`).
- **Escenario**: el 429 depende de que los 30 envíos del pre-request se hayan contado **en la misma ventana y en la misma
  instancia** antes del request principal. Cualquiera de estas condiciones lo rompe y el request principal pasa
  `validarCuerpo` → `visionLimiter` (cupo libre) → `n8nVisionClient.analizar` → llamada real a Anthropic:
  (a) la ventana de 60 s del usuario, iniciada por los 400 previos de la carpeta, vence entre el pre-request y el request;
  (b) App Service con más de una instancia (DT-81): los 30 se reparten y ninguna instancia llega a 30;
  (c) el sandbox de Postman/Newman no espera las promesas no encadenadas del pre-request.
  Resultado: el Runner "por defecto" gasta una llamada a Claude Opus, justo lo que C15 y la variable `EJECUTAR_VISION_REAL`
  pretenden evitar.
- **Corrección**: que el request principal también lleve un cuerpo **inválido** (p. ej. `{}`, igual que el pre-request).
  Si el limitador está agotado → 429 (la prueba pasa); si no → 400 sin tocar n8n (la prueba falla, pero sin costo).
  El limitador general va antes de `validarCuerpo`, así que el 429 se sigue obteniendo con cuerpo inválido.

### M1 (Menor) — La respuesta de n8n se lee completa antes de medir su tamaño cuando no trae `content-length`

- **Dónde**: `back/src/infrastructure/n8n/n8nVisionClient.js:56-59`.
- **Escenario**: si n8n (o un proxy mal configurado delante de él) responde 200 `application/json` con
  `Transfer-Encoding: chunked` y un cuerpo enorme, `await respuesta.text()` lo retiene completo en memoria durante hasta
  180 s antes de que `Buffer.byteLength(texto) > 2 MB` lo rechace. Con 10 solicitudes por usuario (sin tope de
  simultáneas, DT-82) se multiplica. El origen es un servicio autenticado de la organización, por eso es Menor. Cumple
  literalmente C9, pero el tope no protege la memoria en ese caso.
- **Corrección**: leer `respuesta.body` con un lector que acumule bytes y cancele (`reader.cancel()` → 503) al pasar
  2 MB; mantener el chequeo de `content-length` como atajo. Prueba: `fetchImpl` con `body` de un `ReadableStream` que
  emite 3 MB sin `content-length` → 503 y el stream se cancela antes de terminar. Alternativa: registrarlo como deuda.

### M2 (Menor) — El caso 413 de la prueba de `matrizPermisos` no cubre la forma completa sin `details`

- **Dónde**: `back/test/http/matrizPermisos.test.js:171-185`.
- **Escenario**: la prueba de 13 MB solo afirma `error.code && error.message`. Hoy el `errorHandler`
  (`errorHandler.js:25-32`) responde 413 con `err.message` de body-parser y sin `details`, lo cual es correcto; pero si
  alguien agrega `details` al error de body-parser o lo envuelve, la prueba seguiría en verde. El 400 de 9 MB sí afirma
  longitud < 2 KB y ausencia de eco.
- **Corrección**: agregar `assert.equal(json.error.details, undefined)` y `assert.ok(JSON.stringify(json).length < 512)`
  en el caso 413.

## Cumplimiento de controles

| # | Estado | Evidencia |
|---|---|---|
| C1 | Cumple | `front/src/config/env.ts`, los dos services, `front/.env.example` y ambos workflows sin la variable; `git grep` vacío; `DESPLIEGUE_AZURE.md` actualizado sin valores reales |
| C2 | Cumple | `n8nVisionClient.js:14-23` error propio sin `details`/`cause`; logs solo con status, `err.name` y `cause.code` filtrado por `/^[A-Z_]+$/` (`:80-81`); prueba con URL/clave ficticias en `message` y `cause` |
| C3 | Cumple | `configuracionValida` antes del `try` (`:67-70`); prueba con contador de `fetchImpl` en 0 |
| C4 | Cumple | `extractorVision.schemas.js`: topes en todos los campos, `dataUrl` `max(4_000_000)` + patrón, mensajes solo con `{{#label}}`, comentario anti-SSRF en `imagen_url`; validación estricta en la ruta y `validarConJoi` en el controller. Los demás mensajes por defecto de Joi (`string.max`, `object.unknown`, `array.max`) no repiten el valor |
| C5 | Cumple | `topesExtractorVision.ts` recorta fotos, catálogo, `specs` y `label`; `construirCatalogo*` recortan antes de pedir fichas; modales usan la constante compartida |
| C6 | Cumple | `agenteExtractor.routes.js:19-20,36`: regla A → limitador general → validación → limitador visión → controller; `matrizPermisos.test.js` con contador `n8n` (A1, A2, A3 vía `PROHIBIDAS_TIENDA`) |
| C7 | Cumple | `rateLimit.js:68-76` por usuario, sin `skipFailedRequests`; `agenteExtractorVision.test.js` cubre A4, A5, 400 sin cupo de visión y 429 del general |
| C8 | Cumple | `fetch` y `text()` dentro del mismo `try` con la misma señal; pruebas de conexión y lectura colgadas → 504 |
| C9 | Cumple (ver M1) | `content-type`, `content-length`, tamaño leído y `schemaRespuestaVision` con `stripUnknown`; `raw` descartado |
| C10 | Cumple | Webhook con `headerAuth` y credencial por nombre sin `id`; sin CORS `*` |
| C11–C13 | Cumple | `https:` obligatorio, nombre de header con patrón de token, clave sin `\r\n`; pruebas sin invocar `fetchImpl` |
| C14 | Cumple | `openaiClient.js` con `timeout: 60_000, maxRetries: 1` y `{ timeout: 200_000, maxRetries: 0 }` en `completarConArchivo`; prueba unitaria |
| C15 | Parcial (I1) | Sin URL ni secretos; `TOKEN_CAO_SIN_REGLA_A` vacío; 200 y 403 omitidos por defecto; el 429 puede gastar créditos |
| C16 | Cumple | `back/.env.example` solo con marcadores y salto de línea final |
| C17 | No implementado (decisión del plan) | Registrado como DT-82 |
| C18 | Cumple | Justificado en `PLAN.md` |

Pruebas de abuso A1–A15 cubiertas por pruebas automáticas; A16 verificado con `git grep`. A8 (13 MB → 413) cubierto en
`matrizPermisos.test.js`.

## Deuda detectada

- Sin deuda nueva si se corrige I1. Si M1 no se corrige, registrarlo (Baja, back): "lectura sin tope incremental de la
  respuesta de n8n sin `content-length`".
- Se mantienen las ya registradas por el plan: DT-81 a DT-85 y las actualizaciones de DT-07, DT-11 y DT-16.
- Recordatorio fuera de alcance (C19): rotar el `path` del webhook en n8n y usar un `N8N_API_KEY` aleatorio ≥ 32 bytes;
  la ruta anterior sigue en el historial de git.
