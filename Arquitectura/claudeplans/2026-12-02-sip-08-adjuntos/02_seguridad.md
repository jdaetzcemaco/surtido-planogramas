# 02 — Seguridad e integridad · SIP-08: adjuntos para la regla I solo en versiones publicadas/piloto de sus tiendas

- **Base revisada**: `c4b401b` (rama `seg/sip-08-adjuntos`). Fuentes: `00_solicitud.md`, `01_arquitectura.md`,
  `DETALLE-HALLAZGOS.md` §SIP-08 (OneDrive `00-SEGURIDAD/.../sip-main-20261127-124213/`).
- Líneas de la traza del hallazgo verificadas contra el código actual: `adjunto.usecases.js:123` (`listarAdjuntos`) y
  `:243` (`obtenerUrlDescarga`) siguen sin usuario/estado/tienda; `versiones.routes.js:62` y `adjuntos.routes.js:16`
  siguen con `requiereImplementador`. El hallazgo sigue vigente.

## 1. Superficie afectada

| Elemento | Detalle |
|---|---|
| Endpoints | `GET /versiones/:id/adjuntos` (I), `GET /adjuntos/:id/url-descarga` (I), `PUT /versiones/:id/tiendas` (A+PLA001, se elimina), `POST /versiones/:id/promover` (A), `GET /versiones/:id/tiendas` (A, sin cambio) |
| Tablas (lectura) | `PlanogramaVersion`, `VersionTienda`, `Tienda`, `Adjunto` |
| Tablas (escritura) | `VersionTienda`, `PlanogramaVersion`, auditoría de asignaciones (`registrarEdicion`) en promover; `AccesoFueraDeTienda` (registro del filtro, migración 019 **sin aplicar**) |
| Externo | Azure Blob: firma SAS de lectura (`blobStorage.generarUrlDescarga`), 5 min (`MINUTOS_VIGENCIA_DESCARGA`) |
| Roles | Regla A (PLA001–PLA008, sin cambio, 0 consultas extra); solo regla I (PLA009/PLA010) — sujeto del control |
| Tiendas | `req.usuario.tiendas[].cod_tienda` (CAO) contra `Tienda.codigo` de las filas `VersionTienda` vigentes (activas y en versión montable) |

## 2. Controles requeridos

| # | Control | Sev. | Dónde | Verificación |
|---|---|---|---|---|
| C-01 | **Regla de estado siempre** para solo regla I: versión fuera de `ESTADOS_MONTABLES` (borrador, en_desarrollo, archivado) → 404, en `observar` y en `bloquear`, **sin** registrar y **antes** de `adjuntoRepo.listarPorVersion` / `blobStorage.generarUrlDescarga`. Usar `esMontable` de `asignacion.entity.js` (no una lista nueva) | **Bloqueante** | `domain/adjunto/adjunto.usecases.js` (`exigirVersionVisible`) | `test/domain/adjunto.test.js`: por cada estado no montable × modo (`observar`, `bloquear`), espía en `listarPorVersion`, `generarUrlDescarga` y `filtro.registrar` → 0 llamadas; error `status 404` |
| C-02 | **Decisión de analista solo por `esAnalista(acceso.usuario)`** y como primer paso (0 consultas extra para A). Nunca por perfil (`PERFILES`), ni por `requiereImplementador` | **Bloqueante** | `exigirVersionVisible` | Prueba: usuario con PLA001–PLA007 + PLA009 (A incompleta) sobre borrador → 404; usuario A completo sobre borrador → 200 y `listarCodigosTiendasVigentes` no llamado |
| C-03 | **Falla cerrada**: `acceso` ausente, `acceso.usuario` ausente, `usuario.tiendas` ausente/no arreglo, `filtro.modo` distinto de `'observar'` exacto (`'Observar'`, `undefined`, `''`) → se comporta como `bloquear`. Los dos casos de uso deben exigir `acceso` (sin valor por defecto que lo convierta en analista) | **Bloqueante** | `adjunto.usecases.js`, `domain/compartido/accesoTienda.js` | Pruebas de `adjunto.test.js` llamando sin `acceso` y con `acceso = { usuario: soloI }` sin `filtro` sobre versión publicada ajena → 404 |
| C-04 | **Tienda tomada de la BD**, nunca de query/body/headers: `listarCodigosTiendasVigentes(versionId)` con join `VersionTienda ⋈ PlanogramaVersion (estado IN montables) ⋈ Tienda (estado='activo')`, `where` parametrizado (sin `raw`). En url-descarga el `versionId` sale de `adjunto.versionId` (fila), no de la URL | **Bloqueante** | `infrastructure/repositories/version.repository.js` | Revisión de diff (sin `knex.raw` concatenado); prueba de dominio que el `versionId` pasado al repo es `adjunto.versionId` |
| C-05 | **404 indistinguible**: mismo `status`, `code` (`NOT_FOUND`), `message` y sin `details` entre (a) inexistente, (b) no montable, (c) ajena en `bloquear`. En listar: `Versión {id} no encontrada`; en url-descarga: `Adjunto {id} no encontrado` (nunca "Versión X…" que revelaría el `versionId` del adjunto) | **Bloqueante** | `adjunto.usecases.js` (misma fábrica `errorNotFound`) | `assert.deepStrictEqual` de `{status, code, message, details}` entre los tres casos, para cada endpoint |
| C-06 | **Una sola implementación** del filtro: `exigirTiendaDelUsuario` delega en `exigirAlgunaTiendaDelUsuario(acceso, [codigo], crearError)`. La lista vacía (versión montada en ninguna tienda activa) **no** concede acceso (`[].some` → false) y en `bloquear` da 404 | **Bloqueante** | `domain/compartido/accesoTienda.js`, `permisos.js` (`puedeOperarAlgunaTienda`) | Las pruebas existentes de SIP-05/06/07 (`accesoTienda.test.js`, `filtroTienda.test.js`, `evidenciaFiltroTienda.test.js`, `implementacionUsecases.test.js`) pasan **sin modificarse**; nueva prueba: lista vacía + `bloquear` → throw; lista no arreglo (`null`) → throw |
| C-07 | **Registro del evento sin datos de más**: `codTiendaPedida` = primer código normalizado ascendente o `''`; nunca nombre, correo, ids de versión/adjunto en texto libre, ni el objeto usuario. El `registrar` lanzado no rompe la petición (ya lo hace el `try/catch`; no duplicarlo) | Importante | `eventoFueraDeTienda` / `exigirAlgunaTiendaDelUsuario` | Prueba: `registrar` que lanza → en `observar` sigue 200; claves del evento = exactamente `{numeroEmpleado, codTiendaPedida, tiendasUsuario, metodo, ruta, modo}` |
| C-08 | **Ruta plantilla correcta en el contexto**: `accesoTiendaDe(req)` en `listar` y `urlDescarga` produce `/api/v1/versiones/:id/adjuntos` y `/api/v1/adjuntos/:id/url-descarga` (no la URL real con ids) | Importante | `application/adjuntos/adjuntos.controller.js` | `test/http/filtroTienda.test.js`: con un `registrar` espía, la `ruta` del evento no contiene dígitos del id pedido |
| C-09 | **Orden de validación en url-descarga**: 400 de `modo` → 404. La validación de `modo` sigue en el controller con `MODOS_DESCARGA` (lista permitida) | Menor | `adjuntos.controller.js` | `modo=evil` sobre adjunto de borrador con solo I → 400 (no filtra existencia: la respuesta no depende del recurso) |
| C-10 | **Eliminación completa del PUT** `/versiones/:id/tiendas`: ruta, `reemplazarTiendas` del controller, `schemaTiendas`, `reemplazarTiendasVersion` (dominio), `reemplazarTiendas` (contrato de repo e implementación), front (`useTiendasVersion`, `versionesService.reemplazarTiendas`/`obtenerTiendas`) y Postman. Respuesta 404 del manejador de rutas inexistentes (no 403/405) **para cualquier usuario**, también el analista | **Bloqueante** | `versiones.routes.js:49-50`, controller, dominio, repo, front | `matrizPermisos.test.js`: quitar la fila de prohibidas y agregar `analista PUT /versiones/1/tiendas → 404` y `soloPLA009 → 404`; `rutasProtegidas.test.js` verde; `grep -r "reemplazarTiendas" back/src front/src` vacío |
| C-11 | **Ningún otro camino escribe `VersionTienda` sobre versiones no montables** salvo `crearConClon` (fila dueña de la especial en borrador). Verificado en el código base: módulo 15 usa `validarVersionMontable` (`asignacion.entity.js:78`); `promoverAPiloto`/`promoverAPublicado` dejan la versión montable en la misma transacción; `pruebas.repository.js` solo con `PRUEBAS_HABILITADAS`. La fila de `crearConClon` queda inerte para adjuntos gracias a C-01 | Importante | — (verificación) | Revisión del diff: ninguna escritura nueva en `TABLA_VERSION_TIENDA` |
| C-12 | **Promover a piloto: tiendas inexistentes o inactivas → 422** antes de abrir la transacción, sin escritura parcial; `details: { tiendaIds: [...] }` solo ids (ordenados, sin duplicados), sin nombres/códigos. Dentro de la transacción `tiendasValidas` agrega `.where('estado','activo')` (defensa ante desactivación concurrente) | **Bloqueante** | `domain/version/version.usecases.js` (`promoverVersion` + `tiendasNoActivas` en `version.entity.js`), `version.repository.js:569` | `test/domain/version.test.js`: repo falso con tienda inactiva → 422, `promoverAPiloto` **no** llamado; tienda inexistente → 422; ids duplicados válidos → pasa una vez |
| C-13 | **Joi de `tiendaIds` en promover**: agregar `.unique()` y un `.max()` razonable (p. ej. 500). Hoy no hay tope: un arreglo de >2100 ids hace fallar el `whereIn` de SQL Server (límite de parámetros de `tedious`) con un 500, y la nueva `buscarEstadoTiendas(ids)` hereda el problema | Menor | `versiones.controller.js:51` (`schemaPromover`) | Prueba de esquema: 3000 ids → 400; `[5,5]` → 400 o deduplicado según se decida (documentarlo en el contrato) |
| C-14 | **Especial promovida a piloto solo con su tienda dueña** (DT-96, ver §4): si `version.versionBaseId !== null`, `tiendaIds` deduplicado debe ser exactamente `[tiendaDueña]`; si no → 422 `UNPROCESSABLE` "La versión {id} es especial de otra tienda" (mismo texto que `validarVersionMontable`). La dueña se resuelve **antes** de la transacción con la misma lógica de `tiendasDeEspeciales` (`asignacion.repository.js:26`) — exponerla, no duplicarla; si no se puede resolver → 422 | Importante (recomendado dentro de SIP-08) | `version.usecases.js` (`promoverVersion`), contrato de repo | `version.test.js`: especial de tienda 3 promovida con `[4]` → 422 y `promoverAPiloto` no llamado; con `[3,4]` → 422; con `[3]` → pasa |
| C-15 | **Proyección de salida para la regla I** en `GET /versiones/:id/adjuntos`: hoy `mapAdjunto` (`adjunto.repository.js:12`) devuelve `blobContainer`, `blobPath`, `blobUrl` (cuenta de almacenamiento, contenedor y estructura de rutas) y `subidoPor` (número de empleado del analista) a usuarios de tienda. El front de tienda no usa `blobUrl`/`blobContainer`; `blobPath` solo lo usa el flujo de subida (analista). El hallazgo lo lista en la traza (paso 3) | Menor (fuera del acuerdo; registrar como deuda si no se hace) | `adjunto.usecases.js` o controller: proyección sin campos de blob para no analistas | Prueba: lista para solo I sin claves `blobContainer`, `blobPath`, `blobUrl` |
| C-16 | **Documentación de permisos** (`SEGURIDAD_PERMISOS.md` §4 fila `versiones` y `adjuntos`): quitar `PUT /:id/tiendas → A + PLA001`; anotar que `GET /:id/adjuntos` y `GET /adjuntos/:id/url-descarga` son I + estado montable + filtro por tienda; quitar de `DESPLIEGUE_AZURE.md` la condición de DT-89 | Importante | docs (commit separado) | Revisión del commit de docs |

## 3. Pruebas de abuso

Dominio (`test/domain/adjunto.test.js`, repos falsos; versión 10 publicada montada en tienda `0005`; versión 11 borrador;
adjunto 301 de la versión 11; adjunto 302 de la versión 10):

| # | Escenario | Esperado |
|---|---|---|
| AB-01 | Solo I con tienda `0005`, `GET /versiones/11/adjuntos` (borrador), modo `observar` | 404 `Versión 11 no encontrada`; sin registro; `listarPorVersion` no llamado |
| AB-02 | Ídem con `en_desarrollo` y `archivado`, en ambos modos | 404, sin registro |
| AB-03 | Solo I, `GET /adjuntos/301/url-descarga` (adjunto de borrador), modo `observar` | 404 `Adjunto 301 no encontrado`; `generarUrlDescarga` no llamado |
| AB-04 | Solo I con tienda `0009`, `GET /versiones/10/adjuntos` (publicada de `0005`), `bloquear` | 404 idéntico a versión inexistente (`deepStrictEqual`); 1 registro con `codTiendaPedida: '0005'` |
| AB-05 | Ídem en `observar` | 200 + 1 registro |
| AB-06 | Solo I con tienda `0009`, `GET /adjuntos/302/url-descarga`, `bloquear` | 404 `Adjunto 302 no encontrado`; sin SAS |
| AB-07 | Solo I con tienda `0005` (con y sin ceros a la izquierda en `cod_tienda`, p. ej. `'5'`) sobre versión 10 | 200 (normalización de `normalizarCodigoCentro`) |
| AB-08 | Versión 10 piloto montada solo en tienda `0005` **inactiva**; usuario con `0005` | `bloquear` → 404; `observar` → 200 + registro (decisión P2 del usuario) |
| AB-09 | Versión 10 archivada que conserva filas `VersionTienda` de `0005` (residuo, DT-95); usuario con `0005` | 404 por estado (C-01), sin registro |
| AB-10 | Especial en borrador (fila dueña de `crearConClon`) de `0005`; usuario con `0005` | 404 por estado |
| AB-11 | Usuario sin `tiendas` (undefined) o `tiendas: [{ cod_tienda: '' }]`, versión publicada, `bloquear` | 404 |
| AB-12 | `acceso.filtro.modo = 'OBSERVAR'` o `undefined`, versión ajena | 404 (falla cerrada) |
| AB-13 | Analista completo sobre borrador | 200; `listarCodigosTiendasVigentes` no llamado; sin registro |
| AB-14 | Usuario con PLA001–PLA007 + PLA009 (A incompleta) sobre borrador | 404 |
| AB-15 | Adjunto inexistente 999 vs adjunto 301 de borrador (solo I) | Respuestas idénticas |

HTTP (`test/http/matrizPermisos.test.js`, `filtroTienda.test.js`):

| # | Escenario | Esperado |
|---|---|---|
| AB-16 | Analista `PUT /versiones/1/tiendas` con body válido | 404 de ruta inexistente (no 403, no 405, no 200) |
| AB-17 | Solo PLA009 `PUT /versiones/1/tiendas` | 404 |
| AB-18 | Solo PLA009 `GET /versiones/1/tiendas` | 403 (sigue siendo A) |
| AB-19 | Sin token sobre los dos GET de adjuntos | 401 antes de BD |

Promover (`test/domain/version.test.js`):

| # | Escenario | Esperado |
|---|---|---|
| AB-20 | `en_desarrollo` → piloto con `tiendaIds: [3, 99]` (99 inexistente) | 422 `details.tiendaIds: [99]`; `promoverAPiloto` no llamado |
| AB-21 | Con `[3, 7]` (7 inactiva) | 422 `details.tiendaIds: [7]`; sin nombres en `details` |
| AB-22 | Con `[3, 3]` (activa) | pasa; una sola fila (o 400 si se adopta `.unique()`, C-13) |
| AB-23 | Versión `borrador` → piloto con tiendas inactivas | 422 de **transición** (el orden 400 → 404 → 422 transición → 422 tiendas se respeta; no se consulta `buscarEstadoTiendas`) |
| AB-24 | Especial de tienda 3 → piloto con `[4]` / `[3, 4]` (C-14) | 422; sin escritura |
| AB-25 | Piloto → publicado (sin `tiendaIds`) | sin cambio; `buscarEstadoTiendas` no llamado |

Postman: quitar las 5 peticiones del PUT y reemplazar el setup "Quitar todas las tiendas del piloto" por
`POST /asignaciones/ediciones`; agregar 404 de regla I (borrador y otra tienda, este último con el ambiente en
`bloquear` o documentando que en `observar` da 200) y 422 de promover con tienda inexistente.

## 4. Verificación de DT-96 — **es real**

**Pregunta**: ¿el back valida que una versión especial se promueva a piloto solo con su tienda dueña? **No.**

- `schemaPromover` (`versiones.controller.js:49-54`) solo valida enteros positivos, mínimo 1.
- `promoverVersion` (`version.usecases.js:258-268`) valida la transición y llama a `promoverAPiloto` con
  `datos.tiendaIds` tal cual; no mira `version.versionBaseId`.
- `promoverAPiloto` (`version.repository.js:540-609`): para especiales salta el archivado de la anterior, pero toma
  `tiendasValidas` = cualquier tienda existente (`:569`), **borra todas las filas `VersionTienda` de la versión**
  (`:586`, incluida la fila dueña que creó `crearConClon`) y hace `montar` en cada tienda pedida (`:594`), que
  **desmonta** la versión que esa tienda tenía del planograma (`asignacionTx.js:54`).
- El único freno está en el front (`front/src/domain/estructura/asignaciones.ts`, `resolverPromocion`), y solo si
  `tiendaEspecialId !== null`; si la dueña no se resolvió, el front tampoco bloquea.
- El módulo 15 sí lo impide para asignaciones (`validarVersionMontable`, `asignacion.entity.js:81`): la promoción es
  la única puerta sin la regla.

**Escenario concreto**: la especial `GON-12-0005` (dueña tienda id 3, en_desarrollo) se promueve con
`POST /versiones/88/promover { estadoDestino: 'piloto', tiendaIds: [4] }` (Postman, o una sesión con matriz
desactualizada). Resultado: la tienda 4 pierde su versión base del planograma y monta la especial de la 3; la fila
dueña de la 3 se borra; `tiendasDeEspeciales` (`asignacion.repository.js:26`, primera fila de `VersionTienda`)
pasa a considerar dueña a la tienda 4, así que desde ese momento el módulo 15 **bloquea** a la tienda 3 y **permite** a
la 4 — la propiedad se transfiere en silencio. Con `[3, 4]` la especial queda en dos tiendas y la "dueña" depende del
orden de lectura. Con SIP-08 el efecto se amplía: los implementadores de la tienda 4 verían los adjuntos de la especial
de la 3 (pasa C-01 y C-04 de forma legítima, porque la fila `VersionTienda` existe).

**Severidad**: Media en integridad (actor de confianza — regla A —, sin escalamiento de privilegios, pero deja datos de
asignación inconsistentes que otro módulo interpreta como propiedad). Recomiendo resolverla **en este cambio** (C-14):
toca la misma función que C-12, es una validación de dominio y una consulta. Si el coordinador la deja fuera, se
registra como DT-96 con este escenario.

## 5. Deuda detectada

| ID | Deuda | Sev. | Área |
|---|---|---|---|
| DT-89 | Se cierra con este cambio (C-01…C-08); quitar la condición de `DESPLIEGUE_AZURE.md` | — | back · docs |
| DT-94 | Coincido con el arquitecto: el registro no identifica versión/adjunto pedido | Baja | back |
| DT-95 | Coincido; añado que `promoverAPiloto` de especial (DT-96) también puede dejar filas en tiendas ajenas | Baja | back · datos |
| DT-96 | **Confirmada** (§4). Se cierra si se implementa C-14; si no, queda abierta con severidad **Media** | Media | back |
| Nueva (sugerida DT-97) | `GET /versiones/:id/adjuntos` devuelve a la regla I `blobContainer`, `blobPath`, `blobUrl` y `subidoPor` (C-15), si no se resuelve aquí | Baja | back |
| Nueva (sugerida DT-98) | `promoverVersion`/`archivarVersion` validan el estado **fuera** de la transacción (`version.usecases.js:258-262`) y `promoverAPiloto` no lo revalida dentro: dos analistas promoviendo la misma versión a la vez ejecutan dos veces el desmontaje/montaje y la auditoría (misma familia que DT-20). Mitigación: `where('estado', ESTADOS.EN_DESARROLLO)` en el `update` de `:587` y abortar si afecta 0 filas | Baja | back |
| Nueva (sugerida DT-99) | `schemaPromover` sin `.max()` ni `.unique()` (C-13), si no se resuelve aquí | Baja | back |

Nota operativa: la migración 019 (`AccesoFueraDeTienda`) sigue sin aplicar en DEV/PROD; con `observar` el registro de
los accesos a adjuntos depende de ella igual que SIP-05/06/07. El paso a `bloquear` en PROD ya no queda condicionado a
SIP-08 una vez publicado este cambio.
