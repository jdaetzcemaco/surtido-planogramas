# 04 — Implementación SIP-05 + SIP-06 + SIP-07 (filtro por tienda del usuario)

Base `0b7ce83`, rama `seg/sip-05-06-07-filtro-tienda`. Sin commits, sin push, migración 019 **no aplicada**, `back/.env` no leído, `stash@{0}` intacto.

## Tareas

| ID | Estado | Archivos |
|---|---|---|
| T1 | Completa | `back/src/config/variablesObligatorias.js` (nuevo), `back/src/config/env.js`, `back/.env.example`, `back/index.js`, `back/test/config/variablesObligatorias.test.js` |
| T2 | Completa | `back/src/infrastructure/http/middlewares/servicioNoDisponible.js`, `back/src/infrastructure/http/app.js`, `back/test/http/servicioNoDisponible.test.js`, `back/test/http/matrizPermisos.test.js` |
| T3 | Completa (no aplicada) | `back/src/infrastructure/db/migrations/019_acceso_fuera_de_tienda.js` |
| T4 | Completa | `back/src/domain/compartido/codigoTienda.js`, `permisos.js`, `domain/implementacion/implementacion.entity.js`, `back/test/domain/permisos.test.js` |
| T5 | Completa | `back/src/domain/compartido/accesoTienda.js`, `back/src/domain/accesoTienda/accesoFueraDeTienda.repository.js`, `back/test/domain/accesoTienda.test.js` |
| T6 | Completa | `back/src/infrastructure/repositories/accesoFueraDeTienda.repository.js`, `back/test/infrastructure/accesoFueraDeTienda.repository.test.js` |
| T7 | Completa | `back/src/infrastructure/accesoTienda/filtroTienda.js`, `back/test/infrastructure/filtroTienda.test.js` |
| T8 | Completa | `back/src/application/compartido/accesoTienda.js`, `back/test/application/accesoTienda.test.js` |
| T9 | Completa | `domain/tienda/tienda.usecases.js`, `application/tiendas/tiendas.controller.js`, `back/test/domain/tiendaUsecases.test.js` |
| T10 | Completa | `domain/implementacion/implementacion.usecases.js`, `application/implementacion/implementacion.controller.js`, `back/test/domain/implementacionUsecases.test.js` |
| T11 | Completa | `infrastructure/repositories/evidencia.repository.js`, `domain/evidencia/evidencia.repository.js`, `evidencia.usecases.js`, `application/evidencias/evidencias.controller.js`, `back/test/domain/evidencia.test.js`, `back/test/domain/evidenciaFiltroTienda.test.js`, `back/test/infrastructure/evidencia.repository.test.js` |
| T12 | Completa | `back/test/http/filtroTienda.test.js`, `matrizPermisos.test.js` |
| T13 | Completa | `back/scripts/migracion-dev-prod/plan.js`, `back/test/scripts/migracion-dev-prod.test.js` |
| T14 | Completa | `front/src/hooks/useTiendas.ts` |
| T15 | Completa | `front/src/domain/implementacion/seleccionTienda.ts` y `.test.ts` |
| T16 | Completa | `front/src/context/TiendaImplementadorContext.tsx`, `SinTiendaElegida.tsx`, `TiendaImplementadorChip.tsx`, `ElegirTiendaModal.tsx` |
| T17 | Completa (sin correr Runner: CAO no disponible hasta 2026-12-07) | `postman/planogramas-import.postman_collection.json` (variable `FILTRO_TIENDA_ESPERADO`; 8 requests nuevos en carpetas 16, 17 y tiendas) |
| T18 | Preparada, sin commit | `Arquitectura/SEGURIDAD_PERMISOS.md`, `Contratos/10_tiendas` (2), `16_implementacion` (2), `17_evidencias` (4 + README), `ENDPOINTS.md`, `ESTADO_MODULOS.md`, `DESPLIEGUE_AZURE.md`, `MODELO_DATOS_V3.mmd`, `DEUDA_TECNICA.md`, `CLAUDE.md`, comentario en `back/src/infrastructure/cao/caoAuthClient.js` |

## Verificación

- `cd back && npm test`: 426 pruebas, 426 pasan, 0 fallan. Corre sin `FILTRO_TIENDA` en el entorno (el `.env` local no la define: `env.variablesInvalidas` da `['FILTRO_TIENDA']`), como en CI; `matrizPermisos` y `filtroTienda` (HTTP) la fijan antes del `require`.
- `cd front && npm test`: 15 archivos, 159 pruebas OK. `npx tsc -b`: sin errores. `npm run lint`: 468 problemas (29 errores, 439 avisos), mismo conteo que antes de tocar el front; ninguno es de mis archivos (solo un aviso `only-export-components` en `TiendaImplementadorContext.tsx`, por el hook ya exportado antes).
- JSON de Postman válido (`JSON.parse`); el diff son solo 479 líneas añadidas.
- `grep process.env back/src` fuera de `config/env.js`: sin `FILTRO_TIENDA`. `grep delete|purgar` en el repositorio y en `filtroTienda.js`: vacío.

### Regresiones: fallan antes y pasan después

Se restauraron temporalmente a `HEAD` solo `tienda.usecases.js`, `implementacion.usecases.js` y `evidencia.usecases.js` (copia de seguridad previa en el scratchpad, sin `git stash`) y se corrieron `tiendaUsecases`, `implementacionUsecases`, `evidenciaFiltroTienda` y `test/http/filtroTienda`: **20 fallos** (SIP-05 subir/listar, SIP-07 descargar/eliminar, resumen/productos, `GET /tiendas`, planogramas y las 4 pruebas HTTP). Al reponer los archivos: 426/426. `git stash list` conserva solo `stash@{0}` de `feat/sustituciones`.

## Desviaciones respecto al plan

1. `listarTiendas` y los casos de uso reciben `acceso` como último argumento tal como el plan; en `evidencia.repository.js` se exporta además `consultaBuscarPorId(conexion, id)` y `mapEvidencia` para probar `.toSQL()` sin conexión.
2. `accesoFueraDeTienda.repository.js` exporta `registrar` con carga perezosa de `connection.js` (en lugar de requerirla al cargar) para que las pruebas no abran la conexión.
3. `filtroTienda.js`: además de truncar, sustituye `\r\n\t` por espacio en todos los campos que terminan en el log (C-14).
4. Pruebas HTTP: el usuario analista usa PLA001–PLA010 (el plan decía A completa + PLA009) porque `.../implementacion/productos` exige PLA010. En `DELETE /evidencias/7` el analista recibe 403 de autor (la evidencia es de otro autor), no 204: demuestra que el filtro no lo oculta.
5. T16 `descartarTiendaInvalida`: el modal se omite con 0 tiendas, o con 1 tienda **si aún no se autoeligió**; si ya se autoeligió y el backend devuelve 404, se abre el modal. Sin esto el usuario quedaría en "Cargando tiendas…" indefinido (la preselección ocurre una sola vez).
6. Pruebas nuevas de evidencia en archivo aparte (`evidenciaFiltroTienda.test.js`) en vez de ampliar `crearRepos` de `evidencia.test.js`; `evidencia.test.js` solo se adaptó para pasar un `acceso` de analista. `implementacionUsecases.test.js` no tenía pruebas del resumen/productos del implementador, así que no hubo nada que adaptar allí; se añadió un bloque nuevo.
7. Postman: se añadió también `Planogramas publicados por tienda` (ajena) en la carpeta de tiendas. Los requests de carpeta 17 usan `tiendaIdExistente`/`versionIdEvidencias`/`evidenciaIdListado`/`evidenciaIdDeOtroUsuario` del fixture. Con `observar` el POST crea una evidencia que la limpieza "99" ya borra por la cascada del planograma.
8. T18: no se agregó DT-89 (SIP-08 sigue en el plan). Los cambios de docs quedan sin commit y deben ir en commit separado.

## Bloqueos

Ninguno. Pendiente de humano: correr Postman con `TOKEN_CAO` y `TOKEN_CAO_SIN_REGLA_A` en `FILTRO_TIENDA=bloquear` cuando CAO vuelva; prueba manual del front (0, 1 y ≥2 tiendas, 503); cargar `FILTRO_TIENDA=observar` en App Settings y aplicar la 019 al publicar.

## Deuda detectada

Las ya registradas en T18: DT-87, DT-88, DT-90, DT-91, DT-92, DT-93 (y DT-10/DT-12/DT-01 en Parcial). Adicional sugerida, no registrada: los archivos `env.js`, `permisos.js` y otros tienen finales de línea mezclados LF/CRLF en el working copy (git avisa de la conversión); conviene normalizar con `.gitattributes`.

## Correcciones ronda 1

| Hallazgo | Estado | Cambio |
|---|---|---|
| B-1 (calidad) | Corregido | `TiendaImplementadorContext.tsx`: `descartarTiendaInvalida` con deps `[mostrarToast]`; lee lista y cantidad por `listaRef`. La decisión del modal salió a `debeOmitirModal` (`domain/implementacion/seleccionTienda.ts`). |
| I-3 (calidad) | Corregido | `useTiendas.ts` guarda `claveCargada` (filtros de la última carga terminada) y devuelve `cargando` mientras `cargaPendiente(...)`: no hay render con `ok` y lista vacía. |
| I-1 / M-2 (seguridad) | Corregido | `back/.env.example`: `FILTRO_TIENDA=observar` con comentario (obligatoria, valores, 503 si falta). La guarda no bloqueó. |
| I-2 (calidad) | Corregido | `DESPLIEGUE_AZURE.md`: "Paso 0" en §3 y §4 (cargar `FILTRO_TIENDA`, aplicar 019 con confirmación, revisar Health check) y punto 0 en el checklist de §4. |
| M-1 (seguridad) | Corregido | `accesoTienda.js`: `baseUrl` en minúsculas (la plantilla de `route.path` no se toca). |

Pruebas nuevas: `seleccionTienda.test.ts` (`debeOmitirModal`, `cargaPendiente`) y `accesoTienda.test.js` (minúsculas). No hay prueba de hook que cuente llamadas a `implementacionService.resumen` (no hay entorno de render en el front); queda como paso de la prueba manual: abrir `/mi-tienda` con tienda guardada y comprobar en red una sola petición a `/implementacion`.

Verificación: back `npm test` 427/427; front `npm test` 164/164; `npx tsc -b` sin errores; oxlint de mis archivos solo el aviso preexistente `only-export-components`; `npm run lint` global conserva errores de stylelint preexistentes en CSS ajenos (no tocados).
