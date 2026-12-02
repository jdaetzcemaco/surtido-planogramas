# Solicitud — SIP-05 + SIP-06 + SIP-07: filtro por tienda del usuario

- **Fecha**: 2026-12-01
- **Rama**: `seg/sip-05-06-07-filtro-tienda` (desde `develop`) · **Commit base**: `0b7ce83d4287972c28ddc11be03db3599120be06`
- **Tamaño**: L — permisos, varios módulos (tiendas, implementación, evidencias), migración nueva y estado vacío en el front.
- **Etapas**: arquitecto (1, 3) · disenador-ux (solo el estado vacío "sin tiendas asignadas") · seguridad-integridad (2, 5) · desarrollador · revisor-calidad.

## Solicitud del usuario

Remediar los hallazgos SIP-05, SIP-06 y SIP-07 de la auditoría de seguridad (P2) en un solo cambio:
falta el filtro por tienda del usuario (deudas DT-10, DT-12, DT-01). Fuentes fuera del repo
(OneDrive `00-SEGURIDAD/PROYECTOS/06-PLANOGRAMAS-SIP/analisis/sip-main-20261127-124213/`):
`DECISIONES-FASE9.md` (fuente de verdad, sección "Reglas de negocio acordadas") y
`DETALLE-HALLAZGOS.md` §SIP-05, §SIP-06, §SIP-07 (traza con archivo:línea, corrección y prueba de
regresión propuestas sobre el commit `866429ea`; verificar líneas contra el código actual).

## Acuerdo de la discusión (etapa 0)

**Regla** (en `back/src/domain/compartido/permisos.js`, función nueva `puedeOperarTienda(usuario, codigoTienda)`):
- Regla A (`esAnalista`: PLA001–PLA008) → todas las tiendas, aunque también tenga PLA009/PLA010.
- Solo regla I (PLA009/PLA010) → únicamente las tiendas de `usuario.tiendas[].cod_tienda` (CAO, pueden
  ser varias), comparadas con `Tienda.codigo` (mismo formato, validado por David; normalizar igual
  que el resto del código si existe un helper).
- Se decide por permisos, nunca por nombre de perfil. Lista vacía = sin acceso.
- La regla se aplica en el **caso de uso** (último punto de decisión), no solo en la ruta.

**Dónde se aplica**
| Endpoint | Hallazgo |
|---|---|
| `GET /tiendas` | SIP-06: el rol de tienda solo ve sus tiendas |
| `GET /tiendas/:tiendaId/planogramas`, `/implementacion`, `/implementacion/productos` | SIP-06 |
| `GET /tiendas/:tiendaId/versiones/:versionId/evidencias` | SIP-06 (incluye autor nombre/número) |
| `POST /tiendas/:tiendaId/versiones/:versionId/evidencias` | SIP-05 (rechazar antes de subir el blob) |
| `GET /evidencias/:id/descargar` | SIP-07 |
| `DELETE /evidencias/:id` | coherencia (hoy solo el autor, en cualquier tienda): agregar validación de tienda |

Sin cambio: pantallas y rutas de analista (`/implementacion/*`, `/asignaciones/*`, `/consolidado/*`,
Tiendas, Productos por versión, Estructura) ya exigen regla A.

**Variable `FILTRO_TIENDA=observar|bloquear`** (leída solo en `back/src/config/env.js`):
- `observar`: no bloquea ni filtra nada; registra cada acceso de un usuario solo regla I a una tienda
  fuera de su lista (incluye lista vacía).
- `bloquear`: rutas por tienda → **404** (mismo error que tienda inexistente); `GET /tiendas` devuelve
  solo las tiendas del usuario. Se siguen registrando los intentos a tiendas ajenas.
- **Obligatoria, sin valor por defecto.** Si falta o es inválida → **modo degradado** (mecanismo
  reutilizable para otras variables obligatorias, p. ej. `NODE_ENV` en SIP-13):
  - La app levanta, pero todo `/api/v1/*` responde **503** con mensaje genérico, p. ej.
    `{ error: { code: "SERVICIO_NO_DISPONIBLE", message: "El servicio no está disponible. Intenta más tarde." } }`.
  - `/health` también 503 **sin detalle**.
  - El **nombre** de la variable faltante o inválida (nunca su valor) solo va al log de arranque
    (`console.error`). Por HTTP no se expone ningún nombre de variable.

**Registro de accesos fuera de tienda → tabla en BD** (decisión de David):
- Tabla nueva, propuesta `AccesoFueraDeTienda`: `numero_empleado`, `cod_tienda_pedida`,
  `tiendas_usuario`, `ruta`, `metodo`, `modo` (observar/bloquear), `fecha` (día), `primer_acceso`,
  `ultimo_acceso`, `conteo`. **Sin nombres de empleados.**
- Deduplicada: una fila por usuario + tienda + ruta + día con contador (caché en memoria para no
  repetir la escritura en el mismo día).
- El registro **nunca** bloquea ni rompe la petición: si falla la escritura, solo `console.warn`.
- Además una línea de log con prefijo fijo `[filtro-tienda]` para verla en vivo.
- **Migración 019** (SIP-13 pasa a 020). Se crea **sin aplicar** en ningún ambiente hasta que David
  lo confirme; anotarla como pendiente en la tabla de migraciones de `CLAUDE.md`.
- Proponer en el plan una retención (datos de empleados).

**Front**
- Mi tienda y Productos de tienda: el chip de tienda se arma con lo que devuelve `GET /tiendas`
  (sin cambio de lógica); si hay una sola tienda, queda preseleccionada.
- Lista vacía → estado vacío con el texto: *"No tienes tiendas asignadas. Solicita acceso a Mesa de Ayuda."*

**Criterios de aceptación**
- Con `bloquear`: usuario solo regla I con tiendas `[T001]` → 404 en todas las rutas de la tabla para
  otra tienda (POST de evidencia sin llamar a blobStorage ni al repositorio); 200/201 para T001;
  `GET /tiendas` solo T001. Regla A → todo igual que hoy.
- Con `observar`: mismas peticiones responden como hoy y quedan registradas (tabla + log).
- Sin `FILTRO_TIENDA` o inválida: 503 genérico en `/api/v1/*` y `/health`, nombre solo en el log.
- Pruebas de regresión (las de `DETALLE-HALLAZGOS.md` o equivalentes) que fallan antes y pasan
  después; `matrizPermisos.test.js` y `SEGURIDAD_PERMISOS.md` actualizados.
- `npm test` en back; `npm test`, `npx tsc -b`, `npm run lint` en front.

**Fuera de alcance**
- SIP-08 (adjuntos por estado/tienda, eliminar `PUT /versiones/:id/tiendas`): siguiente cambio.
- Auditoría del borrado físico de evidencias (DT-12).
- Cargar `FILTRO_TIENDA=observar` en App Settings de DEV y PROD (David).
- Aplicar la migración 019 (hasta confirmación de David).
- Activar *App Service logs* con retención (infraestructura).
- Pruebas en DEV: CAO/Nova está caído hasta el lunes 2026-12-07; verificación con pruebas automáticas.
  Esta rama **no se integra a `develop`** hasta poder probar en DEV (cola: primero SIP-09).

## Contexto adicional

- `caoAuthClient.js` ya expone `usuario.tiendas: [{ cod_tienda, nombre, cod_tipo }]`; hoy nadie lo usa.
- Rutas en `back/src/infrastructure/http/routes/tiendas.routes.js` (líneas 21–42) y `evidencias.routes.js`.
- Ver `Arquitectura/DEUDA_TECNICA.md` DT-01, DT-10, DT-12 y `Arquitectura/SEGURIDAD_PERMISOS.md`.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| Valor por defecto de `FILTRO_TIENDA` | Ninguno: obligatoria; sin ella, modo degradado con 503 genérico y detalle solo en el log (no exponer nombres de variables por HTTP) |
| Dónde registrar accesos fuera de tienda | Tabla en BD (deduplicada), además de línea de log |
| Lista vacía | `GET /tiendas` → `[]`, estado vacío con mensaje de Mesa de Ayuda; rutas por tienda → 404 |
| `DELETE /evidencias/:id` | Sí, también valida tienda |
| Chip de tienda | Se arma con `GET /tiendas`; una sola tienda → preseleccionada |
| Clasificación | L con UX (estado vacío) y seguridad |
| (01_arquitectura P1) ¿`FILTRO_TIENDA` en App Settings antes de publicar? | Sí: David carga `observar` en DEV y PROD **antes** del push al fork; dejarlo como paso obligatorio en `DESPLIEGUE_AZURE.md` |
| (P2) ¿Cuándo se aplica la migración 019? | En DEV junto con la publicación a DEV y en PROD al publicar a PROD, siempre con confirmación de David en ese momento |
| (P3) Retención de `AccesoFueraDeTienda` | **Sin borrado automático** (David cambió de 90 días a sin purga): no implementar purga; la limpieza la hace David a mano cuando ya no la necesite. Registrar como deuda si aplica |
| (P4) Única tienda del implementador inactiva | Ve "No tienes tiendas asignadas" (correcto) |

## Cambios pedidos en la aprobación 1

