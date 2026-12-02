# PLAN — SIP-13: limpieza de pruebas solo de datos marcados y `NODE_ENV` obligatoria

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Rama `seg/sip-13-datos-prueba` · commit base `eef4fb5` · tamaño L · sin UX · sin cambios de front.
> Insumos: `00_solicitud.md`, `01_arquitectura.md`, `02_seguridad.md` (controles C1–C20, abusos A1–A17).

## Objetivo

`POST /pruebas/limpieza` deja de borrar cualquier planograma, tienda, producto o accesorio por id: solo
borra lo que **la misma corrida del mismo usuario** creó y quedó registrado en la tabla nueva
`DatoPrueba`; el resto vuelve en `ignorados`. `NODE_ENV` pasa a ser obligatoria (sin default): si falta
o es inválida la API entra en el modo degradado de SIP-05/06/07 y `/pruebas` nunca se monta.

## Decisiones

| Decisión | Razón |
|---|---|
| Tabla `DatoPrueba` (migración **020**) con una sola columna `clave` (id como texto o SKU) y `UNIQUE (tabla, clave)`, sin FK | Evita columnas nulas cruzadas; un registro pertenece como máximo a una corrida; la fila debe sobrevivir al borrado de la entidad |
| La corrida viaja por `contextoSolicitud` (middleware → contexto → repositorio), no por parámetros de los casos de uso | Es infraestructura de pruebas; pasarla explícita tocaría 6+ casos de uso. Mismo patrón que `tokenManager` de CATI. Se registra como deuda DT-100 |
| El registro se hace en el **repositorio**, dentro de la misma transacción del INSERT (`registrarSiHayCorrida(trx, …)`) | Atomicidad pedida: si falla la marca, la entidad no queda (C5) |
| Middleware `corridaPrueba` y `/pruebas` se montan juntos en un solo `if (pruebasMontables(env))` justo después de `router.use(autenticacion)` | C1: el header no se lee en ningún otro caso; el orden de `/pruebas` (prefijo) no afecta a otras rutas |
| `pruebasMontables` usa **lista permitida** `development|test`, `PRUEBAS_HABILITADAS=true` y `variablesInvalidas` vacío | Nunca `!== 'production'` (C1) |
| `NODE_ENV` se valida **exacta** (sin `trim` ni minúsculas): nueva `leerObligatoriaExacta` | C16: Express y librerías leen `process.env.NODE_ENV` crudo; `Production` debe ser inválido. Además la función pura evita que las pruebas dependan de `dotenv`/`.env` local |
| Corrida de otro usuario o inexistente → **404 `CORRIDA_NO_ENCONTRADA`** uniforme | No revela corridas ajenas (resuelve el "403 o 404" del acuerdo) |
| El dueño de la corrida sale de una sola función `duenoCorrida(usuario)` = `String(numeroEmpleado)` o `null`; nunca `usuarioActual` (cae a `'sistema'`) | C3: sin dueño compartido "sistema" |
| `POST /pruebas/fixtures` sin header → 400 `CORRIDA_PRUEBA_REQUERIDA` | Fixtures sin marca no se podrían limpiar nunca |
| Body de limpieza con `validarQueryEstricta` (rechaza claves desconocidas) | C13/A13: `validarConJoi` hace `stripUnknown` y no daría 400 |
| Defensa en profundidad (C8): `listarBlobs` y `eliminarDatos` vuelven a acotar las listas a lo registrado en `DatoPrueba` por `(corrida, creado_por)` antes de consultar | Si alguien llama el repositorio sin pasar por el dominio, no borra datos reales. Se implementa re-intersectando en memoria tras leer `DatoPrueba` con la misma conexión/`trx` (equivalente a `whereExists` y más simple) |
| Filas `DatoPrueba` borradas al limpiar: solo las de `(corrida, usuario)` cuya entidad **ya no existe** al final de la transacción (P1 resuelta, C9) | La corrida sigue limpiable si algo quedó (producto referenciado, id no pedido) |
| `crearDesdeCati` y `asegurarProducto` (fixtures) borran siempre, en el mismo `trx`, cualquier marca previa del SKU antes de registrar (C10) | El INSERT acaba de probar que el producto no existía: toda marca previa es huérfana; evita marcar un producto real y el 500 por `UX_DatoPrueba_clave` |
| Colisión 2627/2601 en `DatoPrueba` → 409 `CORRIDA_PRUEBA_CONFLICTO` (C17) | Sin mensaje de SQL Server en DEV |
| `tienda.crear` envuelve el INSERT en transacción y llama `obtenerDetalle(id)` **después** del commit | C5: `obtenerDetalle` usa `db` global; dentro de la transacción quedaría bloqueado |
| Postman: solo se exige `ignorados` vacío para `planogramaIds` y `tiendaIds` | P2: `skus`/`accesorioIds` pueden venir en `ignorados` si ya existían sin marca (DT-99) |
| `corridaId` se vacía solo si la limpieza responde 200 | Si la corrida se corta, la siguiente reutiliza el mismo UUID y la limpia (C20) |
| Cascada de una tienda marcada (evidencias, `VersionTienda`, `AsignacionAuditoria` aunque cuelguen de planogramas reales) se acepta y se documenta en el contrato | C19 |
| C18 (no borrar productos curados) se **pospone** como deuda DT-103 | Solo afecta DEV; el producto se re-crea desde CATI; implementarlo rompería la limpieza de fixtures con dimensiones editadas por la colección |
| Commits: uno de código (T1–T14) y otro de documentación (T15) | Convención del repo |

## Fuera de alcance

- Limpiar los datos de prueba antiguos sin marca de OTB (manual; DT-99).
- Excluir datos de prueba en `migrar:dev-a-prod` (DT-102); no empaquetar `pruebas.routes.js` en PROD (DT-101).
- No borrar productos curados (C18 → DT-103). Carrera de `asegurarExistencia` (preexistente, DT-104).
- Permiso CAO propio para `/pruebas` (DT-11 sigue abierta, regla A transitoria).
- Hardening H1–H8. Aplicar la migración 020 en DEV/PROD. Integrar o publicar (en cola tras SIP-05/06/07 y SIP-08).
- Front: sin cambios.

## Contratos

Se crea `Arquitectura/Contratos/99_pruebas/` (no existía contrato de `/pruebas`).

**Header `X-Corrida-Prueba`** — todo `/api/v1` cuando `pruebasMontables(env)`; en otro caso se ignora (ni valida ni marca).
- Orden: `autenticacion` (401) → `corridaPrueba` (400/403) → autorización de la ruta.
- Ausente: sin efecto. UUID v1–v5 válido (insensible a mayúsculas, se guarda en minúsculas): marca lo que la request cree en `Planograma`, `Tienda`, `Accesorio`, `Producto`.
- `400 { error: { code: 'CORRIDA_PRUEBA_INVALIDA', message: 'El encabezado X-Corrida-Prueba debe ser un UUID.' } }` — vacío, no UUID, con espacios, repetido (Express lo une con `, `). Sin eco del valor.
- `403 { error: { code: 'CORRIDA_PRUEBA_SIN_USUARIO', message: 'La sesión no tiene número de empleado.' } }` (defensivo; hoy `autenticacion` ya da 401).
- `409 { error: { code: 'CORRIDA_PRUEBA_CONFLICTO', message: 'El registro ya pertenece a otra corrida de prueba.' } }` si el INSERT de `DatoPrueba` choca con `UX_DatoPrueba_clave`.

**`POST /api/v1/pruebas/fixtures`** — regla A (`requiereAnalista`, DT-11).
- Requiere header válido. Sin header → `400 CORRIDA_PRUEBA_REQUERIDA` ("Falta el encabezado X-Corrida-Prueba."), 0 inserciones.
- `201`: mismo cuerpo que hoy. Tiendas, planogramas y productos/accesorio **solo si se insertaron** quedan registrados en la corrida.

**`POST /api/v1/pruebas/limpieza`** — regla A + dueño de la corrida.
- Request (estricto, sin claves extra):
  `{ corridaId: uuid v1–v5 (obligatorio), planogramaIds: int[1..2147483647] ≤500 únicos, tiendaIds: ídem, skus: string(trim, 1..50)[] ≤500 únicos, accesorioIds: ídem }` (listas por defecto `[]`).
- `200`: `{ planogramas, tiendas, productos, accesorios, blobs, blobsConError: string[], ignorados: { planogramaIds: number[], tiendaIds: number[], skus: string[], accesorioIds: number[] } }`.
- `400 VALIDATION_ERROR` (Joi): falta/no UUID `corridaId`, listas inválidas, más de 500, clave desconocida.
- `403 CORRIDA_PRUEBA_SIN_USUARIO` si la sesión no trae número de empleado; `403 FORBIDDEN` sin regla A.
- `404 { error: { code: 'CORRIDA_NO_ENCONTRADA', message: 'No hay datos registrados para esa corrida.' } }` si no hay filas de `(corridaId, usuario actual)`; no borra nada.
- Cascada (documentar en el contrato, C19): al borrar una tienda marcada se borran sus `VersionTienda`, evidencias y filas de `AsignacionAuditoria` aunque cuelguen de planogramas no marcados; `EdicionAsignacion` solo si queda sin filas.

Tipos TS del front: sin cambio.

## Datos

Migración `back/src/infrastructure/db/migrations/020_dato_prueba.js` (patrón de `019_acceso_fuera_de_tienda.js`):

```js
exports.up = async function (knex) {
  if (await knex.schema.hasTable('DatoPrueba')) return;
  await knex.schema.createTable('DatoPrueba', (t) => {
    t.increments('id');
    t.uuid('corrida').notNullable();                  // uniqueidentifier
    t.string('tabla', 20).notNullable();              // Planograma | Tienda | Accesorio | Producto
    t.string('clave', 50).notNullable();              // id como texto o SKU (Producto.sku es string(50))
    t.string('creado_por', 50).notNullable();         // número de empleado
    t.datetime('creado_en').notNullable().defaultTo(knex.raw('SYSUTCDATETIME()'));
    t.unique(['tabla', 'clave'], { indexName: 'UX_DatoPrueba_clave' });
    t.index(['corrida', 'creado_por', 'tabla'], 'IX_DatoPrueba_corrida');
  });
  await knex.raw("ALTER TABLE [DatoPrueba] ADD CONSTRAINT [CK_DatoPrueba_tabla] CHECK ([tabla] IN ('Planograma','Tienda','Accesorio','Producto'))");
};
// Solo DEV: pierde las marcas de las corridas abiertas.
exports.down = async function (knex) { await knex.schema.dropTableIfExists('DatoPrueba'); };
```

- Sin FK, sin backfill, no toca tablas existentes: retrocompatible; los datos existentes quedan sin marca y la limpieza nunca los toca.
- Cabecera JSDoc: propósito (SIP-13), "guarda números de empleado, nunca nombres", "en PROD queda vacía (pruebas nunca montadas)", "el rollback pierde las marcas: solo DEV".
- Se aplica al publicar (migrate → rollback → migrate en OTB), con confirmación de David. Queda **pendiente** en DEV y PROD.

## Seguridad (controles obligatorios)

| # | Control | Dónde | Cómo se prueba |
|---|---|---|---|
| C1 | Header y `/pruebas` solo con `pruebasMontables(env)` (lista permitida), en el mismo `if` | `config/pruebasHabilitadas.js`, `routes/index.js` | T2 tabla completa; T11 `pruebasNoMontadas.test.js` (A6) |
| C2 | `NODE_ENV` obligatoria, sin default, en `variablesInvalidas`; 503 sin nombrarla | `config/env.js`, `variablesObligatorias.js` | T2; T11 extensión de `servicioNoDisponible.test.js` (A8) |
| C3 | Limpieza = pedidos ∩ registrados por `(corridaId, duenoCorrida)`; 404 antes de tocar blobs/BD | `datoPrueba.entity.js`, `pruebas.usecases.js` | T4 (A1–A5, A17) |
| C4 | `listarBlobs` recibe solo permitidos; blobs se borran solo tras commit | `pruebas.usecases.js` | T4 (`eliminarDatos` lanza → 0 blobs; A14) |
| C5 | Entidad + `DatoPrueba` en el mismo `trx` en los 5 puntos; `tienda.obtenerDetalle` tras commit | repos planograma/tienda/accesorio/producto/pruebas | T5, T6, T7; prueba manual DEV (A9) |
| C6 | Nunca se marca un registro existente; solo se toma la corrida del header | helper, `asegurarProducto/Accesorio`, `crearDesdeCati` | T5, T7; Postman |
| C7 | Validación estricta del header, sin eco | `middlewares/corridaPrueba.js` | T8 (A10) |
| C8 | Repositorio re-acota a lo registrado | `pruebas.repository.js` | T7 |
| C9 | Solo se borran filas `DatoPrueba` de `(corrida, usuario)` sin entidad | `pruebas.repository.js` | T7 (SQL con `corrida` y `creado_por`) |
| C10 | Borrar marca huérfana del SKU al insertar el producto | `producto.repository.js`, `pruebas.repository.js` | T6, T7 (A15) |
| C11 | `DatoPrueba` en `TABLAS_EXCLUIDAS`, nunca en `ORDEN_TABLAS` | `scripts/migracion-dev-prod/plan.js` | T12 (A16) |
| C12 | Autorización de `/pruebas` cubierta por prueba HTTP | `test/http/pruebasRutas.test.js` | T11 (A11, A12) |
| C13 | Esquema Joi estricto de la limpieza | `pruebas.controller.js` | T10 (A13) |
| C14 | Migración segura y reversible | `020_dato_prueba.js` | T1 + migrate/rollback/migrate al publicar |
| C15 | `NODE_ENV: test` en el paso de pruebas de ambos workflows; pruebas HTTP lo fijan | workflows, `test/http/*` | T11, T13; revisión del diff |
| C16 | `NODE_ENV` exacta (`Production`, ` production ` inválidas) | `variablesObligatorias.js` | T2 |
| C17 | 2627/2601 de `DatoPrueba` → 409 sin SQL | helper `datoPrueba.js` | T5 |
| C19 | Cascada de tienda documentada; no ampliar a `planograma_id` no permitidos | contrato `POST_limpieza.md`, `pruebas.repository.js` | revisión del diff |
| C20 | Log de arranque al montar pruebas, sin ids ni empleados; `corridaId` vacío en el JSON versionado | `routes/index.js`, Postman | T9, T14 |

## UX (resumen para implementar)

Sin cambios de UI.

## Tareas

### T1 — Migración 020 `DatoPrueba`
- **Archivos**: crear `back/src/infrastructure/db/migrations/020_dato_prueba.js`
- **Qué hacer**: exactamente el código de la sección Datos, con cabecera JSDoc. CHECK con literal fijo (sin interpolar).
- **Criterios de aceptación**:
  - [ ] `node --check` limpio; `hasTable` al inicio; índices y CHECK con los nombres indicados.
  - [ ] No se ejecuta `npm run migrate` (queda pendiente para la publicación).
- **Pruebas**: no hay prueba automatizada de migraciones; verificación al publicar (migrate → rollback → migrate en OTB).
- **Depende de**: —

### T2 — `NODE_ENV` obligatoria y `pruebasMontables`
- **Archivos**: modificar `back/src/config/variablesObligatorias.js`, `back/src/config/env.js` · crear `back/src/config/pruebasHabilitadas.js` · modificar `back/test/config/variablesObligatorias.test.js` · crear `back/test/config/pruebasHabilitadas.test.js`
- **Qué hacer**:
  - `leerObligatoriaExacta(nombre, validos, fuente) → string|null`: devuelve `fuente[nombre]` solo si es `typeof 'string'` e `validos.includes(valor)` sin normalizar. Exportarla.
  - `env.js`: `const ENTORNOS = ['development', 'test', 'production']; const nodeEnv = leerObligatoriaExacta('NODE_ENV', ENTORNOS, process.env); if (!nodeEnv) variablesInvalidas.push('NODE_ENV');` (antes del `Object.freeze`) y `NODE_ENV: nodeEnv` (sin `|| 'development'`). Actualizar el comentario de `pruebas` (línea ~87): "solo con `pruebasMontables` (ver config/pruebasHabilitadas.js)".
  - `pruebasHabilitadas.js`: `function pruebasMontables(env) → boolean` = `env?.pruebas?.habilitadas === true && ['development','test'].includes(env.NODE_ENV) && Array.isArray(env.variablesInvalidas) && env.variablesInvalidas.length === 0`. Pura, sin `require` de `env.js`.
- **Criterios de aceptación**:
  - [ ] Ningún archivo de `back/src` vuelve a poner default a `NODE_ENV` (`grep "NODE_ENV ||"` vacío).
  - [ ] `errorHandler.js` sin cambio (con `null`/`test` no expone `details`).
- **Pruebas**:
  - `variablesObligatorias.test.js`: `leerObligatoriaExacta` → `production`, `development`, `test` válidos; `undefined`, `''`, `'Production'`, `'PRODUCTION'`, `' production '`, `'prod'` → `null`; no lee `process.env`.
  - `pruebasHabilitadas.test.js`: tabla `NODE_ENV ∈ {production, null, '', PRODUCTION, prod, test, development}` × `habilitadas ∈ {true,false}` × `variablesInvalidas ∈ {[], ['FILTRO_TIENDA']}`; exactamente 4 combinaciones dan `true` (test/development × true × []). Con `habilitadas: 'true'` (string) → `false`.
- **Depende de**: —

### T3 — Entidad de dominio `datoPrueba`
- **Archivos**: crear `back/src/domain/pruebas/datoPrueba.entity.js` · crear `back/test/domain/datoPrueba.test.js`
- **Qué hacer** (funciones puras):
  - `TABLAS = Object.freeze({ PLANOGRAMA: 'Planograma', TIENDA: 'Tienda', ACCESORIO: 'Accesorio', PRODUCTO: 'Producto' })`.
  - `duenoCorrida(usuario) → string|null`: `usuario?.numeroEmpleado` no vacío → `String(...)`; si no, `null`.
  - `registradosVacios(registrados) → boolean` (las 4 listas vacías).
  - `separarPorRegistro(pedidos, registrados) → { permitidos, ignorados }`, ambos `{ planogramaIds, tiendaIds, skus, accesorioIds }`. Ids comparados como `Number`; SKUs con `String(s).trim()` y comparación exacta. Listas ausentes = `[]`. Conserva el orden de `pedidos`.
  - `errorCorridaNoEncontrada()` → `Error` con `status 404`, `code 'CORRIDA_NO_ENCONTRADA'`, mensaje del contrato. `errorSinUsuario()` → `403 CORRIDA_PRUEBA_SIN_USUARIO`. `errorCorridaRequerida()` → `400 CORRIDA_PRUEBA_REQUERIDA`.
- **Criterios de aceptación**:
  - [ ] Sin `require` de infraestructura.
- **Pruebas** (`datoPrueba.test.js`): intersección mixta (permitidos + ignorados por tipo); `"5"` vs `5` coincide; `' SKU-1 '` vs `'SKU-1'` coincide; `'sku-1'` vs `'SKU-1'` no; listas ausentes; `duenoCorrida` con `numeroEmpleado` `123` → `'123'`, ausente/`''`/`null` → `null`, ignora `usuario`/`id`.
- **Depende de**: —

### T4 — Caso de uso `limpiarDatos` y contrato del repositorio
- **Archivos**: modificar `back/src/domain/pruebas/pruebas.usecases.js`, `back/src/domain/pruebas/pruebas.repository.js` · crear `back/test/domain/pruebasUsecases.test.js`
- **Qué hacer**:
  - Contrato: agregar `obtenerRegistrados({ corridaId, usuario }) → Promise<{ planogramaIds:number[], tiendaIds:number[], skus:string[], accesorioIds:number[] }>`; `listarBlobs({ corridaId, usuario, planogramaIds, tiendaIds })` y `eliminarDatos({ corridaId, usuario, planogramaIds, tiendaIds, skus, accesorioIds })` con JSDoc de C8/C9.
  - `limpiarDatos(repo, blobStorage, { corridaId, usuario, planogramaIds, tiendaIds, skus, accesorioIds })`:
    1. `registrados = await repo.obtenerRegistrados({ corridaId, usuario })`; si `registradosVacios` → `throw errorCorridaNoEncontrada()`.
    2. `{ permitidos, ignorados } = separarPorRegistro(pedidos, registrados)`; `filtro = { corridaId, usuario, ...permitidos }`.
    3. `blobs = await repo.listarBlobs(filtro)` → `eliminados = await repo.eliminarDatos(filtro)` → borrar blobs (igual que hoy).
    4. Devolver `{ ...eliminados, blobs, blobsConError, ignorados }`.
  - `sembrarFixtures` sin cambio de firma.
- **Criterios de aceptación**:
  - [ ] Ningún id fuera de `permitidos` llega a `listarBlobs` ni a `eliminarDatos`.
- **Pruebas** (`pruebasUsecases.test.js`, repositorio y blobStorage falsos que registran argumentos):
  - A2/A3/A4: ids no registrados → en `ignorados`, ausentes de los argumentos de `listarBlobs`/`eliminarDatos`.
  - A1/A5: `obtenerRegistrados` vacío → rechaza con `CORRIDA_NO_ENCONTRADA` (404) y `listarBlobs`, `eliminarDatos` y `blobStorage.eliminar` no se llaman; `obtenerRegistrados` recibió `{ corridaId, usuario }`.
  - C4/A14: `eliminarDatos` lanza → `blobStorage.eliminar` nunca se llama y el error se propaga.
  - Blob que falla al borrar → en `blobsConError` (regresión del comportamiento actual).
  - A17: corrida con solo un SKU registrado y pedido → `eliminarDatos` recibe ese SKU.
- **Depende de**: T3

### T5 — Helper de marcado en infraestructura
- **Archivos**: crear `back/src/infrastructure/repositories/datoPrueba.js` · modificar `back/src/infrastructure/http/contextoSolicitud.js` (solo JSDoc: campo opcional `corridaPrueba: { id: string, usuario: string }`) · crear `back/test/infrastructure/datoPrueba.test.js`
- **Qué hacer**:
  - `async registrarSiHayCorrida(trx, tabla, clave, contexto = obtenerContexto()) → boolean`: si `!contexto?.corridaPrueba` → `return false` sin tocar `trx`. Si no, `await trx('DatoPrueba').insert({ corrida, tabla, clave: String(clave), creado_por: usuario })` y `return true`. Captura errores con `number` 2627 o 2601 (o `originalError.info.number`) y lanza `409 CORRIDA_PRUEBA_CONFLICTO` (mensaje del contrato, sin el SQL); otros errores se relanzan.
  - `async borrarMarcaHuerfana(trx, tabla, clave)`: `trx('DatoPrueba').where({ tabla, clave: String(clave) }).del()`.
  - Usar `TABLAS` de `domain/pruebas/datoPrueba.entity.js`. Nunca importar `db/connection`.
- **Criterios de aceptación**:
  - [ ] El helper solo usa el `trx` recibido.
- **Pruebas** (`trx` falso: función que registra `tabla` y devuelve `{ insert, where, del }` encadenables):
  - Sin contexto o sin `corridaPrueba` → 0 llamadas a `trx`, devuelve `false`.
  - Con contexto → un `insert` en `DatoPrueba` con `clave` string, `corrida` y `creado_por` del contexto.
  - `insert` rechaza con `{ number: 2627 }` → error `status 409`, `code 'CORRIDA_PRUEBA_CONFLICTO'`, mensaje sin "UX_DatoPrueba"; con otro error → se relanza el original.
  - Probar también vía `ejecutarConContexto({ corridaPrueba: {...} }, ...)` sin pasar `contexto` explícito.
- **Depende de**: T3

### T6 — Marcado en los repositorios de creación
- **Archivos**: modificar `back/src/infrastructure/repositories/planograma.repository.js` (`crear`, ~línea 69), `tienda.repository.js` (`crear`, ~124), `accesorio.repository.js` (`crear`, ~48), `producto.repository.js` (`crearDesdeCati`, ~84) · crear `back/test/infrastructure/marcadoRepositorios.test.js`
- **Qué hacer**:
  - `planograma.crear`: tras el INSERT del planograma y sus subcategorías, `await registrarSiHayCorrida(trx, TABLAS.PLANOGRAMA, id)`.
  - `tienda.crear(tienda)`: `const id = await db.transaction(async (trx) => { const [{ id }] = await trx(TABLA_TIENDA).insert(aColumnas(tienda)).returning('id'); await registrarSiHayCorrida(trx, TABLAS.TIENDA, id); return id; }); return obtenerDetalle(id);` (fuera de la transacción).
  - `accesorio.crear(datos)`: mismo patrón dentro de `db.transaction`, registra `TABLAS.ACCESORIO`.
  - `producto.crearDesdeCati(datosCati)`: dentro de `db.transaction`: INSERT del producto → `borrarMarcaHuerfana(trx, TABLAS.PRODUCTO, sku)` (siempre) → `registrarSiHayCorrida(trx, TABLAS.PRODUCTO, sku)`. `asegurarExistencia` no cambia (si el SKU ya existía no llega a `crearDesdeCati`, C6).
  - Para hacerlo probable, extraer en cada repositorio la parte transaccional como función exportada que recibe el `trx`: `insertarPlanograma(trx, planograma, subcategorias) → id`, `insertarTienda(trx, tienda) → id`, `insertarAccesorio(trx, datos) → id`, `insertarProductoCati(trx, datosCati)`; `crear`/`crearDesdeCati` solo abren la transacción y las llaman.
- **Criterios de aceptación**:
  - [ ] En los 4 puntos el registro usa el mismo `trx` que el INSERT; ninguno abre otra transacción ni usa `db` global dentro del callback.
  - [ ] `tienda.crear` sigue devolviendo el detalle (contrato del módulo 10 sin cambio).
  - [ ] `PATCH`/`editar` de cualquier entidad no registra nada (C6).
- **Pruebas** (`marcadoRepositorios.test.js`, `trx` falso que registra el orden de operaciones por tabla; contexto con `ejecutarConContexto`):
  - Cada `insertar*` con contexto: INSERT de la entidad y luego INSERT en `DatoPrueba` con la tabla y clave correctas; sin contexto: ningún INSERT en `DatoPrueba`.
  - `insertarProductoCati` sin contexto: emite el DELETE de la marca del SKU y no el INSERT (A15); con contexto: DELETE y luego INSERT, en ese orden.
  - `trx` cuyo INSERT en `DatoPrueba` rechaza → la función rechaza (la transacción de Knex revierte; A9).
- **Depende de**: T5

### T7 — Repositorio de pruebas: fixtures marcados, registrados, blobs y borrado acotado
- **Archivos**: modificar `back/src/infrastructure/repositories/pruebas.repository.js` · crear `back/test/infrastructure/pruebas.repository.test.js`
- **Qué hacer**:
  - `asegurarProducto(trx, producto) → boolean` (true si insertó); si insertó: `borrarMarcaHuerfana(trx, 'Producto', sku)` y `registrarSiHayCorrida(trx, 'Producto', sku)`.
  - `asegurarAccesorio(trx) → { id, insertado }`; registrar `'Accesorio'` solo si `insertado`. Ajustar el uso en `sembrarFixtures` (`accesorioId = (await asegurarAccesorio(trx)).id`).
  - `crearTienda` y `crearPlanograma` (los de fixtures) registran `'Tienda'` / `'Planograma'` con el mismo `trx`.
  - `consultaRegistrados(conn, { corridaId, usuario })` (exportada): `conn('DatoPrueba').where({ corrida: corridaId, creado_por: usuario }).select('tabla', 'clave')`.
  - `obtenerRegistrados({ corridaId, usuario })` → agrupa por tabla: ids con `Number(clave)`, SKUs tal cual.
  - `acotarARegistrados(conn, filtro) → filtro` (C8): lee `consultaRegistrados` con `conn` y re-intersecta cada lista con `separarPorRegistro(...).permitidos`.
  - `listarBlobs(filtro)`: primero `acotarARegistrados(db, filtro)`, luego la consulta actual. Si ambas listas quedan vacías devuelve `[]` sin consultar.
  - `eliminarDatos(filtro)`: dentro de `db.transaction`: `acotarARegistrados(trx, filtro)` → cascada actual con las listas acotadas (sin ampliar ninguna consulta a `planograma_id` fuera de `planogramaIds`, C19) → `borrarMarcasSinEntidad(trx, { corridaId, usuario })` → devolver los conteos.
  - `consultaBorrarMarcasSinEntidad(conn, { corridaId, usuario }, tabla)` (exportada, una por tabla): `conn('DatoPrueba').where({ corrida, creado_por, tabla }).whereNotExists(<subconsulta de la entidad>)`, con `whereRaw('CAST([Planograma].[id] AS nvarchar(50)) = [DatoPrueba].[clave]')` para tablas con id y `[Producto].[sku] = [DatoPrueba].[clave]` para Producto; `.del()`. Nunca un DELETE de `DatoPrueba` sin `creado_por`.
- **Criterios de aceptación**:
  - [ ] Ninguna consulta de borrado o de blobs usa listas sin acotar.
  - [ ] Fixtures dos veces seguidas con corridas distintas: la segunda no registra `SKU-FIXTURE-GONDOLA` ni `G-12-FIXTURE` (si ya existían) (C6).
- **Pruebas** (`pruebas.repository.test.js`, `knex({ client: 'mssql' })` sin conexión, como `test/infrastructure/evidencia.repository.test.js`):
  - `consultaRegistrados(...).toSQL()`: `where` con `corrida` y `creado_por`, valores en `bindings`.
  - `consultaBorrarMarcasSinEntidad` para `Planograma` y `Producto`: SQL `delete` con `[corrida] = ?`, `[creado_por] = ?`, `[tabla] = ?` y `not exists`; ningún binding interpolado.
  - `acotarARegistrados` con `conn` falso que devuelve filas: un id real colado en el filtro desaparece (C8).
  - `asegurarProducto` / `asegurarAccesorio` con `trx` falso: si la entidad existe → 0 operaciones en `DatoPrueba`; si no existe → DELETE de marca + INSERT (producto) / INSERT (accesorio).
- **Depende de**: T3, T5

### T8 — Middleware `corridaPrueba`
- **Archivos**: crear `back/src/infrastructure/http/middlewares/corridaPrueba.js` · crear `back/test/http/corridaPrueba.test.js`
- **Qué hacer**:
  - `const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;` (exportar).
  - `function corridaPrueba(req, res, next)`: `const valor = req.headers['x-corrida-prueba'];` si `valor === undefined` → `next()`. Si `typeof valor !== 'string' || !UUID.test(valor)` → `next(error 400 CORRIDA_PRUEBA_INVALIDA)` (mensaje fijo, sin `details`). `const usuario = duenoCorrida(req.usuario)`; si `null` → `next(errorSinUsuario())`. `const corrida = { id: valor.toLowerCase(), usuario }; req.corridaPrueba = corrida; ejecutarConContexto({ ...obtenerContexto(), corridaPrueba: corrida }, () => next());`.
- **Criterios de aceptación**:
  - [ ] No se registra en `app.js` ni en ningún `*.routes.js` (solo en `routes/index.js`, T9).
- **Pruebas** (invocar la función con `req`/`next` falsos; para el contexto, `next` lee `obtenerContexto()`):
  - Ausente → `next()` sin argumento y sin `corridaPrueba` en el contexto.
  - `''`, `'abc'`, `' <uuid> '`, `'<uuid>, <uuid>'`, UUID de 37 caracteres, versión 0 o 6 → error 400 `CORRIDA_PRUEBA_INVALIDA` cuyo `message` no contiene el valor recibido.
  - UUID en mayúsculas → contexto y `req.corridaPrueba` con `id` en minúsculas y `usuario` = `String(numeroEmpleado)`; conserva `tokenCAO` del contexto previo.
  - `req.usuario` sin `numeroEmpleado` → 403 `CORRIDA_PRUEBA_SIN_USUARIO`.
- **Depende de**: T3

### T9 — Montaje en `routes/index.js`
- **Archivos**: modificar `back/src/infrastructure/http/routes/index.js`; actualizar la cabecera de `routes/pruebas.routes.js` y de `application/pruebas/pruebas.controller.js` ("solo con `pruebasMontables`").
- **Qué hacer**: eliminar el bloque final `if (env.pruebas.habilitadas && env.NODE_ENV !== 'production')`. Justo después de `router.use(autenticacion);` y antes de `/auth`:
  ```js
  // ─── Soporte de pruebas Postman (solo local/DEV; SIP-13) ─────────────────────
  if (pruebasMontables(env)) {
    router.use(corridaPrueba);                         // X-Corrida-Prueba: solo existe aquí
    router.use('/pruebas', require('./pruebas.routes'));
    console.info(`[pruebas] rutas de soporte montadas (NODE_ENV=${env.NODE_ENV})`);
  }
  ```
- **Criterios de aceptación**:
  - [ ] Un único `if` contiene ambos `router.use`; no queda ninguna comparación `!== 'production'`.
  - [ ] El log no imprime ids de corrida ni empleados.
- **Pruebas**: cubiertas en T11.
- **Depende de**: T2, T8

### T10 — Controller de pruebas
- **Archivos**: modificar `back/src/application/pruebas/pruebas.controller.js` · crear `back/test/application/pruebasSchemas.test.js`
- **Qué hacer**:
  - Exportar `schemaLimpieza`:
    ```js
    const listaIds = Joi.array().items(Joi.number().integer().min(1).max(2147483647)).max(500).unique().default([]);
    const schemaLimpieza = Joi.object({
      corridaId:     Joi.string().guid({ version: ['uuidv1','uuidv2','uuidv3','uuidv4','uuidv5'] }).required(),
      planogramaIds: listaIds,
      tiendaIds:     listaIds,
      skus:          Joi.array().items(Joi.string().trim().min(1).max(50)).max(500).unique().default([]),
      accesorioIds:  listaIds,
    });
    ```
  - `limpiar`: `const datos = validarQueryEstricta(schemaLimpieza, req.body ?? {})`; `const usuario = duenoCorrida(req.usuario); if (!usuario) throw errorSinUsuario();` → `usecases.limpiarDatos(repo, blobStorage, { ...datos, corridaId: datos.corridaId.toLowerCase(), usuario })`.
  - `sembrarFixtures`: `if (!req.corridaPrueba) throw errorCorridaRequerida();` antes de llamar al caso de uso (que sigue recibiendo `usuarioActual(req)` para `created_by`).
- **Criterios de aceptación**:
  - [ ] Ningún esquema de creación ni de `/pruebas/*` acepta un campo para marcar registros (C6).
- **Pruebas** (`pruebasSchemas.test.js`, con `validarQueryEstricta`): válido mínimo `{ corridaId }` → listas `[]`; sin `corridaId`, `corridaId: 'abc'`, 501 ids, id `2147483648`, id `0`, SKU de 51, ids repetidos, clave extra `todo: true` → error Joi (A13). SKU `' A '` → `'A'`.
- **Depende de**: T3, T4

### T11 — Pruebas HTTP y ajuste de las existentes a `NODE_ENV=test`
- **Archivos**: modificar `back/test/http/agenteExtractorVision.test.js`, `consolidadoRutas.test.js`, `filtroTienda.test.js`, `implementacionExportar.test.js`, `matrizPermisos.test.js`, `rutasProtegidas.test.js`, `servicioNoDisponible.test.js` · crear `back/test/http/pruebasRutas.test.js`, `back/test/http/pruebasNoMontadas.test.js`
- **Qué hacer**:
  - En cada prueba que carga `env`/router: `process.env.NODE_ENV = 'test';` al inicio, antes de cualquier `require` de `src`, junto a `FILTRO_TIENDA` (como `filtroTienda.test.js:11`).
  - `pruebasRutas.test.js` (C12): reutilizar el andamiaje de `matrizPermisos.test.js` (CAO/BD/CATI/Blob falsos con `reemplazarModulo`), con `NODE_ENV='test'`, `FILTRO_TIENDA='bloquear'`, `PRUEBAS_HABILITADAS='true'`. Casos: sin token → 401 en `/pruebas/fixtures` y `/pruebas/limpieza`; usuario solo regla I → 403 en ambas (A12) sin tocar BD; analista con `X-Corrida-Prueba: basura` en `GET /planogramas` → 400 `CORRIDA_PRUEBA_INVALIDA` sin tocar BD; analista sin header en `POST /pruebas/fixtures` → 400 `CORRIDA_PRUEBA_REQUERIDA` sin tocar BD (A11); analista con body `{}` en `/pruebas/limpieza` → 400 `VALIDATION_ERROR`.
  - `pruebasNoMontadas.test.js` (C1, A6): mismo andamiaje con `NODE_ENV='production'` y `PRUEBAS_HABILITADAS='true'`: `POST /pruebas/limpieza` → 404; `GET /planogramas` con header `basura` → código distinto de `CORRIDA_PRUEBA_INVALIDA` (el header se ignora).
  - `servicioNoDisponible.test.js` (C2, A8): caso con `['NODE_ENV']` → `/health` y `/pruebas/limpieza` 503 `SERVICIO_NO_DISPONIBLE` y el cuerpo no contiene `NODE_ENV`; `mensajeVariablesInvalidas(['NODE_ENV'])` lo nombra.
- **Criterios de aceptación**:
  - [ ] `cd back && npm test` en verde con y sin `NODE_ENV` en el shell.
- **Pruebas**: las descritas.
- **Depende de**: T2, T8, T9, T10

### T12 — Excluir `DatoPrueba` de la migración DEV→PROD
- **Archivos**: modificar `back/scripts/migracion-dev-prod/plan.js` (línea 20) · modificar `back/test/scripts/migracion-dev-prod.test.js`
- **Qué hacer**: `TABLAS_EXCLUIDAS = Object.freeze(['AccesoFueraDeTienda', 'DatoPrueba'])`. No agregarla a `ORDEN_TABLAS`.
- **Criterios de aceptación**: [ ] `compararEsquema` no reporta `DatoPrueba` como tabla extra.
- **Pruebas**: nuevo caso igual al C-24 (`:96`): `prod.DatoPrueba = prod.Tienda` → sin diferencias; `ORDEN_TABLAS` no la contiene; `TABLAS_EXCLUIDAS` sí (A16).
- **Depende de**: —

### T13 — CI con `NODE_ENV=test`
- **Archivos**: modificar `.github/workflows/develop_planogramas-api-dev.yml` (paso "Pruebas automatizadas", ~36) y `.github/workflows/main_planogramas-api-prod.yml` (paso "npm install, build, and test", ~28)
- **Qué hacer**: agregar `env:\n  NODE_ENV: test` **solo** a ese paso (no a nivel de job ni de workflow, no al artefacto).
- **Criterios de aceptación**: [ ] Revisión del diff: ningún otro paso cambia.
- **Pruebas**: revisión del diff; el workflow corre en verde al publicar.
- **Depende de**: T11

### T14 — Postman
- **Archivos**: modificar `postman/planogramas-import.postman_collection.json` (único archivo editable de `postman/`)
- **Qué hacer**:
  - Variable de colección `corridaId` con `value: ""` y descripción: "UUID de la corrida. Lo genera el pre-request de colección si está vacío y se envía en X-Corrida-Prueba; '99 - Limpieza' lo vacía solo si responde 200. No editar a mano."
  - Evento `prerequest` de colección (hoy solo hay `test`):
    ```js
    if (!pm.collectionVariables.get('corridaId')) pm.collectionVariables.set('corridaId', pm.variables.replaceIn('{{$guid}}'));
    pm.request.headers.upsert({ key: 'X-Corrida-Prueba', value: pm.collectionVariables.get('corridaId') });
    ```
  - `99 - Limpieza`: el pre-request agrega `corridaId` al `limpiezaBody`; tests: `Status 200`; conteos de planogramas/tiendas iguales a lo enviado; `ignorados.planogramaIds` y `ignorados.tiendaIds` vacíos (no se exige para `skus` ni `accesorioIds`, P2); sin `blobsConError`; vaciar listas y `corridaId` solo si 200. Actualizar la descripción del request (quitar la promesa de borrar siempre `skuRealEnCatiNoLocal`).
  - Antes del 200, en `99 - Limpieza`: `404 - Corrida inexistente o de otro usuario` (body con `corridaId` = `{{$guid}}` nuevo; espera 404 `CORRIDA_NO_ENCONTRADA`) y `400 - Sin corridaId` (espera 400 `VALIDATION_ERROR`).
  - En `00 - Setup global`: `400 - Header de corrida inválido` antes del 201 de fixtures (pre-request del request: `pm.request.headers.upsert({ key: 'X-Corrida-Prueba', value: 'no-es-uuid' })`; espera 400 `CORRIDA_PRUEBA_INVALIDA`; no guarda variables).
  - Descripción de la colección: mencionar `corridaId`/header y que solo se borra lo marcado por la corrida.
- **Criterios de aceptación**:
  - [ ] JSON válido (`node -e "JSON.parse(require('fs').readFileSync(...))"`); `corridaId` vacío en el archivo versionado.
  - [ ] Corrida completa en local/DEV (con 020 aplicada) termina con limpieza 200 y `ignorados.planogramaIds/tiendaIds` vacíos.
- **Pruebas**: Runner completo de la colección (manual).
- **Depende de**: T9, T10

### T15 — Documentación (commit aparte)
- **Archivos**: modificar `CLAUDE.md`, `Arquitectura/DESPLIEGUE_AZURE.md` (líneas ~145 checklist O1 y ~184/195 tabla de variables), `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md` §5.1, `Arquitectura/MODELO_DATOS_V3.mmd`, `Arquitectura/ESTADO_MODULOS.md` (soporte de pruebas), `Arquitectura/DEUDA_TECNICA.md`, `Arquitectura/Contratos/README.md` · crear `Arquitectura/Contratos/99_pruebas/POST_fixtures.md`, `Arquitectura/Contratos/99_pruebas/POST_limpieza.md`
- **Qué hacer**:
  - `CLAUDE.md`: tabla de migraciones → `020_dato_prueba.js` pendiente en DEV y PROD (junto a 019), aplicar al publicar con confirmación de David.
  - `DESPLIEGUE_AZURE.md`: `NODE_ENV` obligatoria, valor exacto en minúsculas (`development` DEV, `production` PROD); ausente/inválida → 503; prerrequisito P5 antes de publicar; `/pruebas` solo con `PRUEBAS_HABILITADAS=true` y `NODE_ENV` `development|test`; log `[pruebas] rutas de soporte montadas` como señal de alarma en PROD; `.env` local necesita `NODE_ENV=development`.
  - `ESTANDAR_PRUEBAS_POSTMAN.md` §5.1: corrida (`corridaId`, header de colección), limpieza solo de lo marcado, `ignorados`, reutilización del UUID si la corrida se corta.
  - `MODELO_DATOS_V3.mmd`: entidad `DatoPrueba` sin relaciones.
  - Contratos `99_pruebas/`: los de la sección Contratos, con la cascada de C19.
  - `DEUDA_TECNICA.md`: DT-99 a DT-104 (ver Riesgos/deuda abajo); nota en DT-11.
- **Criterios de aceptación**: [ ] Commit separado del de código.
- **Pruebas**: —
- **Depende de**: T1–T14

## Verificación final

- `cd back && npm test` (con `NODE_ENV` sin definir en el shell y con `NODE_ENV=development`).
- Front: sin cambios (no aplica).
- Postman: Runner completo de la colección en local/DEV con 020 aplicada; carpetas `00 - Setup global` y `99 - Limpieza`.
- Prueba manual (DEV/local, con `PRUEBAS_HABILITADAS=true`, `NODE_ENV=development`):
  1. Crear un planograma con header → fila en `DatoPrueba`; sin header → ninguna. `PATCH` con header → ninguna.
  2. Limpieza con `planogramaIds: [<suyo>, <real>]` → el real en `ignorados` y sigue existiendo (A2).
  3. Otro usuario limpia la corrida → 404, nada borrado (A1).
  4. Atomicidad (A9): en una rama local, cambiar temporalmente la tabla registrada a un valor fuera del CHECK y crear una tienda con header → error; `SELECT COUNT(*) FROM Tienda` sin cambio. Revertir.
  5. Quitar `NODE_ENV` del `.env` local → `/api/v1/health` 503 y log con el nombre; `/pruebas` no montado (A8).

## Riesgos

- `NODE_ENV` ausente en App Settings de DEV o PROD → ambiente en 503 al publicar → prerrequisito P5 (David confirma `development`/`production`) antes de publicar; documentado en `DESPLIEGUE_AZURE.md`.
- `.env` locales sin `NODE_ENV` → API local en 503 → David agrega `NODE_ENV=development` y avisa a Nohemi (P4).
- Publicar sin aplicar la 020 en DEV → toda creación con header falla (tabla inexistente) → aplicar 019 y 020 en el mismo paso de publicación.
- Datos de prueba viejos de OTB (fixtures sin marca) hacen que `skus`/`accesorioIds` aparezcan en `ignorados` → esperado (P2); limpieza manual en DT-99.
- `/pruebas` en PROD sigue dependiendo solo de configuración → C1/C15/C20 lo mitigan; DT-101.
- Deuda a registrar en T15:
  - **DT-99** (Baja · datos): datos de prueba antiguos sin marca en OTB; la limpieza manual debe borrar también sus filas `DatoPrueba`.
  - **DT-100** (Baja · back): repositorios leen la corrida desde `contextoSolicitud`; si crecen las tablas marcables, considerar un puerto explícito.
  - **DT-101** (Baja · despliegue): montar `/pruebas` en PROD depende solo de configuración; pendiente no empaquetar `pruebas.routes.js` en PROD.
  - **DT-102** (Baja · scripts): `migrar:dev-a-prod` copia a PROD los datos de prueba de DEV.
  - **DT-103** (Baja · back): la limpieza puede borrar un producto de prueba curado por un usuario real (C18).
  - **DT-104** (Baja · back, preexistente): `asegurarExistencia` verificar-y-luego-insertar; dos requests concurrentes con el mismo SKU nuevo → 500.
