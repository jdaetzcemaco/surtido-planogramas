# PLAN — SIP-08: adjuntos para la regla I solo en versiones publicadas/piloto de sus tiendas

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Rama `seg/sip-08-adjuntos` (base `c4b401b`, depende de `seg/sip-05-06-07-filtro-tienda`). Tamaño L, sin UX.

## Objetivo

Un usuario sin regla A (solo PLA009/PLA010) deja de poder listar adjuntos y firmar URL SAS de versiones en
borrador, en desarrollo o archivadas, y de versiones que no están montadas en alguna de sus tiendas (según
`FILTRO_TIENDA`). Además se elimina `PUT /versiones/:id/tiendas` (sin consumidor; asignaba tiendas a versiones no
montables) y promover a piloto rechaza con 422 tiendas inactivas/inexistentes y especiales enviadas a tiendas que no
son su dueña (DT-96). Cierra DT-89 y DT-96.

## Decisiones

| Decisión | Razón |
|---|---|
| La regla se aplica en el caso de uso (`exigirVersionVisible` en `adjunto.usecases.js`), no en un guard de ruta | El guard no conoce estado ni tiendas sin consultar BD; mismo patrón que SIP-05/06/07 |
| Regla A se decide **solo** con `esAnalista(acceso?.usuario)` y es el primer paso (0 consultas extra) | C-02: nunca por perfil ni por `requiereImplementador` |
| Regla de estado (`esMontable`) **siempre**, en cualquier modo de `FILTRO_TIENDA`, sin registro | Acuerdo de etapa 0; el registro sirve para calibrar `bloquear` y la regla de estado no tiene modo observar |
| Regla de tienda: `exigirAlgunaTiendaDelUsuario` (nuevo) sobre los códigos de las tiendas **activas** con fila `VersionTienda` de la versión, solo si está en piloto/publicado | "Asignación vigente" = lo que ve Mi tienda. Lista vacía no concede acceso |
| `exigirTiendaDelUsuario` pasa a delegar en `exigirAlgunaTiendaDelUsuario(acceso, [codigo], crearError)` | C-06: una sola implementación del filtro; las pruebas de SIP-05/06/07 no se modifican |
| `codTiendaPedida` del evento = primer código normalizado no vacío en orden ascendente, o `''` | Determinista y sin datos personales (C-07). DT-94 queda para identificar versión/adjunto |
| 404 indistinguible: listar usa `Versión {id} no encontrada`; url-descarga usa `Adjunto {id} no encontrado` (nunca el id de la versión) | C-05 |
| En url-descarga el `versionId` se toma de `adjunto.versionId` (fila de BD) | C-04 |
| `obtenerUrlDescarga` cambia de firma: `(adjuntoRepo, versionRepo, blobStorage, id, modo, acceso)` | Necesita la versión del adjunto; `versionRepo` ya existe en el controller |
| Se elimina por completo `PUT /versiones/:id/tiendas` (ruta, controller, schema, caso de uso, contrato e implementación de repo, front y Postman). `GET /versiones/:id/tiendas` se **mantiene** (regla A) | Acuerdo con el usuario; el GET lo usa Postman y `validarPublicable` usa `listarTiendas` |
| Promover a piloto: orden 400 → 404 versión → 422 transición → 422 tiendas inactivas/inexistentes → 422 especial de otra tienda → transacción | Las validaciones de negocio van en dominio, antes de escribir (sin escritura parcial) |
| La transacción de `promoverAPiloto` agrega `.where('estado', 'activo')` a `tiendasValidas` | Defensa ante una tienda desactivada entre validación y escritura (ventana de ms aceptada: se omite, como hoy con inexistentes) |
| **DT-96 se corrige aquí (C-14)**: especial a piloto exige `tiendaIds` = exactamente `[tiendaDueña]`; si la dueña no se resuelve → 422 | Decisión del usuario; misma función que la validación 422 de tiendas |
| La dueña se resuelve con la lógica existente `tiendasDeEspeciales` movida a un módulo compartido de infraestructura `tiendasEspeciales.js` | Reutilizar sin duplicar; `asignacion.repository` ya importa de `version.repository`, así que importar en sentido contrario sería circular |
| `schemaPromover.tiendaIds` agrega `.unique()` (duplicados → 400) y `.max(500)` (C-13) | Evita el 500 del `whereIn` de SQL Server con >2100 parámetros; el front nunca envía duplicados (`tiendasConVersion` sale de claves únicas) |
| C-15 (no exponer `blobContainer`/`blobPath`/`blobUrl`/`subidoPor` a la regla I) **queda fuera** y se registra como DT-97 | Fuera del acuerdo; cambia la forma de respuesta del listado y requiere revisar `ArchivosVersionModal` |
| DT-98 (promover sin revalidar estado dentro de la transacción) queda fuera y se registra | Misma familia que DT-20; no lo pide SIP-08 |
| Las filas `VersionTienda` residuales en versiones no montables no se limpian (DT-95) | Quedan inertes: la regla de estado se evalúa siempre y la consulta filtra por estado |
| Postman: los 404 de regla I van en una subcarpeta nueva al final de `16 - Implementación` | No existe carpeta de adjuntos; `16` ya crea una piloto en tienda fixture y una borrador sin asignar |
| Sin migración | Solo lecturas nuevas sobre PK existentes |

## Fuera de alcance

- Acciones de analista sobre adjuntos (subir, reemplazar, borrar): ya regla A, sin cambio.
- Proyección de campos de blob para la regla I (C-15 → DT-97).
- Revalidación de estado dentro de la transacción de promover (DT-98).
- Limpieza de filas `VersionTienda` residuales (DT-95); revocar URL SAS ya emitidas (vencen a los `MINUTOS_VIGENCIA_DESCARGA`).
- Identificar versión/adjunto en `AccesoFueraDeTienda` (DT-94).
- SIP-13 y hardening; integrar/publicar (en cola detrás de SIP-05/06/07; CAO caído hasta 2026-12-07).
- Cambios de pantalla: ninguno.

## Contratos

Sin endpoints nuevos. Guards de ruta sin cambio (403 antes de BD).

**`GET /api/v1/versiones/:id/adjuntos`** — permiso I (sin cambio).
- Regla A: igual que hoy.
- Solo regla I: 200 solo si la versión está en `piloto`/`publicado` **y** (montada en alguna tienda activa del usuario
  **o** `FILTRO_TIENDA=observar`, en cuyo caso se registra).
- Rechazo (inexistente · no montable · ajena con `bloquear` · `acceso`/usuario/tiendas ausentes):
  `404 { error: { code: 'NOT_FOUND', message: 'Versión {id} no encontrada' } }` (sin `details`).
- 200 sin cambios de forma.

**`GET /api/v1/adjuntos/:id/url-descarga?modo=inline|attachment`** — permiso I (sin cambio).
- Orden: 400 (`modo` inválido, controller) → 404.
- Mismas reglas sobre la versión del adjunto (`adjunto.versionId`). Rechazo:
  `404 { error: { code: 'NOT_FOUND', message: 'Adjunto {id} no encontrado' } }`; **no** se llama a `generarUrlDescarga`.

**`PUT /api/v1/versiones/:id/tiendas`** — **eliminado**. Responde el 404 del manejador de rutas inexistentes para
cualquier usuario (también analista). Contrato `Arquitectura/Contratos/02_versiones/PUT_versiones_tiendas.md` se marca
"Eliminado (SIP-08, 2026-12-02)" con remisión a `POST /asignaciones/ediciones`.

**`POST /api/v1/versiones/:id/promover`** — permiso A (sin cambio).
- `400 VALIDATION_ERROR`: además de lo actual, `tiendaIds` con duplicados o con más de 500 elementos.
- Con `estadoDestino: 'piloto'`, después de validar la transición:
  - `422 { error: { code: 'UNPROCESSABLE', message: 'Hay tiendas inactivas en la selección', details: { tiendaIds: [ids inactivos o inexistentes, ascendente, sin duplicados] } } }`.
  - Versión especial (`versionBaseId !== null`) cuyo `tiendaIds` no es exactamente `[tiendaDueña]`, o sin dueña
    resoluble: `422 { error: { code: 'UNPROCESSABLE', message: 'La versión {id} es especial de otra tienda' } }`.
  - En ambos 422 no se escribe nada.
- La regla 4 del contrato ("Los ids que no existen se ignoran") se reemplaza por el 422.

**`GET /api/v1/versiones/:id/tiendas`** — sin cambio (regla A).

**Front (tipos)**: se eliminan `versionesService.obtenerTiendas`, `versionesService.reemplazarTiendas`, el hook
`useTiendasVersion` y la interfaz `TiendasDeVersion` (`front/src/types/version.ts:66`). Sin otros cambios de tipos.

## Datos

Sin cambios de BD. Siguiente migración disponible: `020` (la `019_acceso_fuera_de_tienda` sigue sin aplicar en
DEV/PROD; con `observar` el registro de accesos a adjuntos depende de ella igual que SIP-05/06/07).

Consultas nuevas (todas parametrizadas con el query builder, sin `knex.raw`):
- `listarCodigosTiendasVigentes(versionId)`: `VersionTienda ⋈ PlanogramaVersion ⋈ Tienda`, `VersionTienda.planograma_version_id = ?`,
  `PlanogramaVersion.estado IN (ESTADOS_MONTABLES)`, `Tienda.estado = 'activo'`, `pluck('Tienda.codigo')`. Usa la PK de `VersionTienda`.
- `buscarEstadoTiendas(ids)`: `Tienda whereIn('id', ids)` → `{ id, estado }`.
- `buscarTiendaDuenaEspecial({ id, codigo })`: lógica actual de `tiendasDeEspeciales`.

Consulta de diagnóstico (solo lectura) que David corre en DEV (OTB) al publicar, con su confirmación; en PROD solo si
lo pide: `SELECT v.estado, COUNT(*) FROM VersionTienda vt JOIN PlanogramaVersion v ON v.id = vt.planograma_version_id WHERE v.estado NOT IN ('piloto','publicado') GROUP BY v.estado`.

## Seguridad (controles obligatorios)

| # | Control | Dónde | Cómo se prueba |
|---|---|---|---|
| C-01 | Solo regla I + versión no montable (`borrador`, `en_desarrollo`, `archivado`) → 404 en cualquier modo, sin registro, sin `listarPorVersion` ni `generarUrlDescarga`. Usar `esMontable` de `domain/asignacion/asignacion.entity.js` | `adjunto.usecases.js` (`exigirVersionVisible`) | T4: estado × modo con espías (AB-01..03, AB-09, AB-10) |
| C-02 | Analista decidido solo por `esAnalista` y primero; 0 consultas extra | `exigirVersionVisible` | T4: A completo sobre borrador → 200 y `listarCodigosTiendasVigentes` no llamado; PLA001–PLA007 + PLA009 → 404 (AB-13, AB-14) |
| C-03 | Falla cerrada: sin `acceso`, sin `usuario`, `tiendas` no arreglo, `modo` ≠ `'observar'` exacto → bloquear. Sin valor por defecto de `acceso` | `adjunto.usecases.js`, `domain/compartido/accesoTienda.js` | T2, T4 (AB-11, AB-12) |
| C-04 | Tienda de la BD, nunca de la petición; `versionId` de url-descarga = `adjunto.versionId`; consultas sin `raw` | `version.repository.js` (infra), `adjunto.usecases.js` | T4 verifica el argumento pasado al repo; revisión de diff |
| C-05 | 404 idéntico (`status`, `code`, `message`, sin `details`) entre inexistente, no montable y ajena en `bloquear` | `adjunto.usecases.js` | T4: `deepStrictEqual` por endpoint (AB-04, AB-06, AB-15) |
| C-06 | `exigirTiendaDelUsuario` delega en `exigirAlgunaTiendaDelUsuario`; lista vacía o no arreglo no concede | `domain/compartido/accesoTienda.js`, `permisos.js` | T1/T2 nuevas; pruebas existentes de SIP-05/06/07 pasan **sin modificarse** |
| C-07 | Evento con claves exactas `{numeroEmpleado, codTiendaPedida, tiendasUsuario, metodo, ruta, modo}`; `registrar` que lanza no rompe | `accesoTienda.js` | T2 |
| C-08 | Ruta plantilla en el evento: `/api/v1/versiones/:id/adjuntos` y `/api/v1/adjuntos/:id/url-descarga` | `adjuntos.controller.js` (`accesoTiendaDe(req)`) | T6 (`test/http/filtroTienda.test.js`) |
| C-09 | 400 de `modo` antes del 404 | `adjuntos.controller.js` (sin cambio de orden) | T6: `modo=evil` sobre adjunto de borrador con regla I → 400 |
| C-10 | PUT eliminado: 404 de ruta inexistente para analista y regla I; `grep -rn "reemplazarTiendas" back/src front/src` vacío | rutas, controller, dominio, repo, front | T7, T8 |
| C-11 | Ninguna escritura nueva en `VersionTienda`; solo `crearConClon` escribe sobre no montable (excepción documentada) | — | Revisión del diff |
| C-12 | Promover a piloto: tiendas inactivas/inexistentes → 422 antes de la transacción; `details` solo ids ordenados sin duplicados; `.where('estado','activo')` dentro de la transacción | `version.usecases.js`, `version.entity.js`, `version.repository.js` (infra) | T5 (AB-20..AB-23, AB-25) |
| C-13 | `schemaPromover.tiendaIds` con `.unique()` y `.max(500)` | `versiones.controller.js` | T7: 501 ids → 400; `[5,5]` → 400 |
| C-14 | Especial a piloto solo con su tienda dueña; dueña no resoluble → 422 | `version.usecases.js`, `version.entity.js`, `tiendasEspeciales.js` | T5 (AB-24) |
| C-16 | `SEGURIDAD_PERMISOS.md`, contratos y deuda actualizados | docs (commit separado) | T10 |

## UX (resumen para implementar)

Sin cambios de UI. El 422 de promover se muestra con el toast de error existente de `front/src/hooks/useVersiones.ts`
(`mensajeDeError`), con el texto "Hay tiendas inactivas en la selección" o "La versión {id} es especial de otra tienda".

## Tareas

### T1 — `puedeOperarAlgunaTienda` en permisos
- **Archivos**: modificar `back/src/domain/compartido/permisos.js` · modificar `back/test/domain/permisos.test.js`
- **Qué hacer**: agregar y exportar
  `function puedeOperarAlgunaTienda(usuario, codigosTienda) → boolean`:
  `if (esAnalista(usuario)) return true; return Array.isArray(codigosTienda) && codigosTienda.some((c) => puedeOperarTienda(usuario, c));`
  Comentario JSDoc: falla cerrada, lista vacía → false.
- **Criterios de aceptación**:
  - [ ] Analista → true con `[]`, `null` o cualquier lista.
  - [ ] No analista: `[]` → false; `null`/`undefined`/string → false; `['0009','0005']` con usuario `0005` → true; `['5']` con usuario `'0005'` → true (normalización).
- **Pruebas**: `permisos.test.js` con los casos anteriores.
- **Depende de**: —

### T2 — `exigirAlgunaTiendaDelUsuario` y delegación de `exigirTiendaDelUsuario`
- **Archivos**: modificar `back/src/domain/compartido/accesoTienda.js` · modificar `back/test/domain/accesoTienda.test.js` (solo agregar casos)
- **Qué hacer**:
  - Helper privado `codigoParaEvento(codigos) → string`: `Array.isArray(codigos) ? codigos.map(normalizarCodigoCentro).filter((c) => c !== '').sort()[0] ?? '' : ''`.
  - `function exigirAlgunaTiendaDelUsuario(acceso, codigosTienda, crearError)`: si `!acceso?.usuario` → `throw crearError()`;
    si `puedeOperarAlgunaTienda(acceso.usuario, codigosTienda)` → return; si no, `try { acceso.filtro?.registrar?.(eventoFueraDeTienda(acceso, codigoParaEvento(codigosTienda))) } catch {}`
    y `if (acceso.filtro?.modo !== MODOS_FILTRO_TIENDA.OBSERVAR) throw crearError()`.
  - `exigirTiendaDelUsuario(acceso, codigoTienda, crearError)` queda como `return exigirAlgunaTiendaDelUsuario(acceso, [codigoTienda], crearError);` (sin lógica propia).
  - `eventoFueraDeTienda` sin cambios. Exportar `exigirAlgunaTiendaDelUsuario`.
- **Criterios de aceptación**:
  - [ ] Pruebas existentes de `accesoTienda.test.js`, `evidenciaFiltroTienda.test.js`, `implementacionUsecases.test.js`, `test/http/filtroTienda.test.js` pasan sin modificar ninguna línea existente.
  - [ ] Lista vacía + `bloquear` → throw y 1 registro con `codTiendaPedida: ''`; `null` → throw.
  - [ ] `['0007','0005']` ajenas → evento con `codTiendaPedida: '0005'`.
  - [ ] `registrar` que lanza en `observar` → no lanza; claves del evento exactamente `numeroEmpleado, codTiendaPedida, tiendasUsuario, metodo, ruta, modo`.
  - [ ] `modo: 'OBSERVAR'`, `undefined` o `''` → throw.
- **Pruebas**: `accesoTienda.test.js` (nuevo `describe('exigirAlgunaTiendaDelUsuario')`).
- **Depende de**: T1

### T3 — Repositorio de versiones: métodos nuevos, refuerzo en piloto y quitar `reemplazarTiendas`
- **Archivos**: crear `back/src/infrastructure/repositories/tiendasEspeciales.js` · modificar `back/src/infrastructure/repositories/asignacion.repository.js` · modificar `back/src/infrastructure/repositories/version.repository.js` · modificar `back/src/domain/version/version.repository.js` (contrato)
- **Qué hacer**:
  - `tiendasEspeciales.js`: mover **sin cambiar lógica** `tiendasDeEspeciales(especiales)` desde `asignacion.repository.js:26-43` (recibe `[{ id, codigo }]`, devuelve `Map<versionId, tiendaId>`; requiere `../db/connection`). `asignacion.repository.js` la importa de ahí y borra su copia.
  - `version.repository.js` (infra), agregar y exportar:
    - `async function listarCodigosTiendasVigentes(versionId) → Promise<string[]>` (consulta de "Datos"; importar `ESTADOS_MONTABLES` de `domain/asignacion/asignacion.entity` y `ESTADOS as ESTADOS_TIENDA` de `domain/tienda/tienda.entity`, usar `ESTADOS_TIENDA.ACTIVO`).
    - `async function buscarEstadoTiendas(ids) → Promise<{ id, estado }[]>` (`[]` si `ids` vacío).
    - `async function buscarTiendaDuenaEspecial({ id, codigo }) → Promise<number|null>` = `(await tiendasDeEspeciales([{ id, codigo }])).get(id) ?? null`.
  - En `promoverAPiloto` (`version.repository.js:569`): `trx(TABLA_TIENDA).whereIn('id', tiendaIds).where('estado', ESTADOS_TIENDA.ACTIVO)`.
  - Eliminar `reemplazarTiendas` (`:480-534`) y su export; quitar imports que queden sin uso (`esMontable` si aplica).
  - Contrato `domain/version/version.repository.js`: agregar los tres métodos con JSDoc; quitar `reemplazarTiendas`.
- **Criterios de aceptación**:
  - [ ] `node --check` y oxlint sin errores; ningún `knex.raw` nuevo.
  - [ ] `asignacion.repository.js` sigue exportando lo mismo y usa `tiendasDeEspeciales` del módulo nuevo (sin require circular).
  - [ ] `grep -n "reemplazarTiendas" back/src` sin resultados en repositorios.
- **Pruebas**: cubiertas por las pruebas de dominio (T4, T5) con repos falsos y por `npm test` completo (carga de módulos). Sin prueba de BD.
- **Depende de**: —

### T4 — Casos de uso de adjuntos con regla de versión visible
- **Archivos**: modificar `back/src/domain/adjunto/adjunto.usecases.js` · modificar `back/test/domain/adjunto.test.js`
- **Qué hacer**:
  - Importar `esAnalista` (`../compartido/permisos`), `esMontable` (`../asignacion/asignacion.entity`), `exigirAlgunaTiendaDelUsuario` (`../compartido/accesoTienda`).
  - Helper privado:
    ```js
    async function exigirVersionVisible(versionRepo, acceso, version, crearError) {
      if (esAnalista(acceso?.usuario)) return;
      if (!esMontable(version.estado)) throw crearError();
      const codigos = await versionRepo.listarCodigosTiendasVigentes(version.id);
      exigirAlgunaTiendaDelUsuario(acceso, codigos, crearError);
    }
    ```
  - `listarAdjuntos(adjuntoRepo, versionRepo, versionId, acceso)`: `buscarVersionOFallar` → `exigirVersionVisible(..., () => errorNotFound(\`Versión ${versionId} no encontrada\`))` → `adjuntoRepo.listarPorVersion(versionId)`.
  - `obtenerUrlDescarga(adjuntoRepo, versionRepo, blobStorage, id, modo, acceso)`: `const crearError = () => errorNotFound(\`Adjunto ${id} no encontrado\`)`; `buscarAdjuntoOFallar`; si **no** `esAnalista(acceso?.usuario)`: `const version = await versionRepo.buscarPorId(adjunto.versionId); if (!version) throw crearError(); await exigirVersionVisible(versionRepo, acceso, version, crearError);` → `generarUrlDescarga` como hoy.
  - Actualizar JSDoc de ambas (parámetro `acceso`). Sin valor por defecto para `acceso`.
- **Criterios de aceptación**:
  - [ ] AB-01..AB-15 de `02_seguridad.md` §3 (ver casos abajo).
  - [ ] Regla A: `listarCodigosTiendasVigentes` y `versionRepo.buscarPorId` (en url-descarga) no se llaman.
  - [ ] Ningún rechazo llama a `listarPorVersion` ni a `generarUrlDescarga`.
- **Pruebas**: `adjunto.test.js`, nuevo `describe('adjunto.usecases (regla I, SIP-08)')` con repos falsos: versión 10 publicada con códigos `['0005']`, 11 borrador, 12 en_desarrollo, 13 archivado (códigos `['0005']` residuales), adjunto 301 → v11, 302 → v10; usuarios `soloI0005` (PLA009, tiendas `[{cod_tienda:'0005'}]`), `soloI0009`, `soloI5` (`cod_tienda:'5'`), `aIncompleta` (PLA001–PLA007 + PLA009, tienda `0005`), `analista` (PLA001–PLA010); `acceso = { usuario, filtro: { modo, registrar: espía }, contexto: { metodo:'GET', ruta:'/x' } }`. Casos:
  1. Estados 11/12/13 × `observar`/`bloquear` con `soloI0005` → 404, 0 registros, `listarPorVersion` 0 llamadas (AB-01, AB-02, AB-09).
  2. url-descarga 301 en `observar` → 404 `Adjunto 301 no encontrado`, `generarUrlDescarga` 0 (AB-03).
  3. `soloI0009` sobre v10 `bloquear` → error `deepStrictEqual` (en `{status, code, message, details}`) al de versión inexistente 999; 1 registro `codTiendaPedida:'0005'` (AB-04); en `observar` → lista + 1 registro (AB-05).
  4. url-descarga 302 con `soloI0009` `bloquear` → 404 `Adjunto 302 no encontrado`, sin SAS; igual a adjunto inexistente 999 y a 301 (AB-06, AB-15).
  5. `soloI0005` y `soloI5` sobre v10 → 200 sin registro (AB-07).
  6. v10 con códigos `[]` (tienda inactiva) y `soloI0005`: `bloquear` → 404; `observar` → 200 + registro (AB-08).
  7. Sin `acceso`; `acceso = { usuario: soloI0009 }` sin filtro; usuario sin `tiendas`; `modo:'OBSERVAR'` → 404 sobre v10 (AB-11, AB-12).
  8. `analista` sobre v11 → lista; `listarCodigosTiendasVigentes` 0 llamadas; 0 registros (AB-13). `aIncompleta` sobre v11 → 404 (AB-14).
  9. url-descarga 302 con `soloI0005`: `versionRepo.buscarPorId` recibe `10` (= `adjunto.versionId`) (C-04).
  Las pruebas existentes del archivo (autor) siguen pasando.
- **Depende de**: T2, T3

### T5 — Promover a piloto: tiendas activas y especial con su dueña (C-12, C-14)
- **Archivos**: modificar `back/src/domain/version/version.entity.js` · modificar `back/src/domain/version/version.usecases.js` · modificar `back/test/domain/version.test.js`
- **Qué hacer**:
  - `version.entity.js` (puras, exportadas):
    - `tiendasNoActivas(ids, filas) → number[]`: ids únicos de `ids` que no aparecen en `filas` con `estado === ESTADOS_TIENDA.ACTIVO`, orden ascendente (importar `ESTADOS as ESTADOS_TIENDA` de `../tienda/tienda.entity`).
    - `validarTiendasEspecial(version, tiendaIds, tiendaDuenaId)`: si `version.versionBaseId === null` → return; si `tiendaDuenaId === null` o los ids únicos de `tiendaIds` no son exactamente `[tiendaDuenaId]` → lanza 422 `UNPROCESSABLE` `La versión ${version.id} es especial de otra tienda` (usar el `errorUnprocessable` del archivo).
  - `version.usecases.js` → `promoverVersion`, dentro de `if (datos.estadoDestino === ESTADOS.PILOTO)` y **antes** de `promoverAPiloto`:
    ```js
    const filas = await versionRepo.buscarEstadoTiendas(datos.tiendaIds);
    const inactivas = tiendasNoActivas(datos.tiendaIds, filas);
    if (inactivas.length > 0) throw errorNoProcesable('Hay tiendas inactivas en la selección', { tiendaIds: inactivas });
    if (version.versionBaseId !== null) {
      const duena = await versionRepo.buscarTiendaDuenaEspecial({ id: version.id, codigo: version.codigo });
      validarTiendasEspecial(version, datos.tiendaIds, duena);
    }
    ```
    (`errorNoProcesable` está definido más abajo en el archivo como `function`: hoisting válido.)
  - Eliminar `reemplazarTiendasVersion` y su export.
- **Criterios de aceptación**:
  - [ ] AB-20: `[3, 99]` (99 inexistente) → 422 `details: { tiendaIds: [99] }`, `promoverAPiloto` 0 llamadas.
  - [ ] AB-21: `[3, 7]` (7 inactiva) → 422 `details.tiendaIds: [7]`; `details` solo con la clave `tiendaIds`.
  - [ ] AB-23: versión `borrador` → 422 de transición; `buscarEstadoTiendas` 0 llamadas.
  - [ ] AB-24: especial (`versionBaseId: 1`) con dueña 3: `[4]` → 422; `[3,4]` → 422; dueña `null` → 422; `[3]` → `promoverAPiloto` llamado.
  - [ ] AB-25: piloto → publicado: `buscarEstadoTiendas` y `buscarTiendaDuenaEspecial` 0 llamadas.
  - [ ] Línea base con `[3]` activa → `promoverAPiloto(id, [3], usuario, motivo)` como hoy; `buscarTiendaDuenaEspecial` 0 llamadas.
- **Pruebas**: `version.test.js`, nuevos `describe('version.entity — tiendas para piloto')` (`tiendasNoActivas` con duplicados, orden y vacío; `validarTiendasEspecial`) y `describe('promoverVersion — tiendas (SIP-08)')` con repo falso espía.
- **Depende de**: T3

### T6 — Controller de adjuntos pasa `acceso` y `versionRepo`
- **Archivos**: modificar `back/src/application/adjuntos/adjuntos.controller.js` · modificar `back/test/http/filtroTienda.test.js`
- **Qué hacer**:
  - Importar `const { accesoTiendaDe } = require('../compartido/accesoTienda');`.
  - `listar`: `usecases.listarAdjuntos(adjuntoRepo, versionRepo, versionId, accesoTiendaDe(req))`.
  - `urlDescarga`: mantener `parsearId` y validación de `modo` primero; luego `usecases.obtenerUrlDescarga(adjuntoRepo, versionRepo, blobStorage, id, modo, accesoTiendaDe(req))`.
  - `filtroTienda.test.js`: mocks nuevos con `reemplazarModulo` — `infrastructure/repositories/version.repository.js` (`buscarPorId` sobre `VERSIONES = { 34: publicado, 40: publicado, 41: borrador }`, `listarCodigosTiendasVigentes` con `{ 34: ['T001'], 40: ['T002'], 41: ['T001'] }`), `infrastructure/repositories/adjunto.repository.js` (`listarPorVersion: async () => []`, `buscarPorId` sobre `{ 50: v40, 51: v34, 52: v41 }` con `blobContainer`, `blobPath`, `tipoMime`, `nombreOriginal`), y `generarUrlDescarga` en el mock de `blobClient` que incrementa `contadores.sas` y devuelve `{ url: 'https://blob/sas', expiraEn: new Date() }`. Agregar `sas: 0` a `contadores` y sumarlo en la aserción "sin efectos".
  - Agregar a `RUTAS`:
    `['GET /versiones/:id/adjuntos', 'GET', '/versiones/40/adjuntos', '/versiones/34/adjuntos', 200, '/api/v1/versiones/:id/adjuntos']` y
    `['GET /adjuntos/:id/url-descarga', 'GET', '/adjuntos/50/url-descarga', '/adjuntos/51/url-descarga', 200, '/api/v1/adjuntos/:id/url-descarga']`.
  - Prueba nueva: usuario `tienda` sobre `/versiones/41/adjuntos` y `/adjuntos/52/url-descarga` en `observar` y en `bloquear` → 404, 0 eventos, `contadores.sas === 0`; `/adjuntos/52/url-descarga?modo=evil` → 400 (C-09).
- **Criterios de aceptación**:
  - [ ] Las pruebas existentes del archivo pasan con las dos rutas nuevas en `RUTAS` (bloquear ajena 404 + 1 evento; propia 200; observar 200 con `ruta` plantilla y `codTiendaPedida: 'T002'`; analista 200 sin eventos).
  - [ ] La `ruta` del evento no contiene `40` ni `50` (C-08).
- **Pruebas**: las descritas.
- **Depende de**: T4

### T7 — Eliminar `PUT /versiones/:id/tiendas` y endurecer `schemaPromover`
- **Archivos**: modificar `back/src/infrastructure/http/routes/versiones.routes.js` · modificar `back/src/application/versiones/versiones.controller.js` · modificar `back/test/http/matrizPermisos.test.js` · crear `back/test/application/versionesSchemas.test.js`
- **Qué hacer**:
  - Rutas: borrar las líneas 49-50 (comentario + `router.put('/:id/tiendas', …)`). `requierePermiso`/`PERMISOS` siguen en uso (líneas 18 y 35). `GET /:id/tiendas` se queda.
  - Controller: borrar `schemaTiendas`, el handler `reemplazarTiendas` y su export. `schemaPromover.tiendaIds`: `Joi.array().items(Joi.number().integer().positive()).min(1).max(500).unique()` (resto igual). Exportar `schemaPromover` en `module.exports` (para la prueba de esquema).
  - `matrizPermisos.test.js`: quitar `['PUT', '/versiones/1/tiendas']` de `PROHIBIDAS_TIENDA`; agregar en el bloque de verificaciones sueltas: `await verificar('analista', 'PUT', '/versiones/1/tiendas', 404);`, `await verificar('soloPLA009', 'PUT', '/versiones/1/tiendas', 404);`, `await verificar('soloPLA009', 'GET', '/versiones/1/tiendas', 403);` (AB-16..AB-18).
  - `versionesSchemas.test.js`: `schemaPromover.validate(...)`: piloto con 501 ids → error; con 500 → ok; `[5,5]` → error; `[5]` → ok; publicado sin `tiendaIds` → ok.
- **Criterios de aceptación**:
  - [ ] `PUT /api/v1/versiones/1/tiendas` → 404 de ruta inexistente para analista y regla I (no 403/405).
  - [ ] `rutasProtegidas.test.js` y `matrizPermisos.test.js` verdes; los GET de adjuntos siguen en `PASA_TIENDA` sin cambio.
  - [ ] `grep -rn "reemplazarTiendas\|schemaTiendas\|reemplazarTiendasVersion" back/src` vacío.
- **Pruebas**: las descritas.
- **Depende de**: T3, T5

### T8 — Front: quitar `useTiendasVersion` y servicios sin consumidor
- **Archivos**: modificar `front/src/hooks/useVersiones.ts` · modificar `front/src/services/versiones.service.ts` · modificar `front/src/types/version.ts`
- **Qué hacer**: borrar `useTiendasVersion` (`useVersiones.ts:201-233`), `obtenerTiendas` y `reemplazarTiendas` (`versiones.service.ts:42-46`), la interfaz `TiendasDeVersion` (`types/version.ts:66-69`) y los imports que queden sin uso (`TiendasDeVersion`, y `TiendaResumen` solo si `tsc -b`/oxlint lo marcan sin uso).
- **Criterios de aceptación**:
  - [ ] `grep -rn "reemplazarTiendas\|useTiendasVersion\|TiendasDeVersion\|obtenerTiendas" front/src` vacío.
  - [ ] `npx tsc -b`, `npm run lint` y `npm test` en `front/` verdes.
- **Pruebas**: no hay lógica nueva; la regresión es `tsc -b` (cualquier consumidor oculto rompe la compilación).
- **Depende de**: T7

### T9 — Postman
- **Archivos**: modificar `postman/planogramas-import.postman_collection.json` (único archivo editable de `postman/`). Seguir `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md`.
- **Qué hacer**:
  - Carpeta `versiones`: eliminar la subcarpeta "Reemplazar tiendas de version (PUT /versiones/:id/tiendas)" completa (~líneas 6367-6610, todas sus peticiones PUT).
  - Reemplazar el setup "200 - Quitar todas las tiendas del piloto (setup)" (~línea 3861) por "201 - Quitar la tienda del piloto vía asignaciones (setup)": `POST {{HOST}}/api/v1/asignaciones/ediciones`, body `{ "cambios": [{ "planogramaId": {{planogramaIdPilotoSinTiendas}}, "tiendaId": {{tiendaIdExistente}}, "versionId": null }], "motivo": "Setup: piloto sin tiendas" }`; tests: status 201 y `body.cambios === 1`. La prueba siguiente "422 - publicar una piloto sin tiendas" debe seguir pasando.
  - Subcarpeta de promover (junto a "400 - tiendaIds vacio para piloto", ~línea 5744), sobre la misma versión en desarrollo que usa ese request: "422 - tienda inexistente en tiendaIds" (`tiendaIds: [2147483647]`; espera 422, `error.code === 'UNPROCESSABLE'`, `error.details.tiendaIds` = `[2147483647]`) y "400 - tiendaIds con duplicados" (`[{{tiendaIdExistente}}, {{tiendaIdExistente}}]`). Verificar en el request siguiente que la versión sigue en `en_desarrollo` (o que la promoción válida posterior pasa).
  - Al final de `16 - Implementación`, subcarpeta "Adjuntos con regla I (GET /versiones/:id/adjuntos)" con token `{{TOKEN_CAO_SIN_REGLA_A}}` y pre-request que hace `pm.execution.skipRequest()` si está vacío (mismo patrón que la carpeta `tiendas`, ~línea 16760):
    - "404 - versión en borrador": `GET /versiones/{{versionIdImplementacionNoAsignada}}/adjuntos` → 404 `NOT_FOUND` en cualquier `FILTRO_TIENDA_ESPERADO`.
    - "404 - versión de otra tienda": `GET /versiones/{{versionIdImplementacion}}/adjuntos` → si `FILTRO_TIENDA_ESPERADO === 'bloquear'` 404 `NOT_FOUND`; si `'observar'` 200 arreglo.
    - "200 - analista lista adjuntos de una borrador" con el token normal sobre `versionIdImplementacionNoAsignada` (regla A sin cambio).
- **Criterios de aceptación**:
  - [ ] Ningún `"method": "PUT"` con URL `/versiones/.../tiendas` en la colección.
  - [ ] JSON válido (`node -e "JSON.parse(require('fs').readFileSync('postman/planogramas-import.postman_collection.json','utf8'))"`).
  - [ ] La carpeta `versiones` corre completa en DEV sin fallos nuevos.
- **Pruebas**: corrida manual de las carpetas `versiones` y `16 - Implementación`.
- **Depende de**: T5, T7

### T10 — Documentación (commit separado del código)
- **Archivos**: modificar `Arquitectura/ENDPOINTS.md` (líneas 38, 41, 212 y la de url-descarga) · `Arquitectura/Contratos/02_versiones/PUT_versiones_tiendas.md` · `Arquitectura/Contratos/02_versiones/POST_versiones_promover.md` · `Arquitectura/Contratos/13_adjuntos/GET_adjuntos_lista.md` · `Arquitectura/Contratos/13_adjuntos/GET_adjuntos_url_descarga.md` · `Arquitectura/CASOS_DE_USO.md` (CU-02-03, CU-02-05, CU-09-02, CU-09-05) · `Arquitectura/SEGURIDAD_PERMISOS.md` (§4 filas `adjuntos` y `versiones`) · `Arquitectura/ESTADO_MODULOS.md` (02 y 13) · `Arquitectura/DEUDA_TECNICA.md` · `Arquitectura/SEQ_CU-02_versiones_ciclo_vida.md` y `.mmd` (quitar el paso del PUT de tiendas; agregar los 422 de promover)
- **Qué hacer**:
  - ENDPOINTS: quitar la fila del PUT; promover con los dos 422 y el 400 de duplicados/máx. 500; adjuntos con "I + versión piloto/publicado + filtro por tienda".
  - Contratos: según la sección Contratos de este plan; PUT marcado "Eliminado (SIP-08, 2026-12-02)" con remisión a `POST /asignaciones/ediciones`.
  - CASOS_DE_USO: CU-09-02/05 actor "Analista / Implementador (restringido)"; CU-09-05 es URL SAS directa (no "a través del backend"); CU-02-05 sin endpoint propio (módulo 15).
  - SEGURIDAD_PERMISOS: quitar `PUT /:id/tiendas → A + PLA001`; anotar la regla de adjuntos.
  - DEUDA_TECNICA: cerrar DT-89 y DT-96 (DT-96 se registra y se cierra en el mismo cambio); registrar DT-94, DT-95, DT-97, DT-98 (ver "Riesgos"/deuda abajo). Documentar la excepción `crearConClon` (fila dueña en borrador).
- **Criterios de aceptación**:
  - [ ] Ninguna referencia viva a `PUT /versiones/{id}/tiendas` salvo el contrato marcado como eliminado.
  - [ ] DT-89 y DT-96 en estado "Cerrada (SIP-08)".
- **Pruebas**: revisión.
- **Depende de**: T1-T9

## Verificación final

- `cd back && npm test`
- `cd front && npm test && npx tsc -b && npm run lint`
- `grep -rn "reemplazarTiendas\|useTiendasVersion\|TiendasDeVersion" back/src front/src` → vacío
- Postman: carpetas `versiones` y `16 - Implementación` (con `TOKEN_CAO_SIN_REGLA_A` cargado para la subcarpeta de regla I)
- Prueba manual (DEV, cuando CAO vuelva): con usuario de tienda, Mi tienda → "Archivos" de una versión montada en su tienda abre y descarga; analista en Estructura promueve a piloto con una tienda desactivada → toast "Hay tiendas inactivas en la selección" y la versión sigue en desarrollo.

## Riesgos

- Mover `tiendasDeEspeciales` cambia el comportamiento de la matriz de asignaciones → se mueve sin tocar lógica; la matriz sigue cubierta por Postman `asignaciones`.
- Una piloto montada solo en tiendas inactivas deja de mostrar adjuntos a sus implementadores → decisión del usuario (coherente con Mi tienda).
- El mock de `version.repository` en `filtroTienda.test.js` puede afectar módulos que lo desestructuran al cargar (`asignacion.repository.js`) → solo leen referencias; si alguna prueba usa esas funciones, agregar el stub correspondiente.
- Postman que dependía del PUT para dejar un piloto sin tiendas → reemplazado por `POST /asignaciones/ediciones` (T9).
- Con `observar` en PROD y migración 019 sin aplicar, los accesos a adjuntos no quedan registrados → aplicar 019 al publicar (ya anotado en `DESPLIEGUE_AZURE.md`).

## Deuda

| ID | Deuda | Sev. | Estado al cerrar |
|---|---|---|---|
| DT-89 | Adjuntos sin filtro por tienda/estado para la regla I | Media | Cerrada |
| DT-96 | Especial promovida a piloto en tienda que no es su dueña | Media | Cerrada (C-14) |
| DT-94 | `AccesoFueraDeTienda` no identifica versión/adjunto en accesos a adjuntos | Baja | Abierta |
| DT-95 | Filas `VersionTienda` residuales en versiones no montables (PUT antiguo, piloto archivada a mano); inflan `totalTiendas` y apariciones | Baja | Abierta |
| DT-97 | `GET /versiones/:id/adjuntos` expone `blobContainer`, `blobPath`, `blobUrl` y `subidoPor` a la regla I (C-15) | Baja | Abierta |
| DT-98 | `promoverVersion`/`archivarVersion` validan estado fuera de la transacción; doble promoción concurrente repite desmontaje y auditoría | Baja | Abierta |
