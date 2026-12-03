# Solicitud — Hardening back: H4 (errores sin detalle externo), H5 (timeouts CAO/CATI), H7 (trust proxy)

- **Fecha**: 2026-12-02
- **Rama**: `seg/hardening-back` (desde `seg/sip-13-datos-prueba`) · **Commit base**: `f7be696228f86216c6f2b10cabf8a624beb0faa3`
- **Tamaño**: M — cambios en middlewares y clientes de infraestructura, sin BD ni pantallas.
- **Etapas**: arquitecto (1, 3) · seguridad-integridad (2, 5) · desarrollador · revisor-calidad. **Sin UX**.

## Solicitud del usuario

Hardening aprobado en la auditoría (OneDrive `00-SEGURIDAD/PROYECTOS/06-PLANOGRAMAS-SIP/analisis/sip-main-20261127-124213/DECISIONES-FASE9.md`, §"Hardening aprobado (2026-11-30)").
H6 ya entró con SIP-09 (limitador por usuario en `/agente-extractor/*`; H5 de OpenAI también).
H1 lo hace David a mano. H2, H3a y H8 van en la rama `seg/hardening-front-ci`.

## Acuerdo de la discusión (etapa 0)

**H4 — sin `details` de servicios externos**
- Hoy `caoAuthClient.js:35`, `catiClient.js:21`, `cati/tokenManager.js:20` y `agents/openaiClient.js:23`
  ponen `err.details = causa.message` y `errorHandler.js` lo devuelve en la respuesta.
- Los clientes dejan de poner la causa en `details`; la causa va solo al log del servidor.
- Además, `errorHandler` **nunca** devuelve `details` en respuestas 5xx (ni el `err.message` del 500 en
  desarrollo, salvo que el arquitecto justifique lo contrario). Las 4xx conservan sus `details` (validación, ids, etc.).

**H5 — timeouts con `AbortSignal.timeout`**
- CAO `validar_token`: 5 s; si vence → 503 (servicio no disponible), igual que hoy un fallo de red.
- CAO `keepalive`: 5 s; si vence → se ignora (no rompe la petición del usuario).
- CATI: timeout **por defecto de 10 s** en `solicitar` para toda llamada sin `timeoutMs` (hoy las 5 de
  jerarquía no tienen); las que ya pasan `timeoutMs` lo conservan. Revisar también `tokenManager` de CATI.

**H7 — `trust proxy`**
- `app.set('trust proxy', 1)` en `app.js` (App Service tiene un proxy delante).
- `vozLimiter` (hoy por IP con `crearLimiter`) pasa a **por usuario** como los demás limitadores; revisar
  si `crearLimiter` queda sin uso.
- Verificar el formato de `X-Forwarded-For` en App Service (puede traer `ip:puerto`) y que nada del
  código dependa de `req.ip` de forma incorrecta (logs, registro de accesos).

**Criterios de aceptación**
- Pruebas: un error de CAO/CATI/OpenAI con causa no expone `causa.message` en la respuesta; un 500 nunca
  trae `details`; un 4xx de validación conserva `details`.
- Pruebas: CAO que no responde → 503 tras el timeout; keepalive que no responde no rompe; CATI sin
  `timeoutMs` aborta a los 10 s (con reloj/fetch simulado, sin esperar de verdad).
- Prueba: `app.get('trust proxy')` configurado; `vozLimiter` usa la clave del usuario.
- `npm test` en back.
- Docs: `ESTADO_MODULOS.md`/`ESTRUCTURA_BACKEND.md` si aplica, y **registrar en `DEUDA_TECNICA.md` el
  backlog** H3b, H9, H10, H11, H12, H13 (ver `ARRANQUE-REMEDIACION-SIP.md` §3, fila Backlog).

**Fuera de alcance**
- H2, H3a, H8 (otra rama). H1 (David). Integrar o publicar (en cola detrás de SIP-13).

## Contexto adicional

- `back/src/infrastructure/http/middlewares/errorHandler.js`, `rateLimit.js`, `back/src/infrastructure/http/app.js`.
- `back/src/infrastructure/cao/caoAuthClient.js` (~99 validar, ~175 keepalive), `cati/catiClient.js` (`solicitar` ~48), `cati/tokenManager.js`, `back/src/agents/openaiClient.js`.
- `n8nVisionClient.js` ya cumple (sin details, timeout 180 s): referencia de estilo.
- No leer `back/.env`.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| Agrupación | Dos ramas: `seg/hardening-back` (H4, H5, H7) y `seg/hardening-front-ci` (H2, H3a, H8), encadenadas desde `seg/sip-13-datos-prueba` |
| Backlog H3b, H9–H13 | Se registra en `DEUDA_TECNICA.md` en el commit de docs de esta rama |
| Tamaño | M sin UX |
| (01_arquitectura P1) ¿Front Door / App Gateway / APIM / backend enlazado delante del API? | No; `trust proxy = 1` |
| (P2) Timeout del exchange de token de CATI | 5 s (como CAO) |
| (P3) Toast de 503 de CATI con mensaje fijo | Sí, mensaje fijo genérico |

## Cambios pedidos en la aprobación 1

Aprobado sin cambios (2026-12-03). Confirmado: severidades del backlog (Media salvo H13 Baja) y DT-09/DT-16 absorbidas en DT-121/DT-122.

