# Solicitud — SIP-08: adjuntos visibles al rol de tienda solo en versiones publicadas/piloto de sus tiendas

- **Fecha**: 2026-12-02
- **Rama**: `seg/sip-08-adjuntos` (desde `seg/sip-05-06-07-filtro-tienda`, de la que depende) · **Commit base**: `c4b401bd1fe6115f0475d1deccc92a078f985afe`
- **Tamaño**: L — permisos a nivel de objeto, eliminación de un endpoint y regla de negocio en promoción.
- **Etapas**: arquitecto (1, 3) · seguridad-integridad (2, 5) · desarrollador · revisor-calidad. **Sin disenador-ux**: no cambia ninguna pantalla.

## Solicitud del usuario

Remediar el hallazgo **SIP-08** de la auditoría de seguridad (P2). Fuentes fuera del repo (OneDrive
`00-SEGURIDAD/PROYECTOS/06-PLANOGRAMAS-SIP/analisis/sip-main-20261127-124213/`): `DECISIONES-FASE9.md`
(fuente de verdad; §SIP-08 y "Reglas de negocio acordadas") y `DETALLE-HALLAZGOS.md` §SIP-08 (traza,
corrección y prueba propuestas sobre el commit `866429ea`; verificar líneas contra el código actual).

## Acuerdo de la discusión (etapa 0)

**Regla para `GET /versiones/:id/adjuntos` y `GET /adjuntos/:id/url-descarga`** (aplicada en el caso de uso):
- Regla A → todo, como hoy.
- Solo regla I → solo si:
  1. la versión está en estado **publicado o piloto** — se activa **siempre**, independiente de `FILTRO_TIENDA`;
  2. la versión está **asignada (asignación vigente, la misma que usa Mi tienda) a alguna de sus tiendas**
     (`usuario.tiendas`) — sigue `FILTRO_TIENDA` de SIP-05/06/07: `observar` registra en
     `AccesoFueraDeTienda` (y log `[filtro-tienda]`) sin bloquear; `bloquear` → 404.
- Al rechazar: **404** indistinguible de adjunto/versión inexistente; sin generar SAS.
- Reutilizar `puedeOperarTienda` / `exigirTiendaDelUsuario` / `accesoTiendaDe(req)` y el adaptador de
  registro de la rama base; no duplicar lógica.

**Eliminar** (sin consumidor; permitía asignar tiendas a borrador/en desarrollo):
- `PUT /versiones/:id/tiendas`, `reemplazarTiendasVersion` (dominio, controller, repo si queda sin uso),
  el hook `useTiendasVersion` y `versionesService.reemplazarTiendas` del front, y su petición en Postman.
- `GET /versiones/:id/tiendas` se mantiene si tiene consumidor.

**Promover a piloto**: rechazar tiendas inactivas o inexistentes con **422** (`UNPROCESSABLE`,
mensaje "Hay tiendas inactivas en la selección", ids en `details`). El front muestra el toast de error
existente; sin cambios de pantalla.

Regla de negocio: solo versiones publicado/piloto se asignan a tiendas en cualquier ruta (Estructura
ya lo cumple con `esMontable`; verificarlo).

**Criterios de aceptación**
- Usuario solo regla I: versión borrador/en desarrollo/archivada → 404 en listar y en url-descarga
  (sin llamar a `generarUrlDescarga`), en cualquier modo de `FILTRO_TIENDA`. Versión publicada/piloto
  de otra tienda → 404 con `bloquear`, 200 + registro con `observar`. Publicada/piloto de su tienda → 200.
- Regla A: sin cambios.
- `PUT /versiones/:id/tiendas` → 404 de ruta inexistente.
- Promover a piloto con una tienda inactiva → 422 sin cambios en BD.
- Pruebas de regresión que fallan antes y pasan después; `matrizPermisos.test.js` y
  `SEGURIDAD_PERMISOS.md` actualizados; `npm test` en back y `npm test`, `npx tsc -b`, `npm run lint` en front.
- Postman: quitar la petición del PUT; agregar 404 de regla I (versión borrador y versión de otra tienda).

**Fuera de alcance**
- Acciones de analista sobre adjuntos (subir, reemplazar, borrar): ya regla A.
- SIP-13 y hardening.
- Integrar/publicar: en cola detrás de SIP-05/06/07 (CAO caído hasta 2026-12-07).

Al terminar se cierra **DT-89** y se quita la condición "no pasar PROD a `bloquear` hasta SIP-08".

## Contexto adicional

- Rutas: `back/src/infrastructure/http/routes/versiones.routes.js` (47 GET tiendas, 50 PUT tiendas, 62 GET adjuntos), `adjuntos.routes.js:16`.
- Casos de uso: `back/src/domain/adjunto/adjunto.usecases.js`, `back/src/domain/version/version.usecases.js` (`promoverVersion` ~258, `reemplazarTiendasVersion` ~377).
- Consumidores front de adjuntos: `ArchivosVersionModal` (Mi tienda), `AdjuntosModal`, `VersionResumenModal`, `UsarAdjuntos`.
- No leer `back/.env`.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| Rama base | Desde `seg/sip-05-06-07-filtro-tienda`; se integra después de ella |
| "Asignada a sus tiendas" | Asignación vigente (la de Mi tienda); archivada/reemplazada no se ve |
| Tienda inactiva/inexistente al promover a piloto | 422 con ids en `details`; toast existente |
| Clasificación | L sin UX |
| Docs/pruebas/Postman | Según lo propuesto |
| (01_arquitectura P1) ¿Mantener `GET /versiones/:id/tiendas` sin consumidor en el front? | Sí, se mantiene (solo lectura, regla A, útil en Postman) |
| (P2) Versión montada solo en tienda inactiva del implementador | No ve sus adjuntos (igual que Mi tienda): correcto |
| (02_seguridad) ¿Corregir DT-96 (especial promovida a piloto en tienda que no es su dueña) en este cambio? | **Sí, incluirla** (C-14 de `02_seguridad.md`, misma función que la validación 422 de tiendas inactivas) |
| (P3) Consulta de diagnóstico de filas sobrantes en `VersionTienda` | Sí: se corre en DEV (OTB) al publicar, con confirmación de David; en PROD solo si lo pide |

## Cambios pedidos en la aprobación 1

