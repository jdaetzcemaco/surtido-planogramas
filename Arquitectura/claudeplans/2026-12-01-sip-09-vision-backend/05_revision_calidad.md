# 05 — Revisión de calidad · SIP-09 extractor visual por el back

Ronda 1 · rama `seg/sip-09-vision-backend` · diff `git diff 2bff656` + archivos nuevos sin commit.
Referencias: `PLAN.md`, `04_implementacion.md`.

## Verificación ejecutada

- `cd back && npm test`: 364/364 ok.
- `cd front && npx vitest run src/utils/topesExtractorVision.test.ts`: 4/4 ok; `npx tsc -b`: sin errores.
- `git grep -n -i "n8n.cloud\|VITE_N8N" -- . ':!Arquitectura/claudeplans'`: vacío (C1).
- Se revisó que los payloads reales de los tres modales (Visión, JC V2, Lienzo) pasan el esquema estricto:
  `store: 'Cemaco'`, `category` = `planograma.departamento`, `fixture` con números de la góndola,
  `dataUrl` siempre `data:image/jpeg;base64,…` (`redimensionarImagenABase64`), ítems de catálogo con las
  claves exactas del esquema (`imagen_url` de la búsqueda CATI llega `null`, permitido).
- Se revisó que la salida del nodo "Formatear respuesta" de n8n (incluido el caso `error` con `raw`)
  cumple `schemaRespuestaVision`; el modal sigue recibiendo `respuesta.error` en el caso "el modelo declinó".

## Cumplimiento de criterios de aceptación

| Tarea | Estado |
|---|---|
| T1 env | Cumple: solo `env.js` lee `N8N_*`; `.env.example` con marcadores; el arranque no depende de las variables (instancia perezosa). |
| T2 esquemas | Cumple: tabla de Contratos exacta, mensajes sin eco, comentario de `imagen_url`, pruebas (a)–(k) + forma inválida. |
| T3 cliente n8n | Cumple: `redirect: 'error'`, `AbortSignal.timeout` cubre lectura, validaciones C11/C13, 503/504 sin `details`/`cause`, logs sin URL ni clave. |
| T4 limitadores | Cumple. |
| T5 controller/ruta/parser | Cumple: orden requiereAnalista → general → validación → visión → controller; parser 12 MB antes del global; pruebas A1–A8 y C7. |
| T6 H5 | Cumple, con la observación M1. |
| T7/T8 front | Cumple; desviación de `mensajeDeError` en JC V2 justificada (ver M3). |
| T9/T10 | Cumple. |
| T11 Postman | Escrito y parsea; **no ejecutado** (pendiente del usuario, ver M6). |
| T12 docs | Preparadas; DT-81 a DT-85 registradas; DT-07/11/16 actualizadas. |

## Hallazgos

Sin hallazgos **Bloqueantes** ni **Importantes**.

### Menores

**M1 — `back/src/agents/openaiClient.js:15`: el cambio de cliente afecta también a voz.**
`vozClient.js:8` importa `obtenerCliente` de este módulo, así que transcripción, TTS y
`realtime.clientSecrets` pasan de 10 min / 2 reintentos (valores por defecto del SDK) a 60 s / 1 reintento.
El plan dice "`vozClient.js` no cambia" (el archivo no cambia, el comportamiento sí). Para los usos
actuales (segmentos de ~3 s, TTS corto) 60 s es holgado y es una mejora, pero conviene dejarlo escrito
en `ESTADO_MODULOS.md` (voz) para que nadie lo descubra por un timeout. Igual aplica a
`completarConTools`: hasta 5 vueltas × (60 s × 2 intentos) aún puede superar 230 s en el peor caso
(preexistente y mejor que antes; anotarlo junto a DT-84 si se quiere cerrar H5 por completo).

**M2 — `back/src/infrastructure/n8n/n8nVisionClient.js:51-56`: el cuerpo de la respuesta no se descarta en las salidas tempranas.**
Con `!respuesta.ok`, `content-type` no JSON o `content-length` > 2 MB se lanza sin consumir ni cancelar
el cuerpo; con undici la conexión queda retenida hasta que el GC la libere. Escenario: n8n caído
devolviendo 502 en ráfaga. Corrección: `await respuesta.body?.cancel().catch(() => {})` antes de cada
`throw noDisponible()` en esas tres ramas. Además, la línea 55 usa `respuesta.headers?.get?.(…)` y la 56
`respuesta.headers.get(…)`: unificar (con fetch real `headers` siempre existe; basta la forma directa).

**M3 — `ExtractorJCv2Modal.tsx:126`: los errores locales pierden su texto.**
Con `mensajeDeError`, un `Error` que no es `ApiError` (p. ej. "No se pudo leer la imagen seleccionada."
de `redimensionarImagenABase64`) ahora muestra el genérico "No se pudo completar la extracción JC V2".
Es el mismo comportamiento que ya tenían Visión y Lienzo, así que es coherente; solo se registra que
el mensaje específico se perdió. Opcional: que `mensajeDeError` use `err.message` para `Error` simples.

**M4 — Mensaje 400 opaco en el toast si un dato de CATI excede un tope.**
Si un SKU trae `name` > 300 o `imagen_url` sin `http(s)://`, el usuario ve "Datos de entrada inválidos"
sin indicar el campo (el `details` no se muestra). Riesgo ya aceptado en el plan (topes holgados);
si ocurre, la causa solo se ve en DevTools. Opcional: en `recortarSolicitudVision` recortar también
`name`/`brand`/`dimensions` y anular `imagen_url` que no empiece con `http`, para que el front nunca
envíe algo que el back rechace por datos de catálogo.

**M5 — `ExtractorJCv2Modal.tsx:13-14` y `ExtractorVisionCatalogoModal.tsx:13-14`: doble línea en blanco.**
Al quitar `const MAX_FOTOS = 4;` quedaron dos líneas vacías antes de la `interface`. Cosmético.

**M6 — `postman/…collection.json`, request "429 - Límite general": `Promise.all(lote)` sin esperar.**
El sandbox de Postman espera los callbacks pendientes de `pm.sendRequest`, por lo que debería funcionar,
pero no se ha ejecutado. Además, los tres 400 previos de la carpeta también cuentan para el cupo de 30/min,
así que el request es robusto ante eso. Validar en la primera corrida real (ya anotado en `04_implementacion.md`).

**M7 — Validación doble de un cuerpo de hasta 12 MB.**
`validarCuerpo` (estricto) y `validarConJoi` en el controller recorren el mismo cuerpo, incluidas las
regex de hasta 4 × 4 MB de `dataUrl`. Es lineal y lo pide el plan (C4); se menciona solo como costo
conocido, sin acción.

## Deuda

Nada nuevo que registrar más allá de DT-81 a DT-85. M1 puede añadirse como nota en DT-84 si el coordinador
quiere dejar H5 completamente trazado.

## Veredicto

**Aprobado con menores.**
