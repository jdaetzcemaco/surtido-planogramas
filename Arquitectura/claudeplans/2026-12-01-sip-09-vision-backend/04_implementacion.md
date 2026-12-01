# 04 — Implementación SIP-09: extractor visual por el back

Rama `seg/sip-09-vision-backend` · base `2bff656` · sin commits (los hace el coordinador).

## Tareas

| ID | Estado | Archivos |
|---|---|---|
| T1 | Completa | `back/src/config/env.js`, `back/.env.example` |
| T2 | Completa | `back/src/application/agenteExtractor/extractorVision.schemas.js`, `back/test/application/extractorVisionSchemas.test.js` |
| T3 | Completa | `back/src/infrastructure/n8n/n8nVisionClient.js`, `back/test/infrastructure/n8nVisionClient.test.js` |
| T4 | Completa | `back/src/infrastructure/http/middlewares/rateLimit.js` |
| T5 | Completa | `back/src/application/agenteExtractor/extractorVision.controller.js`, `back/src/infrastructure/http/routes/agenteExtractor.routes.js`, `back/src/infrastructure/http/app.js`, `back/test/http/agenteExtractorVision.test.js`, `back/test/http/matrizPermisos.test.js` |
| T6 | Completa | `back/src/agents/openaiClient.js`, `back/test/agents/openaiClient.test.js` |
| T7 | Completa | `front/src/utils/topesExtractorVision.ts` (+ `.test.ts`), `construirCatalogoVision.ts`, `construirCatalogoJCv2.ts` |
| T8 | Completa | `front/src/services/extractorVisionCatalogo.service.ts`, `extractorJCv2.service.ts`, `front/src/config/env.ts`, `front/.env.example`, los modales Visión y JC V2 |
| T9 | Completa | `.github/workflows/develop_planogramas-front-dev.yml`, `main_planogramas-front-prod.yml` |
| T10 | Completa | `n8n/planograma-vision-workflow.json` |
| T11 | Completa (carpeta escrita y JSON válido; **no ejecutada en Postman**) | `postman/planogramas-import.postman_collection.json` |
| T12 | Preparada, sin commit (docs separadas del código) | `Arquitectura/Contratos/22_agente_extractor/POST_vision.md` (nuevo), `Contratos/README.md`, `ENDPOINTS.md`, `ESTADO_MODULOS.md`, `DESPLIEGUE_AZURE.md`, `DEUDA_TECNICA.md` |

## Verificación

- `cd back && npm test`: 364 pruebas, 364 ok, 0 fallos (incluye `extractorVisionSchemas`, `n8nVisionClient`, `agenteExtractorVision`, `matrizPermisos`, `rateLimitUsuario`, `rutasProtegidas`, `openaiClient`).
- `cd front && npm test`: 14 archivos, 155 pruebas ok. `npx tsc -b`: sin errores. `npm run lint`: 468 problemas (29 errores), **idénticos antes y después** del cambio; ninguno en archivos tocados (solo un warning de CSS preexistente en `ExtractorJCv2Modal.css`, no editado).
- `npm run build` ok; `grep -ril n8n front/dist/assets` vacío.
- `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'` vacío; `git grep` de `allowedOrigins|Access-Control-Allow-Origin|n8n.cloud` en `n8n/` vacío; `git grep VITE_N8N .github/` vacío; JSON del flujo y de Postman parsean.
- **Regresión (fallan antes, pasan después)**: se apartó con `git stash` el código de `back/src/agents` y `back/src/infrastructure/http` (dejando las pruebas nuevas y los módulos nuevos) y se corrieron `matrizPermisos`, `agenteExtractorVision` y `openaiClient`: 1 ok / 8 fallos (ruta `/vision` inexistente → 404; cliente OpenAI sin timeout/reintentos). Tras `stash pop`, todo en verde.

## Desviaciones

- `ExtractorJCv2Modal.tsx`: el `catch` usaba `err.message`; se cambió a `mensajeDeError(err, …)` (como los otros dos modales) para que el 403/429/503 muestre el texto estándar, como pide el criterio de T8. No estaba listado explícitamente en el plan.
- `recortarSolicitudVision`: la restricción de tipo del plan (`catalog: Array<{ specs?: string | null }>`) no compila con los ítems de JC V2 (tipo "weak" sin propiedades en común). Se usó `catalog: object[]` y se lee `specs` con un cast interno; comportamiento idéntico.
- `SEGURIDAD_PERMISOS.md` no se modificó: ya lista `agenteExtractor` como regla A (router), lo que cubre `/vision`.
- `back/.env.example`: se reescribió el final del archivo (sin la línea suelta `N8N_API_KEY=…`) con la sección del plan.

## Bloqueos

Ninguno. No se pudo cumplir la prueba de T11 "correr la carpeta en DEV local": no hay Postman/Newman ni token CAO en esta sesión; queda para el coordinador o el usuario. Tampoco se hizo la prueba manual en navegador de la "Verificación final".

## Deuda detectada

Registrada en `DEUDA_TECNICA.md` (T12): DT-81 a DT-85 nuevas; DT-07, DT-11 y DT-16 actualizadas. Adicional: el pre-request del 429 en Postman usa `pm.sendRequest` sin `await` explícito (Postman espera los callbacks pendientes del sandbox, pero conviene validarlo en la primera corrida real).

## Correcciones ronda 1

- **I1 (Importante, seguridad)**: la petición `429 - Límite general del agente extractor` de la carpeta Postman del extractor visual mandaba un cuerpo válido (1 foto JPEG); si el cupo no estaba agotado, llegaba a n8n y consumía créditos. Ahora el cuerpo es `{}` (inválido): sin cupo agotado responde 400 y nunca llega a n8n. La descripción de la petición lo explica.
- Archivo: `postman/planogramas-import.postman_collection.json` (solo esa petición; el JSON se reescribió con la misma indentación de 2 espacios y se verificó que parsea).
- Los hallazgos menores no se tocaron, por indicación del coordinador.
