# 02 — Seguridad e integridad: SIP-05 + SIP-06 + SIP-07, filtro por tienda del usuario

- **Base**: `0b7ce83` (rama `seg/sip-05-06-07-filtro-tienda`). Líneas verificadas contra el código actual.
- **Fuentes**: `00_solicitud.md` (incluye el cambio de David: `AccesoFueraDeTienda` **sin borrado automático**),
  `01_arquitectura.md`, `DETALLE-HALLAZGOS.md` §SIP-05/06/07 y `DECISIONES-FASE9.md` (reglas de negocio).
- **Diferencia con `01_arquitectura.md`**: la purga diaria de 90 días (`purgarAnterioresA`, disparo en
  `filtroTienda.js`) **se elimina** del diseño. Ver control C-17 y deuda D-1.

## 1. Superficie afectada

**Endpoints** (todos ya autenticados con CAO; guard de ruta sin cambio):

| Endpoint | Guard actual | Hallazgo | Riesgo hoy (regla I) |
|---|---|---|---|
| `GET /tiendas` (`tiendas.routes.js:21`) | regla I | SIP-06 | enumera todas las tiendas (ids para el resto) |
| `GET /tiendas/:tiendaId/planogramas` (`:30`) | regla I | SIP-06 | lee planogramas de otra tienda |
| `GET /tiendas/:tiendaId/implementacion` (`:33`) | regla I | SIP-06 | avance + inventario CATI de otra tienda |
| `GET /tiendas/:tiendaId/implementacion/productos` (`:36`) | PLA010 | SIP-06 | stock por SKU de otra tienda |
| `GET /tiendas/:tiendaId/versiones/:versionId/evidencias` (`:39`) | regla I | SIP-06 | fotos y autor (número + nombre) de otra tienda |
| `POST /tiendas/:tiendaId/versiones/:versionId/evidencias` (`:42`) | regla I | SIP-05 | falsea el avance de otra tienda (integridad) |
| `GET /evidencias/:id/descargar` (`evidencias.routes.js:17`) | regla I | SIP-07 | IDOR por id secuencial |
| `DELETE /evidencias/:id` (`evidencias.routes.js:20`) | regla I + autor | coherencia | borra evidencia propia subida en tienda ajena |
| Todo `/api/v1/*` incl. `/api/v1/health` (`routes/index.js:14`) | — | modo degradado | 503 si falta `FILTRO_TIENDA` |

**Tablas**: `Tienda` (lectura de `codigo`/`estado`), `EvidenciaImplementacion` (lectura con `LEFT JOIN Tienda`,
alta, baja), `AccesoFueraDeTienda` (nueva, migración 019, escritura `MERGE`).

**Roles y permisos**: regla A (`esAnalista` = **todos** PLA001–PLA008, `permisos.js:46`) → todas las tiendas;
solo regla I (PLA009/PLA010 sin A completa, incluye analistas con A parcial) → `usuario.tiendas[].cod_tienda`
de CAO (`caoAuthClient.js:83`, congelado, caché de 2 min por token). Lista vacía = sin acceso.

**Integraciones**: CATI (inventario; no debe llamarse para tienda ajena en `bloquear`), Azure Blob (no debe
subirse ni leerse nada para tienda ajena en `bloquear`), CAO (origen de `tiendas`, sin cambio).

## 2. Controles requeridos

Severidad: **Bloqueante** (no se aprueba el diff sin él) · Importante · Menor.

### Acceso (regla y orden de evaluación)

**C-01 — Regla pura que falla cerrado** · **Bloqueante**
- Dónde: `back/src/domain/compartido/permisos.js` → `puedeOperarTienda(usuario, codigoTienda)`.
- Qué: `esAnalista(u)` → `true`. En otro caso `false` salvo que `Array.isArray(u.tiendas)` y algún
  `normalizar(t?.cod_tienda)` **no vacío** sea igual a `normalizar(codigoTienda)` **no vacío**. `normalizar` =
  `normalizarCodigoCentro` movido a `domain/compartido/codigoTienda.js` (`String(x ?? '')`, sin espacios,
  mayúsculas; acepta `cod_tienda` numérico). Ningún valor tiene significado comodín (`'*'`, `'TODAS'`, `'0'`).
  Nunca se decide por `perfiles[].codigo` ni por `nombre`.
- Verificación (`test/domain/permisos.test.js`): tabla de casos — A completa sin tiendas → true; A completa +
  PLA009 → true; PLA001–PLA007 + PLA009 (A parcial) con tiendas `[T001]` pidiendo `T002` → false; `tiendas`
  `undefined`/`null`/objeto/`[]` → false; `cod_tienda: null` vs `codigo: ''` → false; `cod_tienda: ' t001 '`
  vs `'T001'` → true; `cod_tienda: 1` vs `'1'` → true; `cod_tienda: '*'` vs `'T002'` → false; usuario `null` → false.

**C-02 — La decisión vive en el caso de uso, antes de toda otra lectura/escritura dependiente de la tienda** · **Bloqueante**
- Dónde: `tienda.usecases.js` (`obtenerPlanogramasDeTienda`, después de `buscarPorId` en l.104 y antes de
  `listarPlanogramasPublicados` l.107); `implementacion.usecases.js` (`obtenerTiendaDelUsuarioOFallar` en
  `obtenerResumenImplementacion` l.121 y `obtenerProductosImplementacion` l.203); `evidencia.usecases.js`
  (`validarTiendaYVersion` l.28, `descargarEvidencia` l.148, `eliminarEvidencia` l.167).
- Orden exigido por caso de uso:
  - resumen/productos: tienda → **filtro** → `listarVersionesAsignadas`/`obtenerVersionesAsignadasOFallar` →
    CATI. Si el filtro va después de `obtenerVersionesAsignadasOFallar`, el 404 con `details.versionIds`
    (`implementacion.entity`) distingue "tienda ajena con versión asignada" de "no asignada" (oráculo).
  - evidencias listar/POST: tienda → **filtro** → versión asignada → `gondolaPerteneceAVersion` →
    `decodificarBase64` → `blobStorage.subir` → `evidenciaRepo.crear`.
  - descargar/eliminar: `buscarEvidenciaOFallar` → **filtro** (con `evidencia.tiendaCodigo`) →
    `puedeEliminar` (403) / `blobStorage.descargar`. El 403 de autor **nunca** antes del filtro.
- `obtenerTiendaActivaOFallar` **no** cambia (lo usa `obtenerProductosPorVersion`, ruta A).
- Verificación: pruebas con repos falsos que registran el orden de llamadas (ver §3, AB-03 a AB-09); en
  `bloquear` la tienda ajena no produce **ninguna** llamada posterior al `buscarTienda`/`buscarPorId`.

**C-03 — 404 indistinguible** · **Bloqueante**
- Dónde: los mismos casos de uso; usar exactamente la fábrica del "no existe" de cada ruta:
  `errorNotFound(tiendaId)` en planogramas, `errorTiendaNoEncontrada()` en implementación y evidencias por
  tienda, `errorEvidenciaNoEncontrada(id)` en descargar/eliminar. Sin `details`, sin campo nuevo, sin otro `code`.
- Verificación: en cada prueba de rechazo, `assert.deepEqual({status, code, message, details})` contra el error
  obtenido pidiendo un id inexistente en el mismo caso de uso.

**C-04 — Puerto `acceso` ausente o incompleto ⇒ `bloquear`** · **Bloqueante**
- Dónde: `domain/compartido/accesoTienda.js` → `exigirTiendaDelUsuario(acceso, codigo, crearError)`.
- Qué: solo se deja pasar a un usuario fuera de su lista si `acceso?.filtro?.modo === 'observar'` (igualdad
  estricta). `acceso` `undefined`, `filtro` `undefined`, `modo` `null`/`'BLOQUEAR'`/cualquier otro → lanza.
  `acceso.usuario` ausente → lanza (no "pasa por ser analista").
- Verificación (`test/domain/accesoTienda.test.js`): llamar sin `acceso`, con `{ usuario }` sin `filtro`, y con
  `modo: 'Observar'` → lanza el error inyectado; con `modo: 'observar'` → no lanza y `registrar` se llamó 1 vez.

**C-05 — Todos los llamadores pasan `acceso`** · **Importante**
- Dónde: `tiendas.controller.js` (`listar`, `obtenerPlanogramas`), `implementacion.controller.js:30,41`,
  `evidencias.controller.js:34,48,59,73` vía `accesoTiendaDe(req)`.
- Riesgo: si un controller olvida el parámetro, C-04 lo convierte en 404 para regla I (falla cerrado, se ve en
  pruebas), pero en `GET /tiendas` el olvido debe devolver **solo** las tiendas del usuario, no todas.
- Verificación: prueba HTTP (con `app.js` y stubs, estilo `matrizPermisos.test.js`) para cada una de las 8 rutas
  con usuario regla I `[T001]` en `bloquear` → 404 para tienda `T002` y 200/201/204 para `T001`.

**C-06 — `GET /tiendas` filtrado en ambas ramas** · **Bloqueante**
- Dónde: `tienda.usecases.js:40` (`listarTiendas`): aplicar `filtrarTiendasDelUsuario` al resultado de
  `listarDisponiblesParaVersionEspecial` (l.46) **y** de `listar` (l.54) cuando el modo es `bloquear`
  (o `acceso` ausente, por C-04).
- Verificación (`test/domain/tiendaUsecases.test.js`): regla I `[T001]` con `sinVersionEspecial=true` y con
  `estado=todos` → solo T001; `[]` → `[]`; regla A → lista completa; `observar` → lista completa y `registrar`
  **no** llamado.

### Entrada y salida

**C-07 — `cod_tienda_pedida` sale de la BD, nunca de la petición** · **Importante**
- Dónde: `exigirTiendaDelUsuario` recibe `tienda.codigo` / `evidencia.tiendaCodigo`; el `tiendaId` de la URL no
  se registra ni se compara. El registro ocurre **solo** si la tienda/evidencia existe (inexistente ⇒ 404 sin
  registro).
- Por qué: acota la cardinalidad de la tabla (≤ empleados × tiendas × 8 rutas por día) y evita inyectar texto en
  el log: una enumeración de 10 000 ids de evidencia colapsa en ≤ N tiendas por ruta.
- Verificación: `filtroTienda`/`accesoTienda` test — tienda inexistente → `registrar` no llamado; evidencia
  ajena → `registrar` recibe `codTiendaPedida === 'T002'` (código), no el id.

**C-08 — `evidencia.repository.buscarPorId` con JOIN sin colisión de columnas** · **Bloqueante**
- Dónde: `back/src/infrastructure/repositories/evidencia.repository.js:66`.
- Escenario de falla: `db('EvidenciaImplementacion').leftJoin('Tienda', ...).where('id', id).first()` con
  `select *` es ambiguo (`id`, `created_at`, `updated_at` existen en ambas tablas): SQL Server falla con
  "Ambiguous column name" (todas las descargas/borrados → 500) o, si se arregla solo el `where`, el driver
  `mssql` devuelve columnas duplicadas y `mapEvidencia` puede tomar `id`/`created_at` de `Tienda`
  (`agregarEvidencia` l.137 devolvería el id de la tienda como id de la evidencia).
- Corrección exigida: `select('EvidenciaImplementacion.*', 'Tienda.codigo as tienda_codigo')` y
  `where('EvidenciaImplementacion.id', id)`; `mapEvidencia` agrega `tiendaCodigo: row.tienda_codigo ?? null`.
  `tiendaCodigo` `null` ⇒ C-01 responde false (regla I) ⇒ 404.
- Verificación: prueba del caso de uso con evidencia `{ id: 7, tiendaId: 3, tiendaCodigo: 'T002' }` y revisión
  del SQL generado (`.toSQL()` en prueba de repositorio o revisión del diff).

**C-09 — Sin datos nuevos en respuestas** · **Importante**
- Dónde: `formatearEvidencia` (`evidencia.usecases.js:40`) y `descargar` del controller: **no** exponer
  `tiendaCodigo` ni `blob_url`; `GET /tiendas` filtrado conserva la forma actual (arreglo). `acceso`/`filtro`
  jamás se serializan.
- Verificación: prueba de `listarEvidencias` que compara las claves de cada evidencia con la lista actual
  (`id, nombre_original, tipo_mime, tamano_bytes, subido_por, subido_por_nombre, created_at, puedeEliminar`).

**C-10 — Nada se sube ni se decodifica para tienda ajena (SIP-05)** · **Bloqueante**
- Dónde: `agregarEvidencia` (`evidencia.usecases.js:99`): el filtro (dentro de `validarTiendaYVersion`, l.102)
  antes de `gondolaPerteneceAVersion` (l.104), `decodificarBase64` (l.108), `blobStorage.subir` (l.113) y
  `evidenciaRepo.crear` (l.119). En `observar` el flujo sigue igual que hoy (se registra y sube).
- Verificación: prueba de regresión de `DETALLE-HALLAZGOS.md` §SIP-05: regla I `[T001]`, tienda 12 con código
  `T0XX`, `bloquear` → rechaza con 404 y contadores `subir === 0`, `crear === 0`,
  `gondolaPerteneceAVersion === 0`, `listarVersionesAsignadas === 0`; con `T001` → 201 y `crear === 1`.

### Registro de accesos fuera de tienda

**C-11 — El registro nunca rompe ni demora la petición** · **Bloqueante**
- Dónde: `infrastructure/accesoTienda/filtroTienda.js` (`registrar`) y `exigirTiendaDelUsuario`.
- Escenario de falla: `acceso.filtro.registrar(...)` sin `await` y sin `.catch` → si el `MERGE` rechaza, Node
  emite `unhandledRejection` y **termina el proceso** (comportamiento por defecto desde Node 15; el back no
  tiene manejador, `grep unhandledRejection` vacío). Un usuario de tienda con lista vacía en `observar`
  tumbaría la instancia con cada acceso si la 019 no está aplicada (P2 de arquitectura).
- Corrección exigida: `registrar` es síncrono hacia fuera; envuelve todo en `try { ... } catch` y la promesa del
  repositorio con `.catch((err) => console.warn('[filtro-tienda] no se pudo registrar:', err.message))`. En el
  dominio, la llamada también va en `try/catch` (un `throw` síncrono del puerto no puede convertir un
  `observar` en 500 ni un `bloquear` en otro error que no sea el 404).
- Verificación (`test/infrastructure/filtroTienda.test.js`): repo falso cuyo `registrar` rechaza y otro que lanza
  síncrono → `registrar` retorna sin lanzar; con `process.on('unhandledRejection')` espiado durante la prueba,
  0 eventos; el `console.warn` contiene `err.message` y **no** el stack ni el SQL.

**C-12 — `MERGE` parametrizado y atómico** · **Bloqueante**
- Dónde: `infrastructure/repositories/accesoFueraDeTienda.repository.js`.
- Qué: Knex no tiene `merge` para mssql ⇒ `db.raw(sql, bindings)` con **todos** los valores como `?` (incluida la
  ruta, aunque sea plantilla); nombre de tabla constante; `MERGE ... WITH (HOLDLOCK) AS destino USING (SELECT ?
  AS ...) AS origen ON (las 5 columnas de la clave) WHEN MATCHED THEN UPDATE SET conteo = destino.conteo +
  origen.incremento, ultimo_acceso = CASE WHEN origen.ahora > destino.ultimo_acceso THEN origen.ahora ELSE
  destino.ultimo_acceso END WHEN NOT MATCHED THEN INSERT (...) VALUES (...);` (el `;` final es obligatorio en
  SQL Server). Ninguna concatenación de strings con datos de usuario/CAO.
- Ante `2627`/`2601` (clave duplicada por carrera entre instancias pese al `HOLDLOCK`) → reintentar una vez o
  descartar con `console.warn`; nunca propagar.
- Verificación: revisión del diff (ningún `${` dentro del SQL); prueba unitaria con `db.raw` falso que asegura
  que el SQL es constante entre dos llamadas con valores distintos y que los valores van en `bindings`.

**C-13 — El caché envía incrementos, no totales** · **Importante**
- Dónde: `filtroTienda.js` (volcado cada 5 min por clave).
- Escenario de falla: si el volcado manda el conteo acumulado del día (`incremento = total`) y el `MERGE` suma,
  la fila cuenta 1 + (1+n) + (1+n+m)…; con varias instancias se mezclan totales parciales. Además, al vaciar el
  mapa por el tope de 5 000 claves, si el siguiente volcado se trata como "primer acceso" con `INSERT`, falla
  por la clave única.
- Corrección: el caché guarda `pendiente` (delta desde la última escritura) y lo pone en 0 tras escribir; tras
  vaciar el mapa por tope, la siguiente escritura usa el mismo `MERGE` (no `INSERT`). La pérdida del delta no
  volcado al reiniciar o vaciar es la deuda DT-87 (aceptada).
- Verificación: prueba con reloj inyectado: 3 accesos en el minuto 0 → 1 escritura con `incremento 1`
  (primer acceso) y 2 pendientes; 4 accesos más y avanzar 5 min → 1 escritura con `incremento 6`. La suma de los
  `incremento` enviados siempre iguala los accesos volcados; nunca se envía el total acumulado.

**C-14 — Contenido del registro: sin nombres, acotado y sin inyección** · **Importante**
- Dónde: `filtroTienda.js` y `accesoTiendaDe(req)` (`application/compartido/accesoTienda.js`).
- Qué: solo `numeroEmpleado` (de `usuario.numeroEmpleado`, garantizado por `autenticacion.js:34`),
  `codTiendaPedida`, `tiendasUsuario` (= `cod_tienda` normalizados con C-01, unidos por coma y truncados a 500
  **en límite de código**), `ruta` = `req.baseUrl + req.route.path` (plantilla, sin ids ni query), `metodo`,
  `modo`. **Nunca** `usuario.nombre`, `tiendas[].nombre`, `correo`, token, headers ni body. Truncar también
  `numeroEmpleado` a 50 y `codTiendaPedida` a 20 antes del `MERGE` (un valor largo de CAO no debe hacer fallar
  el upsert en silencio). La línea `console.warn('[filtro-tienda] ...')` usa los mismos campos ya normalizados
  (sin saltos de línea: la normalización quita `\s`).
- Verificación: prueba que espía el repo y `console.warn` con un usuario
  `{ nombre: 'NOMBRE SECRETO', correo: 'x@y', tiendas: [{ cod_tienda: 'T001\nFALSO', nombre: 'TIENDA X' }] }`
  → ninguna salida contiene `NOMBRE SECRETO`, `x@y`, `TIENDA X` ni `\n`; `ruta` es
  `/api/v1/tiendas/:tiendaId/implementacion` aunque la URL fuera `/api/v1/tiendas/12/implementacion?x=1`.

**C-15 — Caché acotado (no vector de DoS de memoria)** · **Menor**
- Dónde: `filtroTienda.js`. Tope de 5 000 claves y purga de claves de días anteriores (como propone
  arquitectura). Con C-07 la cardinalidad real es baja; el tope protege ante una lista enorme de tiendas.
- Verificación: prueba que inserta 5 001 claves distintas y comprueba `size <= 5000`.

**C-16 — Sin registro en `GET /tiendas` ni para regla A / tienda propia** · **Menor**
- Verificación: en las pruebas de C-06 y C-01, `registrar` no se llama para regla A ni para T001 propia.

**C-17 — Retención: sin purga automática (decisión de David)** · **Importante**
- Dónde: eliminar del diseño `purgarAnterioresA` (contrato `domain/accesoTienda/accesoFueraDeTienda.repository.js`)
  y el disparo diario en `filtroTienda.js`. Ningún `DELETE` sobre `AccesoFueraDeTienda` en el código de la app.
- Qué sí: documentar en `ESTADO_MODULOS.md` (o `SEGURIDAD_PERMISOS.md`) que la tabla contiene números de
  empleado, que la limpieza es manual (responsable: David) con la consulta de ejemplo
  `DELETE FROM AccesoFueraDeTienda WHERE fecha < @corte` (parametrizada) y que el índice
  `IX_AccesoFueraDeTienda_fecha` se conserva para esa limpieza y para consultas por fecha. Registrar la deuda D-1.
- Verificación: revisión del diff (`grep -n "delete\|purgar" accesoFueraDeTienda.repository.js filtroTienda.js`
  sin resultados).

**C-18 — Ningún endpoint expone `AccesoFueraDeTienda`** · **Menor**
- Este cambio no agrega lectura HTTP de la tabla. Si en el futuro se agrega, nace con regla A y sin
  `tiendas_usuario` de otros usuarios a usuarios de tienda. Verificación: `rutasProtegidas.test.js` sin rutas nuevas.

### Modo degradado (`FILTRO_TIENDA`)

**C-19 — Valor obligatorio, sin fallback a `observar`** · **Bloqueante**
- Dónde: `back/src/config/env.js` (`leerObligatoriaEnumerada(nombre, validos)`).
- Qué: ausente, vacío o fuera de `['observar', 'bloquear']` ⇒ `filtroTienda.modo = null` y el **nombre** entra a
  `variablesInvalidas` (arreglo congelado). Nunca `|| 'observar'` (un typo como `bloqear` no debe abrir el
  filtro en silencio). Si se decide tolerar mayúsculas/espacios, normalizar `trim().toLowerCase()` **antes** de
  comparar, nunca después de decidir.
- Verificación: prueba unitaria de la función pura con un objeto de entorno inyectado
  (`leerObligatoriaEnumerada('X', [...], { X: 'bloqear' })`) — **no** borrando `process.env` y recargando
  `env.js`: `dotenv` repoblaría la variable desde `back/.env` local y la prueba pasaría en local y fallaría
  (o al revés) en CI.

**C-20 — 503 genérico antes de cualquier lógica** · **Bloqueante**
- Dónde: `middlewares/servicioNoDisponible.js` montado en `app.js` como
  `app.use('/api/v1', crearServicioNoDisponible(env.variablesInvalidas))` **después** de `helmet` y `cors`
  (l.18–21, para que el front pueda leer el 503) y **antes** de los `express.json` (l.30–34) y de
  `app.use('/api/v1', router)` (l.37). Así no se valida el token contra CAO, no se parsean 21 MB, no se monta
  `/pruebas` ni `/health` responde 200.
- Respuesta exacta: `503 { error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible.
  Intenta más tarde.' } }`, sin `details`, sin el nombre ni el valor de la variable, sin pasar por `errorHandler`.
- Verificación (`test/http/servicioNoDisponible.test.js`): instanciar el middleware con `['FILTRO_TIENDA']` y
  montar sobre una app mínima con un router que contaría llamadas: `GET /api/v1/health`,
  `GET /api/v1/tiendas` (sin token), `POST /api/v1/agente-extractor/pdf-planograma` con body de 1 MB → todas 503,
  router con 0 llamadas, y `JSON.stringify(body)` **no** contiene `FILTRO`, `TIENDA` ni `observar`. Con `[]` →
  pasa al siguiente.

**C-21 — El nombre (nunca el valor) solo al log de arranque** · **Importante**
- Dónde: `back/index.js` (`console.error('[config] Variables obligatorias ausentes o inválidas: <nombres>. La
  API responde 503.')`).
- Por qué el valor no: el mecanismo es reutilizable (SIP-13 y futuras variables pueden ser secretos o URLs).
- Verificación: prueba de la función que arma el mensaje (o espía de `console.error`) con valor inválido
  `'valor-secreto'` → el mensaje contiene `FILTRO_TIENDA` y no `valor-secreto`.

**C-22 — Pruebas HTTP deterministas** · **Importante**
- Dónde: todas las pruebas que cargan `app.js` (`matrizPermisos.test.js`, `rutasProtegidas.test.js`, etc.).
- Qué: fijar `process.env.FILTRO_TIENDA = 'bloquear'` antes del primer `require` (CI no tiene `.env`), y
  reemplazar `infrastructure/accesoTienda/filtroTienda.js` (o su repositorio) con un stub vía
  `reemplazarModulo`, para que el `registrar` fire-and-forget no toque el stub de BD (contador `accesos.bd`) de
  forma asíncrona y contamine la aserción de la prueba siguiente.
- Verificación: `npm test` en `back/` sin `back/.env` presente (renombrarlo temporalmente o correr en CI).

### Integridad de datos y migración

**C-23 — Migración 019 segura y reversible** · **Importante**
- Dónde: `back/src/infrastructure/db/migrations/019_acceso_fuera_de_tienda.js`.
- Qué: `up` con `hasTable` (idempotente); tabla nueva, ningún dato existente cambia; `NOT NULL` sin backfill
  (tabla vacía); índice único de la clave (5 columnas, ≈ 463 bytes < 1 700 del límite de índice no agrupado) y
  `IX_..._fecha`; sin FK a `Tienda`. Tipos de fecha consistentes con las migraciones anteriores (`datetime` o
  `datetime2`, siempre en UTC). `down` = `dropTableIfExists`: **destruye el registro**; anotar en el
  comentario de la migración que el rollback solo es para DEV.
- No aplicar en ningún ambiente en este cambio; `CLAUDE.md` → 019 "Pendiente" en DEV y PROD.
- Verificación: revisión del diff + `npm run migrate:status` muestra 019 pendiente (no ejecutar `migrate`).

**C-24 — Script DEV→PROD no toca la tabla** · **Menor**
- Dónde: `back/scripts/migracion-dev-prod/plan.js:113-116`. `ORDEN_TABLAS` es lista blanca (`bd.js:31,175`),
  así que la tabla no se copia ni se vacía; solo hay que excluirla del reporte "tabla extra en PROD" con
  `TABLAS_EXCLUIDAS`. **No** agregarla a `ORDEN_TABLAS` (copiaría números de empleado de DEV a PROD y borraría el
  registro de PROD en cada carga).
- Verificación: `test/scripts/migracion-dev-prod.test.js` con un esquema PROD que tiene `AccesoFueraDeTienda` →
  sin diferencia reportada; `ORDEN_TABLAS` no la contiene.

**C-25 — Despliegue: variable antes del código** · **Importante**
- Dónde: `Arquitectura/DESPLIEGUE_AZURE.md`. Paso obligatorio previo al push al fork: `FILTRO_TIENDA=observar`
  en App Settings de DEV/PROD. Advertir que si el App Service tiene configurado *Health check* en
  `/api/v1/health`, el 503 del modo degradado hará que Azure marque la instancia como no sana y la recicle en
  bucle (ruido, no fuga). Paso a `bloquear` solo tras revisar `AccesoFueraDeTienda` en `observar`.
- Verificación: revisión de la doc en el diff.

## 3. Pruebas de abuso (el desarrollador las cubre)

Usuario de prueba "tienda" = `{ numeroEmpleado: '900001', permisos: ['PLA009','PLA010'], tiendas: [{ cod_tienda: 'T001' }] }`;
tienda 11 = `T001` (propia), tienda 12 = `T002` (ajena), tienda 99 = inexistente.

| # | Escenario | Modo | Esperado |
|---|---|---|---|
| AB-01 | `GET /tiendas` (también con `sinVersionEspecial=true&planogramaId=…` y `estado=todos`) | bloquear | solo `T001`; sin registro |
| AB-02 | `GET /tiendas` con `tiendas: []` | bloquear | `[]` |
| AB-03 | `GET /tiendas/12/planogramas` | bloquear | 404 idéntico a `/tiendas/99/planogramas`; `listarPlanogramasPublicados` 0 llamadas; 1 registro |
| AB-04 | `GET /tiendas/12/implementacion` | bloquear | 404 `Tienda no encontrada o inactiva`; `listarVersionesAsignadas` 0, inventario CATI 0 |
| AB-05 | `GET /tiendas/12/implementacion/productos?versionIds=34` con versión 34 asignada a la 12 y **no** a la 11 | bloquear | mismo 404 de tienda (sin `details.versionIds`) |
| AB-06 | `GET /tiendas/12/versiones/34/evidencias` | bloquear | 404 de tienda; `listarPorTiendaYVersion` 0 (no se ven autor/número) |
| AB-07 | `POST /tiendas/12/versiones/34/evidencias` con body válido (regresión SIP-05) | bloquear | 404; `subir` 0, `crear` 0, `gondolaPerteneceAVersion` 0 |
| AB-08 | `GET /evidencias/7/descargar`, evidencia 7 de T002 (regresión SIP-07) | bloquear | 404 idéntico a `/evidencias/99999/descargar`; `blobStorage.descargar` 0 |
| AB-09 | `DELETE /evidencias/7`, evidencia 7 de T002 **subida por 900001** | bloquear | 404 (no 204, no 403); `eliminar` 0 |
| AB-10 | `DELETE /evidencias/8`, evidencia 8 de T002 subida por otro | bloquear | 404 (no 403: el 403 revelaría existencia) |
| AB-11 | Las 8 rutas con tienda 11 / evidencia de T001 | bloquear | 200/201/204 como hoy, sin registro |
| AB-12 | AB-03 a AB-10 | observar | respuesta idéntica a hoy (200/201/204/403) + 1 registro por clave y línea `[filtro-tienda]` |
| AB-13 | Analista con A completa + PLA009 y `tiendas: []` en las 8 rutas | bloquear | todo como hoy, sin registro |
| AB-14 | A parcial (PLA001–PLA007) + PLA009, `tiendas: [T001]`, pide tienda 12 | bloquear | 404 (se trata como regla I) |
| AB-15 | `tiendas` ausente / `null` / `[{ cod_tienda: null }]` / `[{ cod_tienda: '' }]` y tienda con `codigo: ''` | bloquear | 404; `GET /tiendas` → `[]` |
| AB-16 | `cod_tienda: ' t001 '` y `cod_tienda: 1` contra `T001` / `1` | bloquear | coincide (200) |
| AB-17 | Tienda 99 inexistente y evidencia 99999 inexistente | ambos | 404 **sin** registro (C-07) |
| AB-18 | Repo de registro que rechaza y otro que lanza síncrono, en `observar` y `bloquear` | ambos | respuesta igual que con repo sano (200 / 404); 0 `unhandledRejection`; `console.warn` sin stack |
| AB-19 | 1 000 `GET /evidencias/{id}/descargar` de evidencias de T002 en el mismo día | observar | ≤ 1 fila por (`900001`,`T002`,ruta,`GET`,fecha); `conteo` final = suma de incrementos volcados |
| AB-20 | Usuario con `nombre`, `correo` y `tiendas[].nombre` con texto marcador y `cod_tienda` con `\n` | observar | ni la tabla (args del repo) ni el log contienen los marcadores ni saltos de línea |
| AB-21 | URL `/api/v1/tiendas/12/implementacion?token=abc` | observar | `ruta` registrada = `/api/v1/tiendas/:tiendaId/implementacion` |
| AB-22 | `FILTRO_TIENDA` ausente / `''` / `bloqear` / `OBSERVAR ` (según política de C-19) | — | 503 genérico en `/api/v1/health`, `/api/v1/tiendas` (sin token) y POST de 1 MB; cuerpo sin nombre de variable; router no invocado; `console.error` con el nombre y sin el valor |
| AB-23 | `FILTRO_TIENDA=bloquear` y caso de uso invocado sin `acceso` | — | 404 para regla I (falla cerrado) |

## 4. Deuda detectada

| ID sugerido | Deuda | Severidad | Área |
|---|---|---|---|
| D-1 (DT-90) | `AccesoFueraDeTienda` guarda número de empleado **sin retención automática** (decisión de David): crece sin límite y depende de limpieza manual. Cerrar con una política de retención acordada (job o purga) | Baja | back / datos |
| D-2 | `DT-10`, `DT-12`, `DT-01` quedan **Parciales** mientras PROD siga en `observar`: el aislamiento real solo existe con `bloquear`. DT-12 conserva el borrado físico de evidencias sin auditoría (fuera de alcance) | — (actualizar) | back |
| D-3 (DT-87, de arquitectura) | Conteos aproximados: el delta en memoria no volcado se pierde al reiniciar/escalar o al vaciar el caché por tope | Baja | back |
| D-4 (DT-89, de arquitectura) | `GET /versiones/:id/adjuntos` y `GET /adjuntos/:id/url-descarga` (regla I) sin filtro por tienda ni estado: SIP-08, siguiente cambio | Media | back |
| D-5 (DT-91) | `GET /tiendas` acepta de regla I parámetros pensados para analistas (`estado=todos`, `sinVersionEspecial`, `planogramaId`, `versionBaseId`); con `bloquear` ya no exponen tiendas ajenas, pero en `observar` siguen enumerando toda la cadena incluidas inactivas | Baja | back |
| D-6 (DT-92) | `obtenerPlanogramasDeTienda` (`tienda.usecases.js:104`) no exige tienda activa, a diferencia de implementación/evidencias (`obtenerTiendaActivaOFallar`): una tienda propia inactiva responde 200 en planogramas y 404 en Mi tienda | Baja | back |
| D-7 (existente, SIP-13) | `errorHandler.js:58` devuelve `err.message` en 500 cuando `NODE_ENV` falta (cae a `development` en `env.js:18`); el mecanismo `variablesInvalidas` de este cambio es la base para cerrarlo en SIP-13 | — | back |
