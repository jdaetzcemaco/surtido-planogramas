# 04 — Implementación SIP-08 (adjuntos regla I + promover a piloto)

Rama `seg/sip-08-adjuntos` (base `c4b401b`). Sin commits, sin migraciones, sin tocar `.env` ni `stash@{0}`.

## Tareas

| ID | Estado | Archivos |
|---|---|---|
| T1 | Completa | `back/src/domain/compartido/permisos.js`, `back/test/domain/permisos.test.js` |
| T2 | Completa | `back/src/domain/compartido/accesoTienda.js`, `back/test/domain/accesoTienda.test.js` |
| T3 | Completa | `back/src/infrastructure/repositories/tiendasEspeciales.js` (nuevo), `asignacion.repository.js`, `version.repository.js`, `back/src/domain/version/version.repository.js` |
| T4 | Completa | `back/src/domain/adjunto/adjunto.usecases.js`, `back/test/domain/adjunto.test.js` |
| T5 | Completa | `back/src/domain/version/version.entity.js`, `version.usecases.js`, `back/test/domain/version.test.js` |
| T6 | Completa | `back/src/application/adjuntos/adjuntos.controller.js`, `back/test/http/filtroTienda.test.js` |
| T7 | Completa | `versiones.routes.js`, `versiones.controller.js`, `back/test/http/matrizPermisos.test.js`, `back/test/application/versionesSchemas.test.js` (nuevo) |
| T8 | Completa | `front/src/hooks/useVersiones.ts`, `front/src/services/versiones.service.ts`, `front/src/types/version.ts` |
| T9 | Completa (sin correr en DEV) | `postman/planogramas-import.postman_collection.json` |
| T10 | Preparada, sin commit | `ENDPOINTS.md`, `Contratos/02_versiones/PUT_versiones_tiendas.md` y `POST_versiones_promover.md`, `Contratos/13_adjuntos/GET_adjuntos_lista.md` y `GET_adjuntos_url_descarga.md`, `Contratos/15_asignaciones/POST_asignaciones_ediciones.md`, `CASOS_DE_USO.md`, `SEGURIDAD_PERMISOS.md`, `ESTADO_MODULOS.md`, `DEUDA_TECNICA.md`, `SEQ_CU-02_versiones_ciclo_vida.md` y `.mmd` |

## Verificación

- `cd back && npm test`: 455 pruebas, 455 pasan, 0 fallan.
- `cd front && npm test`: 15 archivos, 164 pruebas pasan. `npx tsc -b`: sin errores. `npm run lint`: 29 errores / 439 avisos, todos preexistentes en otros archivos (CSS de otros componentes); ninguno en `useVersiones.ts`, `versiones.service.ts` ni `types/version.ts`.
- `grep -rn "reemplazarTiendas|useTiendasVersion|TiendasDeVersion|schemaTiendas|reemplazarTiendasVersion" back/src front/src`: vacío.
- Postman: JSON válido (`JSON.parse`), 0 peticiones `"method": "PUT"` en la colección. No se corrió la colección contra DEV.
- `node --check` sobre todos los `.js` tocados: sin errores.

### Regresiones: fallan antes, pasan después

Se restauró temporalmente `adjunto.usecases.js` y `version.usecases.js` a `HEAD` (copias guardadas y repuestas después) y se corrieron `adjunto.test.js`, `version.test.js` y `filtroTienda.test.js`: 18 pasan / **17 fallan** (listar/descargar sobre borrador, en_desarrollo y archivada devolvía 200; ajena en bloquear sin 404; promover con tienda inexistente/inactiva y especial en otra tienda no daba 422). Con el código nuevo: 35 pasan / 0 fallan. No se usó `git stash`. La prueba de que el PUT responde 404 vive en `matrizPermisos.test.js` (la ruta ya no existe; antes respondía 403/200 según el usuario).

## Desviaciones respecto al plan

1. **Normalización de códigos (T1, T4)**: el plan pide que `'5'` y `'0005'` coincidan "por normalización". `normalizarCodigoCentro` solo quita espacios y pasa a mayúsculas, no ceros a la izquierda, y no se cambió (alteraría la regla de SIP-05/06/07). Las pruebas fijan el comportamiento real: `'5'` vs `'0005'` no coincide (falla cerrado); `'5'` vs `'5'` sí. Si CAO y CATI difieren en ceros, hay que resolverlo en la normalización con su propia decisión.
2. **Postman, ubicación de los 422/400 de promover (T9)**: se insertaron **antes** de "200 - Promover a piloto" y sobre `versionIdPromover` (en `en_desarrollo` en ese punto), no junto a "400 - tiendaIds vacio para piloto", porque en esa posición `versionId` ya no está en `en_desarrollo` y el 422 de transición taparía el de tiendas. Ambos requests no escriben nada.
3. **Postman, setup renombrado (T9)**: "201 - Quitar la tienda del piloto vía asignaciones (setup)" usa `POST /asignaciones/ediciones` con `planogramaIdPilotoSinTiendas` y `tiendaIdExistente`.
4. **`filtroTienda.test.js`**: el stub de `blobClient` ahora también lleva `generarUrlDescarga` (contador `sas`); se agregaron los stubs de `version.repository` y `adjunto.repository` como pedía el plan. Las pruebas existentes no se modificaron salvo el sumando `sas` en la aserción "sin efectos".
5. **T10**: se editó `SEQ_CU-02_versiones_ciclo_vida.mmd/.md` reemplazando el flujo del PUT por una nota (no se agregaron los dos 422 de promover al diagrama). `ESTADO_MODULOS.md` solo recibió la referencia al PUT eliminado; no se añadió apartado nuevo del módulo 13.

## Bloqueos

Ninguno.

## Pendiente para el coordinador

- Correr la colección Postman (`versiones` y `16 - Implementación` con `TOKEN_CAO_SIN_REGLA_A`) en DEV.
- Aplicar migración 019 al publicar (con `observar` el registro depende de ella); sin migración nueva en SIP-08.
- Consulta de diagnóstico del plan (VersionTienda en versiones no montables) en DEV con confirmación de David.
- Commits separados de código y documentación.

## Deuda

Registrada en `DEUDA_TECNICA.md`: DT-94, DT-95, DT-97, DT-98 abiertas; DT-89 y DT-96 cerradas. Adicional detectada: la divergencia de normalización de ceros (desviación 1) no está registrada como DT; proponer DT-99 si se confirma que CAO emite códigos sin ceros.

## Correcciones ronda 1

| Hallazgo | Estado | Archivos |
|---|---|---|
| I-1 (calidad) = M-02 (seguridad): dueña ambigua de una especial | Corregido | `back/src/infrastructure/repositories/tiendasEspeciales.js`, `back/test/infrastructure/tiendasEspeciales.test.js` (nuevo) |
| M-01 (seguridad): 404 idéntico borrador vs inexistente | Corregido | `back/test/domain/adjunto.test.js` |
| Menor T10 (calidad): dos 422 de promover y nota módulo 13 | Corregido (docs, sin commit) | `Arquitectura/SEQ_CU-02_versiones_ciclo_vida.md`, `.mmd`, `Arquitectura/ESTADO_MODULOS.md` |

- **I-1 / M-02**: `tiendasDeEspeciales` agrupa las filas de `VersionTienda` por versión. Con exactamente una fila, esa tienda es la dueña; con más de una la versión queda fuera del mapa y tampoco cae al sufijo del código. `buscarTiendaDuenaEspecial` devuelve `null`, `validarTiendasEspecial` ya rechaza `null` con 422 (falla cerrado). El otro consumidor es `versionesConDuena` de `asignacion.repository.js`: con ambigua `tiendaEspecialId` queda `null` (ya lo contemplaba `mapVersion`). En `asignacion.entity.js` (`version.tiendaEspecialId !== tiendaId`) toda asignación a esa especial se rechaza, o sea también falla cerrado; en el front `asignaciones.ts` la oculta de la lista por tienda (línea 71) y no la bloquea en 137 (`!== null`), pero el back es quien decide y el caso es anómalo (una especial no debería tener varias tiendas). Sin cambios de front.
- **M-01**: la prueba nueva compara con `deepStrictEqual` status, code, message y details reales (sin sobrescribir campos), en `observar` y `bloquear`, entre una versión/adjunto de borrador y la misma id inexistente (repositorio distinto por caso, así el mensaje coincide de forma natural), para lista y url-descarga.
- **Docs**: el diagrama SEQ_CU-02 (`.md` y `.mmd`) agrega los 422 de "tiendas inactivas" y "especial de otra tienda (o dueña ambigua)"; ESTADO_MODULOS gana la nota del módulo 13.
- **DT-99**: no registrada (el usuario validó que CAO y `Tienda.codigo` usan el mismo formato); la línea de DT-99 en "Deuda" queda sin efecto.
- **Verificación**: `cd back && npm test` → 458 pruebas, 458 pasan, 0 fallan (una corrida previa mostró un fallo intermitente en `rateLimitUsuario.test.js` que no se repitió). Front sin cambios, no se corrió.
