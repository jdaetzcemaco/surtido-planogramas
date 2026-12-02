# 02 — Seguridad e integridad (diseño) · SIP-13 datos de prueba marcados y `NODE_ENV` obligatoria

Base: `eef4fb5` (rama `seg/sip-13-datos-prueba`). Insumos: `00_solicitud.md` (con preguntas resueltas),
`01_arquitectura.md` y `DETALLE-HALLAZGOS.md` §SIP-13 (traza sobre `866429ea`; líneas re-verificadas
sobre `eef4fb5`: `routes/index.js:47`, `pruebas.routes.js:13`, `pruebas.controller.js:15`,
`pruebas.repository.js:154/215`, `pruebas.usecases.js:25-39`, `env.js:31` — coinciden).

## 1. Superficie afectada

| Tipo | Elemento | Rol / condición |
|---|---|---|
| Endpoint | `POST /api/v1/pruebas/fixtures` | Regla A (`requiereAnalista`, DT-11) · solo con `pruebasMontables(env)` · exige header válido |
| Endpoint | `POST /api/v1/pruebas/limpieza` | Regla A + dueño de la corrida (`creado_por`) · solo con `pruebasMontables(env)` |
| Header | `X-Corrida-Prueba` en **todo** `/api/v1` (después de `autenticacion`) | Solo existe el middleware con `pruebasMontables(env)` |
| Endpoints que marcan (sin cambio de contrato) | `POST /planogramas` (A), `POST /tiendas` (A), `POST /accesorios` (A), `POST /niveles/:id/posiciones`, `PATCH /posiciones/:id` e importación (crean `Producto` vía `asegurarExistencia`) | Su autorización actual no cambia |
| Tabla nueva | `DatoPrueba` (migración 020) | Escritura solo desde repositorios; lectura/borrado solo desde `pruebas.repository.js` |
| Tablas borradas por la limpieza | `Planograma`, `PlanogramaVersion` (+ hijos), `Tienda` (+ `VersionTienda` por CASCADE, `001_esquema_inicial.js:107`), `EvidenciaImplementacion`, `AsignacionAuditoria`, `EdicionAsignacion`, `Producto`, `Accesorio`, blobs de `Adjunto`/`EvidenciaImplementacion` | — |
| Configuración | `NODE_ENV` (obligatoria, `development|test|production`), `PRUEBAS_HABILITADAS` | Modo degradado de SIP-05/06/07 (`servicioNoDisponible.js`) |
| Script | `back/scripts/migracion-dev-prod/plan.js` (`ORDEN_TABLAS`, `TABLAS_EXCLUIDAS`, `compararEsquema`) | Afectado indirectamente por la tabla nueva |
| CI | `develop_planogramas-api-dev.yml:36-38`, `main_planogramas-api-prod.yml` (paso "npm install, build, and test") | — |
| Tiendas | Las tiendas marcadas son de prueba; no hay filtro por tienda del usuario en `/pruebas` (no aplica: soporte de pruebas, regla A) | — |

## 2. Controles requeridos

### Bloqueantes

**C1 · El header y `/pruebas` solo existen con `pruebasMontables(env)` (lista permitida).**
- Dónde: `back/src/config/pruebasHabilitadas.js` (nuevo, puro) y `routes/index.js:47`. La condición es
  `env.pruebas.habilitadas === true && ['development','test'].includes(env.NODE_ENV) && env.variablesInvalidas.length === 0`
  — nunca `NODE_ENV !== 'production'` (hoy un `NODE_ENV` ausente, `prod` o `Production` monta `/pruebas`).
  `router.use(corridaPrueba)` y `router.use('/pruebas', …)` dentro del **mismo** `if`; el middleware
  no se registra en ningún otro lugar (ni en `app.js` ni en routers de módulo).
- Verificación: prueba unitaria de `pruebasMontables` con la tabla completa: `production`, `null`,
  `''`, `PRODUCTION`, `prod`, `test`, `development` × `habilitadas` true/false × `variablesInvalidas`
  vacío/no vacío (solo 4 combinaciones dan true). Prueba HTTP con `NODE_ENV=production` +
  `PRUEBAS_HABILITADAS=true`: header `X-Corrida-Prueba: basura` en `GET /planogramas` **no** da 400, y
  `POST /pruebas/limpieza` da 404 (`notFound`).

**C2 · `NODE_ENV` obligatoria, sin valor por defecto, dentro de `variablesInvalidas`.**
- Dónde: `back/src/config/env.js:31` → `leerObligatoriaEnumerada('NODE_ENV', [...], process.env)`;
  si devuelve `null` → `variablesInvalidas.push('NODE_ENV')` y se exporta `NODE_ENV: null`. Quitar el
  `|| 'development'`. Ningún otro archivo vuelve a poner un default (`errorHandler.js:58` ya compara con
  `=== 'development'`, con `null` no expone `details`: correcto).
- Verificación: prueba de `env` (cargando el módulo con `process.env.NODE_ENV` borrado en un proceso
  aislado o vía la función pura) → `variablesInvalidas` incluye `'NODE_ENV'`; prueba HTTP con
  `variablesInvalidas=['NODE_ENV']`: `GET /api/v1/health` y `POST /api/v1/pruebas/limpieza` → 503
  `SERVICIO_NO_DISPONIBLE`, el cuerpo **no** contiene la cadena `NODE_ENV`; el log de arranque
  (`index.js:14`) sí la nombra y no imprime su valor.

**C3 · La limpieza solo borra la intersección "ids pedidos ∩ registrados por `(corridaId, creado_por = usuario actual)`".**
- Dónde: dominio `datoPrueba.entity.js` (`separarPorRegistro`) + `pruebas.usecases.js` `limpiarDatos`.
  Sin filas de `(corridaId, usuario)` → 404 `CORRIDA_NO_ENCONTRADA` **antes** de llamar a
  `listarBlobs`/`eliminarDatos`. Misma respuesta para corrida inexistente y corrida de otro usuario.
- El usuario de `creado_por` (middleware) y el de la limpieza (controller) salen de la **misma
  función** y con el mismo tipo: `String(req.usuario.numeroEmpleado)`. No usar `usuarioActual(req)`
  tal cual (`validacion.js:82-85` cae a `usuario`, `id` o `'sistema'`): si cualquiera de los dos lados
  llegara a `'sistema'`, todas las corridas "sin dueño" serían limpiables por cualquiera. El middleware
  rechaza la marca si falta `numeroEmpleado` (403 `CORRIDA_PRUEBA_SIN_USUARIO`, defensivo: hoy
  `autenticacion.js:34` ya da 401).
- Verificación: `limpiarDatos` con repositorio falso: (a) ids no registrados → en `ignorados` y
  **no** llegan a `eliminarDatos` ni a `listarBlobs` (el falso registra los argumentos); (b)
  `obtenerRegistrados` vacío → error 404 y ninguna de las dos funciones se llama; (c) SKU con
  espacios se compara tras `trim`; (d) ids como string `"5"` vs número `5` (Joi ya los convierte;
  la entidad compara como número).

**C4 · Blobs: solo los de registros permitidos y solo después del commit.**
- Dónde: `pruebas.usecases.js` llama `repo.listarBlobs(permitidos)` (no `datos`) y conserva el orden
  actual: listar → `eliminarDatos` (transacción) → borrar blobs. Si `eliminarDatos` lanza, no se borra
  ningún blob. Regresión directa del hallazgo (`pruebas.usecases.js:26` hoy lista con los ids del body).
- Verificación: repo falso cuyo `eliminarDatos` lanza → `blobStorage.eliminar` nunca se llama;
  `listarBlobs` recibe exactamente `permitidos`.

**C5 · Atomicidad entidad + `DatoPrueba` en los 5 puntos, con el mismo `trx`.**
- Dónde: `planograma.repository.js:69` (ya transaccional), `tienda.repository.js:124`,
  `accesorio.repository.js:48`, `producto.repository.js:84` (`crearDesdeCati`) y `pruebas.repository.js`
  `sembrarFixtures` (`:80`). `registrarSiHayCorrida(trx, tabla, clave)` **recibe** el `trx` y no usa
  `db` global. En `tienda.crear`, `obtenerDetalle(id)` debe ejecutarse **después** de que la
  transacción confirme (hoy usa `db` global: dentro de la transacción quedaría esperando el bloqueo
  de la fila recién insertada en SQL Server → timeout).
- Verificación: prueba unitaria del helper con un `trx` falso (registra la llamada; `db` no se toca);
  sin contexto o sin `corridaPrueba` no hace ninguna llamada. Prueba manual en DEV documentada en el
  plan: forzar el fallo del INSERT de `DatoPrueba` (p. ej. `tabla` fuera del CHECK en una rama de
  prueba) → `SELECT COUNT(*)` de la entidad no cambia.

**C6 · Ningún camino marca registros existentes.**
- Dónde: el registro solo se hace en la misma función, inmediatamente después del `INSERT` exitoso de
  una fila nueva. `asegurarProducto`/`asegurarAccesorio` (`pruebas.repository.js:28-41`) deben
  devolver si insertaron y registrar solo en ese caso; `asegurarExistencia` (`producto.repository.js:143`)
  no registra cuando el SKU ya existía (sale en `existe`). La corrida **solo** se toma del contexto
  poblado por el middleware desde el header: ningún esquema Joi de creación ni el body de
  `/pruebas/*` acepta un campo de corrida para marcar; no hay endpoint de "marcar".
  `UNIQUE (tabla, clave)` impide que una segunda corrida se apropie de un registro ya marcado.
- Verificación: `POST /niveles/:id/posiciones` con un SKU que ya existe localmente + header → 0 filas
  nuevas en `DatoPrueba`; `PATCH /planogramas/:id` con header → 0 filas; dos llamadas a
  `/pruebas/fixtures` seguidas (mismo usuario, corridas distintas): la segunda no registra
  `SKU-FIXTURE-GONDOLA` ni `G-12-FIXTURE`.

**C7 · Validación estricta del header.**
- Dónde: `middlewares/corridaPrueba.js`. Regex UUID canónica anclada (`^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, `i`),
  normalizar a minúsculas al guardar; header repetido (Express lo une con `, `) → 400. 400
  `CORRIDA_PRUEBA_INVALIDA` sin eco del valor recibido en `message`/`details`.
- Verificación: prueba del middleware: ausente → `next()` sin contexto de corrida; `''`, `'abc'`,
  UUID con espacios, dos UUID separados por coma, 37+ caracteres → 400; UUID en mayúsculas → contexto
  en minúsculas.

### Importantes

**C8 · Doble filtro en el repositorio (defensa en profundidad).** `eliminarDatos` y `listarBlobs`
reciben `{ corridaId, usuario, ...permitidos }` y cada `whereIn` de entidad raíz se acota además con
`whereExists`/`whereIn` sobre `DatoPrueba` (`corrida = ? AND creado_por = ? AND tabla = ?`, clave
casteada). Así, si mañana alguien llama `eliminarDatos` sin pasar por `separarPorRegistro`, no borra
datos reales. Dónde: `pruebas.repository.js:154` y `:215`. Verificación: revisión del diff (consulta
con los dos filtros) y, en DEV, limpieza con un id real colado en `permitidos` desde una prueba manual
→ 0 filas borradas.

**C9 · Borrado de filas `DatoPrueba` acotado (P1 resuelta).** Dentro de la transacción de
`eliminarDatos`, borrar solo filas de `(corridaId, usuario)` cuya entidad ya no existe al final
(eliminada ahora o antes). Las filas de productos/accesorios que siguen referenciados o de ids no
pedidos se conservan. Nunca un `DELETE FROM DatoPrueba WHERE corrida = ?` sin `creado_por`.
Verificación: repo/integ: corrida con un SKU referenciado por una posición real → tras la limpieza su
fila sigue; segunda limpieza de la misma corrida → 200 con solo ese SKU evaluado.

**C10 · Marca huérfana de SKU.** `Producto.sku` es la única clave reutilizable (los ids identity no
se reutilizan). Si un `Producto` marcado se borra fuera de la limpieza (limpieza manual de DT-99, SQL
a mano), su fila `DatoPrueba` queda; cuando un usuario real vuelva a traer ese SKU desde CATI
(`asegurarExistencia`, sin header) el producto **real** quedará marcado y el dueño de la corrida vieja
podrá borrarlo. Además, con header, el INSERT chocará con `UX_DatoPrueba_clave` → 500 y la posición no
se crea. Corrección: en `crearDesdeCati`, dentro del mismo `trx` y siempre (con o sin header), borrar
`DatoPrueba WHERE tabla='Producto' AND clave=@sku` antes del registro opcional (el INSERT del producto
acaba de probar que no existía, por lo que cualquier marca previa es huérfana). Igual en
`asegurarProducto` de fixtures cuando inserta. Verificación: prueba con `trx` falso: `crearDesdeCati`
sin contexto emite el DELETE de la marca y no el INSERT; con contexto emite ambos en ese orden.

**C11 · Migración DEV→PROD.** Con la 020 aplicada en PROD, `compararEsquema`
(`scripts/migracion-dev-prod/plan.js:117-121`) reportará "DatoPrueba: tabla extra en PROD" y bloqueará
`migrar:dev-a-prod`; y si alguien la añade a `ORDEN_TABLAS` copiaría marcas y números de empleado de
DEV a PROD. Agregar `'DatoPrueba'` a `TABLAS_EXCLUIDAS` (nunca a `ORDEN_TABLAS`). Verificación:
extender `test/scripts/migracion-dev-prod.test.js` como el caso C-24 de `AccesoFueraDeTienda` (`:96`).

**C12 · Autorización de `/pruebas` cubierta por pruebas.** Hoy ningún `test/http/*.test.js` monta
`/pruebas` (no aparece en `rutasProtegidas`/`matrizPermisos`), así que un cambio en
`pruebas.routes.js:13` no lo detectaría nada. Agregar una prueba con `PRUEBAS_HABILITADAS=true` y
`NODE_ENV=test`: usuario solo con regla I → 403 en `/pruebas/fixtures` y `/pruebas/limpieza` (aunque
sea dueño de la corrida); sin token → 401; header inválido con token válido → 400 antes de la regla.

**C13 · Esquema Joi de la limpieza.** `pruebas.controller.js:13-20`: `corridaId:
Joi.string().guid({ version: ['uuidv1','uuidv2','uuidv3','uuidv4','uuidv5'] }).required()`;
`listaIds` con `.items(Joi.number().integer().min(1).max(2147483647)).max(500).unique()`;
`skus` con `.items(Joi.string().trim().min(1).max(50)).max(500).unique()`; objeto sin claves
desconocidas (Joi por defecto las rechaza: no agregar `unknown(true)`). Verificación: pruebas de
esquema (falta `corridaId` → 400; 501 ids → 400; SKU de 51 → 400; id `2147483648` → 400).

**C14 · Migración 020 segura y reversible.** `hasTable` al inicio (patrón 019), `t.uuid('corrida')`
NOT NULL, `tabla` `string(20)` con CHECK **nombrado** (`CK_DatoPrueba_tabla`, vía `knex.raw` con
literal fijo, sin interpolar entradas), `clave` `string(50)`, `creado_por` `string(50)`,
`creado_en` default `SYSUTCDATETIME()`, `UX_DatoPrueba_clave (tabla, clave)` e
`IX_DatoPrueba_corrida (corrida, creado_por, tabla)`; sin FK. `down` = `dropTableIfExists` con el
comentario "solo DEV; pierde las marcas". No toca tablas existentes (sin backfill). Verificación:
migrate → rollback → migrate en OTB al publicar (como 018), registrado en la tabla de `CLAUDE.md`.

**C15 · CI y despliegue.** `NODE_ENV: test` como `env` del paso de pruebas en **ambos** workflows de
API (en PROD el paso es "npm install, build, and test", no "Pruebas automatizadas"); no exportarlo a
nivel de job ni al artefacto. Las pruebas HTTP fijan `process.env.NODE_ENV = 'test'` antes de
`require` (como `filtroTienda.test.js:11`). `DESPLIEGUE_AZURE.md:145` (checklist O1) y `:184`:
`NODE_ENV` obligatoria, valor exacto en minúsculas, ausente/inválida → 503; P5 confirmado antes de
publicar. Verificación: revisión del diff de workflows y docs; `npm test` en verde con y sin
`NODE_ENV` en el shell del desarrollador.

### Menores

**C16 · `NODE_ENV` exacta.** `leerObligatoriaEnumerada` normaliza (`trim` + minúsculas,
`variablesObligatorias.js:16`): `NODE_ENV=Production` sería `production` para la app pero Express y
sus dependencias leen `process.env.NODE_ENV` crudo y lo tratarían como no-producción (p. ej. el
manejador final de Express muestra el stack si un error escapa al `errorHandler`). Para `NODE_ENV`,
tratar como inválido si el valor crudo difiere del normalizado (o normalizar `process.env.NODE_ENV`
en `env.js`). Verificación: prueba con `'Production'` y `' production '` → `variablesInvalidas`.

**C17 · Sin detalle de SQL en la colisión de marca.** En DEV (`isDev`, `errorHandler.js:58-66`) un
500 por `UX_DatoPrueba_clave` devolvería el mensaje de SQL Server con el SKU y el nombre del índice.
Con C10 no debería ocurrir; si se quiere blindar, mapear el error 2627/2601 de `DatoPrueba` a 409
`CORRIDA_PRUEBA_CONFLICTO` en el helper. Verificación: revisión del diff.

**C18 · Producto curado.** Un SKU traído de CATI por una corrida y luego curado por un usuario real
(dimensiones `MANUAL`, `dimensiones_validadas`, `sku_sustituto`) se borra si queda sin posiciones.
Sugerencia: `eliminarProductosHuerfanos` (`pruebas.repository.js:194`) solo borra productos marcados
con `fuente_dimensiones = 'CATI'` y `dimensiones_validadas = 0`; el resto a `ignorados`. Aceptable
posponer (DEV, el producto se re-crea desde CATI).

**C19 · Cascada de una tienda marcada (pregunta 9.5 del arquitecto).** Aceptable: borrar una tienda
de prueba elimina sus `VersionTienda` (CASCADE), sus evidencias y sus filas de `AsignacionAuditoria`
también cuando cuelgan de planogramas reales; esas filas solo describen a la tienda de prueba y la
`EdicionAsignacion` real se conserva mientras tenga otras filas (`pruebas.repository.js:188-191`).
Condición: documentarlo en el contrato `99_pruebas/POST_limpieza.md`, y que ninguna consulta de la
cascada se amplíe a `planograma_id` de planogramas **no** permitidos.

**C20 · Observabilidad.** Log de arranque `[pruebas] rutas de soporte montadas (NODE_ENV=…)` cuando
`pruebasMontables` es true, para detectar en el log de App Service un PROD mal configurado. Sin ids de
corrida ni empleados en logs. Postman: `corridaId` con valor vacío en el JSON versionado; vaciarlo
solo si la limpieza respondió 200.

## 3. Pruebas de abuso

| # | Escenario | Esperado | Dónde se cubre |
|---|---|---|---|
| A1 | Analista B envía `POST /pruebas/limpieza { corridaId: <UUID de A>, planogramaIds: [ids de A] }` | 404 `CORRIDA_NO_ENCONTRADA`; nada borrado; filas de A intactas | usecase con repo falso + Postman 404 |
| A2 | Analista A, su corrida, `planogramaIds: [<suyo>, 1]` (1 = planograma real) | 200; `1` en `ignorados.planogramaIds`; planograma 1, sus versiones, evidencias y blobs intactos; `listarBlobs` no recibe 1 | usecase (C3/C4) + Postman |
| A3 | Igual con `tiendaIds: [<tienda real>]` | Tienda real, sus `VersionTienda`, evidencias y `AsignacionAuditoria` intactas; en `ignorados` | usecase + C8 |
| A4 | `skus: ['<SKU real ya existente antes de la corrida>']` | No se borra; en `ignorados.skus` | usecase |
| A5 | B crea un planograma con el header `X-Corrida-Prueba: <UUID de A>` | Fila `creado_por = B`; la limpieza de A lo devuelve en `ignorados` | usecase (filtro por usuario) |
| A6 | `NODE_ENV=production`, `PRUEBAS_HABILITADAS=true`, header válido en `POST /planogramas` | 201 sin fila `DatoPrueba`; header basura no da 400; `/pruebas/*` → 404 | HTTP + `pruebasMontables` |
| A7 | `NODE_ENV=development`, `PRUEBAS_HABILITADAS=false` | Igual que A6 | `pruebasMontables` |
| A8 | `NODE_ENV` ausente, `''`, `prod`, `Production` | 503 genérico en `/api/v1/health` y `/api/v1/*`; `/pruebas` no montado; nombre solo en log | env + HTTP (C2, C16) |
| A9 | Fallo del INSERT de `DatoPrueba` al crear tienda/accesorio/producto/planograma | La entidad no queda | helper con `trx` falso + manual DEV (C5) |
| A10 | Header `abc`, dos UUID con coma, UUID + espacios | 400 `CORRIDA_PRUEBA_INVALIDA`, nada creado, sin eco del valor | middleware |
| A11 | `POST /pruebas/fixtures` sin header | 400 `CORRIDA_PRUEBA_REQUERIDA`; 0 inserciones | controller |
| A12 | Usuario solo regla I, dueño aparente de una corrida, llama `/pruebas/limpieza` | 403 | HTTP (C12) |
| A13 | Body de limpieza sin `corridaId`, con 501 ids, con SKU de 51 caracteres, con clave extra `todo: true` | 400 | esquema (C13) |
| A14 | Planograma marcado cuya versión es base (`version_base_id`) de una versión de un planograma real | La transacción falla y revierte; ningún blob borrado; 500 genérico | usecase (C4) + revisión |
| A15 | SKU marcado por corrida vieja, borrado a mano, re-traído de CATI por un usuario real sin header | Sin fila `DatoPrueba` para el SKU; la limpieza vieja lo ignora | `crearDesdeCati` (C10) |
| A16 | `migrar:dev-a-prod` con `DatoPrueba` presente en PROD | Sin diferencia "tabla extra"; `DatoPrueba` no se copia | prueba del plan (C11) |
| A17 | Dos limpiezas seguidas de la misma corrida | La segunda: 404 si ya no quedan filas, o solo evalúa las conservadas (C9) | usecase |

## 4. Deuda detectada

- **DT-99** (del arquitecto, Baja): datos de prueba viejos sin marca en OTB. Añadir a la nota: la
  limpieza manual debe borrar también las filas `DatoPrueba` de lo que borre (ver C10).
- **DT-11** sigue abierta: `/pruebas` con la regla A transitoria, sin permiso propio en CAO.
- **Nueva (Baja · back/despliegue)**: el único control que impide montar `/pruebas` en PROD es la
  configuración (`NODE_ENV=test|development` + `PRUEBAS_HABILITADAS=true` en App Settings de PROD lo
  montarían). Mitigado por C1/C15/C20; un control fuera de configuración (p. ej. no empaquetar
  `pruebas.routes.js` en el artefacto de PROD) queda pendiente.
- **Nueva (Baja · scripts)**: `migrar:dev-a-prod` copia a PROD todos los datos de prueba de DEV
  (marcados o no). Con `DatoPrueba` se podría excluirlos; fuera de alcance.
- **Preexistente (Baja · back)**: `asegurarExistencia` (`producto.repository.js:143-151`) es
  verificar-y-luego-insertar: dos requests concurrentes con el mismo SKU nuevo → la segunda falla con
  PK duplicada (500). No empeora con SIP-13.
- Si C10 o C18 se posponen, registrarlos como deuda Baja.
