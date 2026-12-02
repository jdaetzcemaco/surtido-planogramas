# Solicitud — SIP-13: limpieza de pruebas solo de datos marcados y NODE_ENV obligatorio

- **Fecha**: 2026-12-02
- **Rama**: `seg/sip-13-datos-prueba` (desde `seg/sip-08-adjuntos`, que incluye SIP-05/06/07 con el modo degradado y la migración 019) · **Commit base**: `eef4fb5a694a97b75dedfd1d9e5963035fcc322e`
- **Tamaño**: L — migración nueva, endpoints de pruebas, configuración obligatoria.
- **Etapas**: arquitecto (1, 3) · seguridad-integridad (2, 5) · desarrollador · revisor-calidad. **Sin UX**.

## Solicitud del usuario

Remediar **SIP-13** (P3) de la auditoría. Fuentes fuera del repo (OneDrive
`00-SEGURIDAD/PROYECTOS/06-PLANOGRAMAS-SIP/analisis/sip-main-20261127-124213/`): `DECISIONES-FASE9.md`
(§SIP-13, opción (a)) y `DETALLE-HALLAZGOS.md` §SIP-13 (traza sobre `866429ea`; verificar líneas).

Hoy `POST /pruebas/limpieza` (montado en DEV con `PRUEBAS_HABILITADAS=true` y `NODE_ENV!=='production'`)
permite a cualquier analista (regla A) borrar físicamente planogramas, versiones, tiendas, auditoría de
asignaciones, evidencias y blobs por ID arbitrario. Además `env.js` usa `NODE_ENV || 'development'`.

## Acuerdo de la discusión (etapa 0)

**Marcado de datos de prueba**
- Tabla nueva **`DatoPrueba`** en la **migración 020** (la 019 ya es `AccesoFueraDeTienda`): `tabla`,
  `registro_id`/clave (los productos se identifican por SKU), `corrida`, `creado_por`, `creado_en`.
- Header **`X-Corrida-Prueba`**: se lee **solo** si `PRUEBAS_HABILITADAS=true` y `NODE_ENV!=='production'`;
  en cualquier otro caso se ignora por completo. Formato **UUID**; si viene con otro formato → 400.
- Los casos de uso que crean **Planograma, Tienda, Accesorio y Producto**, y `POST /pruebas/fixtures`,
  registran el id en `DatoPrueba` **en la misma transacción** que la creación.
- **Nada** permite marcar registros existentes.
- Postman genera el UUID al iniciar la colección (pre-request de colección) y lo envía como header a
  nivel de colección (variable `corridaId`).

**Limpieza (`POST /pruebas/limpieza`)**
- Cuerpo: `{ corridaId, planogramaIds, tiendaIds, skus, accesorioIds }`.
- Solo borra los ids **registrados en esa corrida** (dependientes en cascada como hoy: versiones,
  evidencias, auditoría, blobs). Los no registrados no se tocan y se devuelven como **`ignorados`**.
- Solo el **usuario que creó la corrida** (`creado_por`) puede limpiarla, además de la regla A.
- Al final borra las filas de `DatoPrueba` de esa corrida.

**`NODE_ENV` obligatoria**
- Sin valor por defecto en `env.js`. Valores válidos: `development`, `test`, `production`.
- Si falta o es inválida → **modo degradado** de SIP-05/06/07 (`config/variablesObligatorias.js`):
  503 genérico en `/api/v1/*` y `/health`, nombre de la variable solo en el log; y `/pruebas` **nunca**
  se monta en ese caso.
- Pruebas y CI fijan `NODE_ENV=test`.

**Sin cambio**: `PRUEBAS_HABILITADAS` sigue en `true` en DEV (la limpieza ya no puede borrar datos reales).

**Criterios de aceptación**
- Limpieza con ids no registrados en la corrida → no se borran y vuelven en `ignorados` (regresión de
  `DETALLE-HALLAZGOS.md`: hoy se borran).
- Limpieza de una corrida de otro usuario → no borra nada (403 o 404, a definir en el plan).
- Header ignorado con `NODE_ENV=production` o `PRUEBAS_HABILITADAS` distinto de `true`; header con
  formato inválido → 400.
- La creación y el registro en `DatoPrueba` son atómicos (si falla el registro, no queda la entidad).
- Sin `NODE_ENV` o inválida → modo degradado; `/pruebas` no montado.
- Postman: header y `corridaId` a nivel de colección; limpieza con `corridaId`.
- `npm test` en back (y front si se toca).
- Ajustar `CLAUDE.md` (tabla de migraciones: 020 pendiente en DEV y PROD) y `DESPLIEGUE_AZURE.md`
  (`NODE_ENV` obligatoria por ambiente).

**Fuera de alcance**
- Limpiar datos de prueba antiguos de OTB sin marca (manual; registrar deuda si aplica).
- Hardening H1–H8. Integrar o publicar (en cola detrás de SIP-05/06/07 y SIP-08).
- Aplicar la migración 020 (al publicar, con confirmación de David).

**Prerrequisito de despliegue (P5, pendiente de David)**: confirmar `NODE_ENV=production` en App
Settings de `planogramas-api-prod` y `NODE_ENV=development` en `planogramas-api-dev` antes de publicar;
sin ella el ambiente queda en modo degradado.

## Contexto adicional

- Rutas: `back/src/infrastructure/http/routes/pruebas.routes.js`, montaje en `routes/index.js:47`.
- Casos de uso: `back/src/domain/pruebas/pruebas.usecases.js`; repo `back/src/infrastructure/repositories/pruebas.repository.js` (`sembrarFixtures` :80, `listarBlobs` :154, `eliminarDatos` :215).
- Postman: `postman/planogramas-import.postman_collection.json` (`/pruebas/fixtures` y `/pruebas/limpieza`).
- Modo degradado existente: `back/src/config/variablesObligatorias.js` y `middlewares/servicioNoDisponible.js`.
- No leer `back/.env`.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| Sin `NODE_ENV` | Modo degradado (503 genérico, nombre solo en log) y `/pruebas` sin montar |
| Identificador de corrida | UUID generado por Postman, header a nivel de colección; formato inválido → 400 |
| Quién limpia | Regla A + solo el creador de la corrida |
| Forma de la limpieza | Ids + `corridaId`; intersección con lo registrado; resto en `ignorados`; borrar filas de `DatoPrueba` de la corrida |
| Datos viejos sin marca en OTB | Limpieza manual, fuera de alcance |
| `PRUEBAS_HABILITADAS` en DEV | Sigue en `true` |
| Clasificación | L sin UX |
| (01_arquitectura P1) Filas `DatoPrueba` de registros no borrados | Se **conservan** (ajuste al acuerdo): solo se borran las filas de los registros efectivamente eliminados, para poder volver a limpiar la corrida |
| (P2) Postman `skuRealEnCatiNoLocal` | Quitar la exigencia de `ignorados.skus` vacío |
| (P3) `NODE_ENV` en App Settings | Pendiente de David antes de publicar (P5) |
| (P4) `.env` locales sin `NODE_ENV` | David agrega `NODE_ENV=development` a su `back/.env` y avisa a Nohemi |

## Cambios pedidos en la aprobación 1

