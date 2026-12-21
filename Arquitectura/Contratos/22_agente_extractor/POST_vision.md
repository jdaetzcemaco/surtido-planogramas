# Contrato: Extractor visual (Visión catálogo, JC V2 y Lienzo)

**Método:** `POST`  
**Ruta:** `/api/v1/agente-extractor/vision`  
**Actor:** Analista  
**Permiso:** A (`requiereAnalista`, transitoria — DT-11), heredada del `router.use` de `agenteExtractor.routes.js`  

---

## Descripción

Recibe las fotos de un mueble y el catálogo de la categoría, y devuelve la ubicación detectada de cada SKU
(filas, facings, confianza, alternativas). El back reenvía el cuerpo validado al webhook de n8n
(Claude Vision) **servidor a servidor** con Header Auth; el navegador nunca conoce la URL de n8n ni su clave
(SIP-09). No persiste nada.

Capas: autenticación CAO → `requiereAnalista` → `agenteExtractorLimiter` (30/min por usuario, todo
`/agente-extractor/*`) → `validarCuerpo(schemaSolicitudVision)` → `visionLimiter` (10 cada 5 min por usuario)
→ controller → `infrastructure/n8n/n8nVisionClient.js`. Cuerpo máximo de 12 MB (`application/json`, parser propio en `app.js`).

Los topes de abajo viven en `extractorVision.schemas.js` (back) y `front/src/utils/topesExtractorVision.ts`
(el front recorta antes de enviar) y deben coincidir.

---

## Request

Nombres en inglés (frontera con n8n). Clave desconocida en cualquier nivel → 400.

| Campo | Regla |
|---|---|
| `store` | string 1–100, requerido |
| `category` | string ≤ 200, opcional (`''`/`null` permitidos) |
| `fixture` | objeto requerido: `name` (string ≤ 200), `width` (0–10000 o `null`), `levels` (entero 0–50 o `null`), `depth` (0–10000 o `null`) |
| `photos` | arreglo de 1 a 4, requerido |
| `photos[].id` | string 1–50, requerido |
| `photos[].label` | string ≤ 100, requerido (puede ser `''`) |
| `photos[].dataUrl` | `data:image/(jpeg\|png\|webp);base64,…`, ≤ 4 000 000 caracteres, requerido |
| `catalog` | arreglo de hasta 400 ítems, requerido (puede ir vacío) |
| `catalog[].sku` | string 1–50, requerido |
| `catalog[].name` / `brand` / `category` / `dimensions` | string ≤ 300 / 200 / 200 / 200, opcionales |
| `catalog[].price` | número ≥ 0 o `null` |
| `catalog[].specs` | string ≤ 2000, opcional (Visión catálogo) |
| `catalog[].imagen_url` | string ≤ 1000 que empiece con `http://` o `https://`, opcional (JC V2). El back no la descarga |

## Response 202 (trabajo asíncrono, H3b)

Desde H3b la ruta no espera a n8n: responde `202 { "trabajoId": "<uuid>", "estado": "en_curso" }` y el resultado se
consulta con `GET /agente-extractor/trabajos/:id` (ver `GET_trabajo.md`). Los `400` de validación y los `429` siguen
saliendo en la respuesta del POST. El cuerpo de abajo es el `resultado` del trabajo cuando `estado` es `listo`.

## Resultado del trabajo (antes Response 200)

`ResultadoExtraccionVision` validado; las claves no listadas (p. ej. `raw`) se descartan.

```json
{ "fixtureSummary": "string ≤ 2000", "rows": [ { "name": "…", "confidence": 0, "items": [
  { "sku": "string|null", "detectedName": "…", "facings": 0, "confidence": 0,
    "moduleId": "…", "reason": "…", "alternatives": [ { "sku": "…", "name": "…", "confidence": 0 } ] } ] } ],
  "error": "string ≤ 300 (opcional: el modelo declinó o no produjo JSON)" }
```

Topes de la respuesta: `rows` ≤ 50, `items` ≤ 200 por fila, `alternatives` ≤ 10, `facings` entero 0–1000, `confidence` 0–100.

## Errores

Forma `{ error: { code, message, details? } }`; solo el 400 lleva `details` (los mensajes no repiten el valor enviado).

| Status | `code` | Cuándo |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Cuerpo inválido (se rechaza antes del limitador de visión) |
| 401 | `UNAUTHORIZED` | Sin sesión CAO |
| 403 | `FORBIDDEN` | Usuario sin regla A (gana sobre el 400 y no gasta cupo) |
| 413 | `ERROR` | Cuerpo > 12 MB |
| 429 | `RATE_LIMITED` | > 30/min en `/agente-extractor/*`, o > 10 cada 5 min en `/vision` |
| 503 | `SERVICE_UNAVAILABLE` | Variables de n8n ausentes o inválidas (sin llamar a n8n), error de red, redirección, n8n no-2xx, respuesta no JSON, > 2 MB o con forma inválida. Mensaje: `El extractor visual no está disponible, intenta más tarde` |
| 504 | `GATEWAY_TIMEOUT` | Sin respuesta de n8n en 180 s. Mensaje: `El extractor visual tardó demasiado en responder; intenta con menos fotos` |

Ni el 503 ni el 504 incluyen `details` ni `cause`; la URL, el nombre del header y la clave nunca salen del cliente.

## Configuración

Variables del back (solo vía `config/env.js`, sin valores por defecto): `N8N_VISION_WEBHOOK_URL` (https obligatorio),
`N8N_API_KEY`, `N8N_AUTH_HEADER_NAME`. Sin ellas el endpoint responde 503 y el API arranca igual.

## Postman

Carpeta `22 - Agente extractor — visión`. Los casos 200 (consume créditos de Anthropic; variable `EJECUTAR_VISION_REAL`) y 403
(necesita `TOKEN_CAO_SIN_REGLA_A`) se omiten por defecto.
