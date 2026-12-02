# PLAN — SIP-05 + SIP-06 + SIP-07: filtro por tienda del usuario

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Base: `0b7ce83` · rama `seg/sip-05-06-07-filtro-tienda` · Tamaño L · Deudas: DT-10, DT-12, DT-01.
> **No leer ni editar `back/.env`.** **No ejecutar `npm run migrate`** en ningún ambiente.

## Objetivo

Un usuario que solo tiene la regla I (PLA009/PLA010) hoy puede leer, subir, descargar y borrar datos de
implementación de **cualquier** tienda. Con este cambio solo opera sobre las tiendas que CAO le asigna
(`usuario.tiendas[].cod_tienda`); los analistas (regla A completa) siguen viendo todo. El filtro se activa en
dos pasos con `FILTRO_TIENDA=observar|bloquear` (obligatoria) y los accesos a tiendas ajenas quedan
registrados en la tabla nueva `AccesoFueraDeTienda`. En el front, el implementador ve solo sus tiendas,
con preselección si tiene una y un estado vacío si no tiene ninguna.

## Decisiones

| Decisión | Razón |
|---|---|
| La regla vive en `domain/compartido/permisos.js` (`puedeOperarTienda`) y se aplica en el **caso de uso** mediante `exigirTiendaDelUsuario(acceso, codigoTienda, crearError)` | Último punto de decisión (acuerdo de etapa 0); cubre `/evidencias/:id` sin consulta extra. Guard de ruta descartado |
| El caso de uso recibe un objeto `acceso = { usuario, filtro: { modo, registrar }, contexto: { metodo, ruta } }` armado por el controller con `accesoTiendaDe(req)` | El dominio no lee `env` ni Express (hexagonal); el modo llega como puerto |
| `acceso` ausente, `filtro` ausente, `usuario` ausente o `modo !== 'observar'` (igualdad estricta) ⇒ se comporta como `bloquear` | Falla cerrado (C-04) |
| `observar` deja pasar y registra; `bloquear` responde 404 con **la misma fábrica de error** que el recurso inexistente y también registra | 404 indistinguible (C-03); el registro sirve para decidir el paso a `bloquear` |
| `GET /tiendas` **no registra**; en `bloquear` (o sin `acceso`) filtra el resultado en memoria en ambas ramas (`listar` y `listarDisponiblesParaVersionEspecial`) | No hay tienda pedida; registraría cada carga de pantalla. Filtrar en SQL duplicaría la normalización |
| `cod_tienda_pedida` sale de la BD (`tienda.codigo` / `evidencia.tiendaCodigo`), nunca de la URL; recurso inexistente ⇒ 404 **sin** registro | Cardinalidad acotada e imposible inyectar texto (C-07) |
| El evento de registro lo arma el **dominio** solo con `numeroEmpleado`, códigos normalizados, método y ruta-plantilla; el adaptador nunca recibe el objeto `usuario` | Garantiza por construcción que no viajan nombres ni correos (C-14) |
| `normalizarCodigoCentro` se mueve a `domain/compartido/codigoTienda.js`; `implementacion.entity.js` lo re-exporta | `compartido` no debe depender de `implementacion`; `inventarioTienda.js` no se toca |
| `FILTRO_TIENDA` se lee con `trim().toLowerCase()` **antes** de comparar contra `['observar','bloquear']`; ausente, vacía o inválida ⇒ modo degradado (503) | C-19 lo permite si se normaliza antes de decidir; evita un 503 en PROD por un espacio en App Settings sin abrir el filtro por un typo |
| La función pura `leerObligatoriaEnumerada` y el texto del log viven en `back/src/config/variablesObligatorias.js` (sin `process.env`); `env.js` la invoca | Probable sin recargar `env.js` ni depender de `dotenv` (C-19); `env.js` sigue siendo el único lector de `process.env`; reutilizable por SIP-13 |
| Middleware 503 montado **después** de `helmet`/`cors` y **antes** de los `express.json` y del router | El front puede leer el 503 (CORS); no se parsean 21 MB ni se valida el token (C-20) |
| Upsert con `MERGE ... WITH (HOLDLOCK)` por `db.raw` con bindings; caché en memoria que envía **deltas** como máximo cada 5 min por clave | Seguro con varias instancias (C-12) y conteo sin doble suma (C-13) |
| **Sin purga automática** de `AccesoFueraDeTienda` (se elimina `purgarAnterioresA` y el disparo diario de `01_arquitectura.md`) | Decisión de David; limpieza manual documentada; deuda DT-90 |
| Migración **019** se crea pero **no se aplica**; se aplica en DEV al publicar a DEV y en PROD al publicar a PROD, con confirmación de David en ese momento | Acuerdo P2 |
| `FILTRO_TIENDA=observar` se carga en App Settings de DEV y PROD **antes** del push al fork (paso obligatorio en `DESPLIEGUE_AZURE.md`) | Sin la variable toda la API responde 503 (acuerdo P1) |
| Front: `TiendaImplementadorProvider` hace **una** consulta `GET /tiendas?estado=activo` (solo si `rol === 'implementador'`) y expone la lista, el estado y `recargarTiendas`; `ElegirTiendaModal` recibe la lista por props y deja de llamar a `useTiendas` | UX pedía `tiendasDisponibles: number`; se expone la lista completa porque el modal la necesita y así se evita una segunda consulta. Analistas en modo analista no pagan la llamada |
| `useTiendas` expone `error: boolean` | Distinguir "sin tiendas" de "falló la carga" (UX §3) |
| Botón "Reintentar" con `variante="outline"` | `ui/Button` no tiene `secondary` (variantes: `primary`, `outline`, `ghost`, `peligro`) |
| Preselección automática **una sola vez por carga de la app** (ref) | Evita un bucle autoelegir → 404 → descartar → autoelegir si backend y listado discrepan |
| Con 1 tienda conservada en `localStorage` que no está en la lista, no se descarta proactivamente; manda el 404 del backend y el flujo existente `descartarTiendaInvalida` | UX §1; no se revela el motivo y no cambia el comportamiento en `observar` |
| `role="status"`/`role="alert"` se ponen en un `<div>` envolvente dentro de `SinTiendaElegida`; `ui/EmptyState` no se toca | Alcance acotado; la propuesta de `rol` en `EmptyState` queda para el sistema de diseño |
| La tienda propia inactiva del implementador deja "No tienes tiendas asignadas" | Acuerdo P4 |

## Fuera de alcance

- SIP-08: adjuntos por estado/tienda (`GET /versiones/:id/adjuntos`, `GET /adjuntos/:id/url-descarga`) y eliminar `PUT /versiones/:id/tiendas`.
- Auditoría del borrado físico de evidencias (resto de DT-12).
- Cargar `FILTRO_TIENDA` en App Settings y aplicar la migración 019 (lo hace David).
- Activar *App Service logs* con retención (infraestructura).
- Purga automática de `AccesoFueraDeTienda` y cualquier endpoint que la lea.
- Exigir tienda activa en `GET /tiendas/:id/planogramas` (DT-92) y restringir los parámetros de analista en `GET /tiendas` para regla I (DT-91).
- Prop `rol` en `ui/EmptyState` y `error` en el resto de hooks de listado.
- Integrar a `develop` o publicar: la rama espera a que CAO/Nova vuelva (lunes 2026-12-07) y a SIP-09.

## Contratos

Sin endpoints nuevos. Guards de ruta **sin cambio** (el 403 por permiso sigue resolviéndose antes de tocar BD).

| Método y ruta | Con `bloquear`, usuario solo regla I, tienda ajena o lista vacía | Con `observar` |
|---|---|---|
| `GET /api/v1/tiendas` | `200 []` o solo sus tiendas (los filtros `tipo`, `estado`, `sinVersionEspecial` se aplican igual). Forma sin cambio (arreglo) | Igual que hoy |
| `GET /api/v1/tiendas/:tiendaId/planogramas` | `404 { error: { code: 'NOT_FOUND', message: 'Tienda {id} no encontrada' } }` (de `errorNotFound(tiendaId)`) | Igual que hoy + registro |
| `GET /api/v1/tiendas/:tiendaId/implementacion` | 404 de `errorTiendaNoEncontrada()` (`'Tienda no encontrada o inactiva'`); sin versiones ni CATI | Igual que hoy + registro |
| `GET /api/v1/tiendas/:tiendaId/implementacion/productos` | El mismo 404 de tienda, **sin** `details.versionIds`; sin CATI | Igual que hoy + registro |
| `GET /api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias` | El mismo 404 de tienda; no se listan evidencias ni autores | Igual que hoy + registro |
| `POST /api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias` | Orden: 400 (Joi, controller) → 404 de tienda. Sin decodificar, sin blob, sin fila | Igual que hoy + registro |
| `GET /api/v1/evidencias/:id/descargar` | 404 de `errorEvidenciaNoEncontrada(id)` (idéntico a inexistente); sin leer blob | Igual que hoy + registro |
| `DELETE /api/v1/evidencias/:id` | 404 de evidencia **antes** del 403 de autor | Igual que hoy + registro |
| Todas `/api/v1/*` (incluye `/api/v1/health`) en modo degradado | `503 { error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible. Intenta más tarde.' } }`, sin `details` | — |

Regla A (todos PLA001–PLA008) y usuario regla I sobre su propia tienda: todo igual que hoy, sin registro.
Las respuestas no agregan campos (no se expone `tiendaCodigo`, `blob_url`, `acceso` ni `filtro`).

**Tipos TS del front**: sin cambios en `types/`. Cambian firmas internas:
- `useTiendas(...)` → `{ tiendas, cargando, error: boolean, recargar }`.
- `TiendaImplementadorContextValue` agrega `tiendasDisponibles: Tienda[]`, `estadoTiendas: EstadoTiendas`, `recargarTiendas: () => void` con `type EstadoTiendas = 'inactivo' | 'cargando' | 'error' | 'ok'`.
- `ElegirTiendaModalProps` agrega `tiendas: Tienda[]`, `cargando: boolean`, `error: boolean`, `onReintentar: () => void`.

## Datos

Migración **`back/src/infrastructure/db/migrations/019_acceso_fuera_de_tienda.js`** (SIP-13 pasa a 020). Tabla
nueva `AccesoFueraDeTienda`:

| Columna | Tipo knex | Nota |
|---|---|---|
| `id` | `increments('id')` | PK |
| `numero_empleado` | `string(50).notNullable()` | sin nombres |
| `cod_tienda_pedida` | `string(20).notNullable()` | `Tienda.codigo` normalizado |
| `tiendas_usuario` | `string(500).notNullable()` | códigos normalizados unidos por coma, truncados en límite de código; `''` = lista vacía |
| `ruta` | `string(150).notNullable()` | plantilla, p. ej. `/api/v1/tiendas/:tiendaId/implementacion` |
| `metodo` | `string(10).notNullable()` | |
| `modo` | `string(10).notNullable()` | `observar`/`bloquear` del primer acceso del día |
| `fecha` | `date('fecha').notNullable()` | día UTC |
| `primer_acceso`, `ultimo_acceso` | `datetime(...).notNullable()` | UTC, como `010_auditoria_asignaciones.js` |
| `conteo` | `integer('conteo').notNullable().defaultTo(1)` | |

- Índice único `UX_AccesoFueraDeTienda_clave (numero_empleado, cod_tienda_pedida, ruta, metodo, fecha)`;
  índice `IX_AccesoFueraDeTienda_fecha (fecha)` (limpieza manual y consultas por fecha). Sin FK a `Tienda`.
- `up` idempotente con `knex.schema.hasTable`; `down` = `dropTableIfExists('AccesoFueraDeTienda')` con
  comentario: *"El rollback destruye el registro de accesos: usarlo solo en DEV."*
- Retrocompatible: tabla nueva, ningún dato existente cambia. **Sin retención automática**; limpieza manual
  (responsable David) con `DELETE FROM AccesoFueraDeTienda WHERE fecha < @corte`.
- No se aplica en este cambio: `CLAUDE.md` → 019 en "Pendientes" de DEV y PROD.

## Seguridad (controles obligatorios)

| # | Control | Dónde | Cómo se prueba |
|---|---|---|---|
| C-01 | **Bloqueante.** `puedeOperarTienda` falla cerrado: analista → true; si no, solo true si `Array.isArray(u.tiendas)` y algún código normalizado **no vacío** iguala al pedido normalizado **no vacío**. Sin comodines; nunca por perfil o nombre | `domain/compartido/permisos.js` | `test/domain/permisos.test.js` (tabla de casos en T4) |
| C-02 | **Bloqueante.** Filtro inmediatamente después de cargar la tienda/evidencia y antes de toda otra lectura/escritura (versiones, CATI, góndola, base64, blob, repo, 403 de autor) | casos de uso de T9–T11 | Repos falsos con contadores y orden de llamadas |
| C-03 | **Bloqueante.** 404 idéntico al de inexistente (mismo `status`, `code`, `message`, `details`) | T9–T11 | `assert.deepEqual` contra el error del id inexistente |
| C-04 | **Bloqueante.** Sin `acceso`/`filtro`/`usuario` o `modo !== 'observar'` ⇒ lanza | `domain/compartido/accesoTienda.js` | `test/domain/accesoTienda.test.js` |
| C-05 | Todos los controllers pasan `accesoTiendaDe(req)` | controllers de T9–T11 | `test/http/filtroTienda.test.js` (8 rutas, T12) |
| C-06 | **Bloqueante.** `GET /tiendas` filtrado en ambas ramas con `bloquear` o sin `acceso` | `tienda.usecases.js` | `test/domain/tiendaUsecases.test.js` |
| C-07 | `codTiendaPedida` de la BD; inexistente ⇒ sin registro | T5, T9–T11 | Pruebas de T5 y T11 |
| C-08 | **Bloqueante.** `buscarPorId` de evidencia con `select('EvidenciaImplementacion.*', 'Tienda.codigo as tienda_codigo')` y `where('EvidenciaImplementacion.id', id)` | `infrastructure/repositories/evidencia.repository.js` | Prueba `.toSQL()` (T11) |
| C-09 | Respuestas sin campos nuevos | `formatearEvidencia`, controllers | Prueba de claves exactas (T11) |
| C-10 | **Bloqueante.** POST de evidencia ajena: 0 llamadas a `gondolaPerteneceAVersion`, `listarVersionesAsignadas`, `subir`, `crear` | `agregarEvidencia` | Regresión SIP-05 (T11) |
| C-11 | **Bloqueante.** `registrar` nunca lanza ni deja promesas sin `.catch`; el dominio además lo envuelve en `try/catch` | `filtroTienda.js`, `accesoTienda.js` | T7: repo que rechaza y que lanza; 0 `unhandledRejection` |
| C-12 | **Bloqueante.** `MERGE` constante, todo por bindings, `;` final; reintento único ante 2627/2601 | `accesoFueraDeTienda.repository.js` | T6: SQL idéntico entre llamadas; ningún `${` en el SQL |
| C-13 | El caché envía deltas (`pendiente`) y no totales; tras vaciar el mapa se usa el mismo `MERGE` | `filtroTienda.js` | T7 con reloj inyectado |
| C-14 | Registro sin nombres/correo/token; truncados (50/20/500); ruta plantilla; sin `\n` | dominio (evento) + `filtroTienda.js` + `accesoTiendaDe` | T5 y T7 con marcadores |
| C-15 | Caché ≤ 5 000 claves y limpieza al cambiar de día | `filtroTienda.js` | T7: 5 001 claves → `size <= 5000` |
| C-16 | Sin registro en `GET /tiendas`, regla A ni tienda propia | T5, T9 | Espía de `registrar` |
| C-17 | Ningún `DELETE`/purga sobre `AccesoFueraDeTienda` en el código; limpieza manual documentada | T6, T7, T18 | Revisión del diff (`grep -n "delete\|purgar"` vacío en esos archivos) |
| C-18 | Ningún endpoint expone la tabla | — | `rutasProtegidas.test.js` sin rutas nuevas |
| C-19 | **Bloqueante.** Variable obligatoria sin fallback | `config/variablesObligatorias.js`, `env.js` | T1 con fuente inyectada |
| C-20 | **Bloqueante.** 503 genérico antes de parsers y router | `middlewares/servicioNoDisponible.js`, `app.js` | `test/http/servicioNoDisponible.test.js` |
| C-21 | Nombre (nunca valor) solo en `console.error` de arranque | `index.js` + `mensajeVariablesInvalidas` | T1 |
| C-22 | Pruebas HTTP fijan `FILTRO_TIENDA` antes del `require` y sustituyen `filtroTienda.js` | `matrizPermisos.test.js`, `filtroTienda.test.js` | `npm test` sin `back/.env` (CI) |
| C-23 | Migración idempotente y reversible, no aplicada | `019_acceso_fuera_de_tienda.js` | Revisión + `migrate:status` (no `migrate`) |
| C-24 | Script DEV→PROD ignora la tabla (sin agregarla a `ORDEN_TABLAS`) | `scripts/migracion-dev-prod/plan.js` | `test/scripts/migracion-dev-prod.test.js` |
| C-25 | Variable antes del código en el despliegue; aviso de *Health check* | `DESPLIEGUE_AZURE.md` | Revisión del diff de docs |

## UX (resumen para implementar)

Sin componentes ni tokens nuevos. Base: `ui/EmptyState`, `ui/Button`, clase existente `elegir-tienda__cargando`.

| Situación (lista de `GET /tiendas?estado=activo`) | Qué renderiza `SinTiendaElegida` | Chip del topbar |
|---|---|---|
| `estadoTiendas` `'inactivo'`/`'cargando'`, o `'ok'` con 1 tienda mientras se autoelige | `<p className="elegir-tienda__cargando" role="status">Cargando tiendas…</p>` | Como hoy ("Elegir tienda") |
| `'error'` | `<div role="alert"><EmptyState titulo="No se pudieron cargar tus tiendas" hint="Revisa tu conexión e inténtalo de nuevo." accion={<Button variante="outline" onClick={recargarTiendas}>Reintentar</Button>} /></div>` | Como hoy |
| `'ok'` y 0 tiendas | `<div role="status"><EmptyState titulo="No tienes tiendas asignadas" hint="Solicita acceso a Mesa de Ayuda." /></div>` (sin acción) | **Oculto** (`return null`) |
| `'ok'` y 1 tienda | Se elige sola (sin toast, sin modal, sin mover foco) | Con tienda: **sin** botón "Cambiar" (queda `<span>` de solo lectura con `title`) |
| `'ok'` y ≥ 2 | Como hoy: `Elige tu tienda` / `Para ver los planogramas que te toca montar, primero elige la tienda en la que trabajas.` / `Elegir tienda` | Como hoy |

- `ElegirTiendaModal`: lista vacía **sin búsqueda** → `titulo="No tienes tiendas asignadas"` `hint="Solicita acceso a Mesa de Ayuda."`;
  con búsqueda sin coincidencias → sin cambio (`Ninguna tienda coincide` / `Prueba con otro nombre o código.`);
  `error` → mismo `EmptyState` de error con "Reintentar" (`onReintentar`); cargando → sin cambio (`Cargando tiendas…`).
- Toast de 404 sin cambio: `La tienda guardada ya no está disponible. Elige tu tienda de nuevo.`
- El 503 no tiene pantalla propia: el toast existente de `useTiendas` muestra el `message` del servidor y la página muestra el estado de error.
- Sin estilos nuevos; ningún valor literal; `TiendaImplementadorChip.css` no se toca.

## Tareas

### T1 — Variable obligatoria `FILTRO_TIENDA` y modo degradado en configuración
- **Archivos**: crear `back/src/config/variablesObligatorias.js` · modificar `back/src/config/env.js`, `back/.env.example`, `back/index.js` · crear `back/test/config/variablesObligatorias.test.js`
- **Qué hacer**:
  - `variablesObligatorias.js` (sin `process.env`, sin `dotenv`):
    - `leerObligatoriaEnumerada(nombre: string, validos: string[], fuente: object) → string | null`: `const v = String(fuente?.[nombre] ?? '').trim().toLowerCase(); return validos.includes(v) ? v : null;` (vacío ⇒ `null`). Nunca un valor por defecto.
    - `mensajeVariablesInvalidas(nombres: string[]) → string`: `` `[config] Variables obligatorias ausentes o inválidas: ${nombres.join(', ')}. La API responde 503.` `` (solo nombres).
  - `env.js`: antes del `module.exports`, `const MODOS_FILTRO_TIENDA = ['observar', 'bloquear']; const variablesInvalidas = []; const modoFiltroTienda = leerObligatoriaEnumerada('FILTRO_TIENDA', MODOS_FILTRO_TIENDA, process.env); if (!modoFiltroTienda) variablesInvalidas.push('FILTRO_TIENDA');`. Exportar `filtroTienda: { modo: modoFiltroTienda }` y `variablesInvalidas: Object.freeze(variablesInvalidas)` con un comentario que explique el mecanismo (reutilizable por SIP-13).
  - `.env.example`: `FILTRO_TIENDA=observar` con comentario: obligatoria, `observar` registra sin bloquear, `bloquear` aplica el filtro; ausente o inválida ⇒ la API responde 503.
  - `index.js`: tras cargar `env`, `if (env.variablesInvalidas.length) console.error(mensajeVariablesInvalidas(env.variablesInvalidas));` (la app levanta igual).
- **Criterios de aceptación**:
  - [ ] Ningún archivo fuera de `env.js` lee `process.env.FILTRO_TIENDA`.
  - [ ] No existe `|| 'observar'` ni otro fallback.
  - [ ] El log de arranque contiene el nombre y nunca el valor.
- **Pruebas** (`test/config/variablesObligatorias.test.js`): `{X:'observar'}`→`'observar'`; `{X:' BLOQUEAR '}`→`'bloquear'`; `{}`, `{X:''}`, `{X:'bloqear'}`, `{X:'*'}`→`null`; `mensajeVariablesInvalidas(['FILTRO_TIENDA'])` contiene `FILTRO_TIENDA` y, construido tras leer `{FILTRO_TIENDA:'valor-secreto'}`, no contiene `valor-secreto` (C-19, C-21).
- **Depende de**: —

### T2 — Middleware 503 de servicio no disponible
- **Archivos**: crear `back/src/infrastructure/http/middlewares/servicioNoDisponible.js` · modificar `back/src/infrastructure/http/app.js`, `back/test/http/matrizPermisos.test.js` · crear `back/test/http/servicioNoDisponible.test.js`
- **Qué hacer**:
  - `crearServicioNoDisponible(variablesInvalidas: string[]) → (req, res, next) => void`: si la lista está vacía, `next()`; si no, `res.status(503).json({ error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible. Intenta más tarde.' } })` sin `details` y sin pasar por `errorHandler`. La decisión se toma una vez al crear el middleware.
  - `app.js`: `app.use('/api/v1', crearServicioNoDisponible(env.variablesInvalidas));` **después** de `cors` y **antes** del primer `express.json` (línea del `pdf-planograma`).
  - `matrizPermisos.test.js`: `process.env.FILTRO_TIENDA = 'bloquear';` junto a `CAO_BASE_URL`, antes de cualquier `require` de `src`.
- **Criterios de aceptación**:
  - [ ] Con lista no vacía, `GET /api/v1/health`, `GET /api/v1/tiendas` sin token y `POST /api/v1/agente-extractor/pdf-planograma` con body de 1 MB → 503 con el cuerpo exacto; el router no se invoca.
  - [ ] `JSON.stringify(body)` no contiene `FILTRO`, `TIENDA` ni `observar`.
  - [ ] Con lista vacía, la petición llega al siguiente middleware.
- **Pruebas** (`test/http/servicioNoDisponible.test.js`): app mínima de Express con `helmet`, `cors`, el middleware, `express.json` y un router contador montados en el mismo orden que `app.js`; casos anteriores (C-20, AB-22).
- **Depende de**: T1

### T3 — Migración 019 `AccesoFueraDeTienda`
- **Archivos**: crear `back/src/infrastructure/db/migrations/019_acceso_fuera_de_tienda.js`
- **Qué hacer**: tabla, índices y `down` como en **Datos**. Comentario de cabecera: propósito (SIP-05/06/07), sin nombres de empleados, sin retención automática (limpieza manual), rollback solo en DEV. Seguir el estilo de `010_auditoria_asignaciones.js`.
- **Criterios de aceptación**:
  - [ ] `up` idempotente (`hasTable`); índice único con las 5 columnas en el orden indicado; sin FK.
  - [ ] No se ejecuta `npm run migrate` en ningún ambiente.
- **Pruebas**: `node --check` (hook) y revisión; `npm run migrate:status` solo si el revisor lo pide (muestra 019 pendiente).
- **Depende de**: —

### T4 — Regla de dominio `puedeOperarTienda`
- **Archivos**: crear `back/src/domain/compartido/codigoTienda.js` · modificar `back/src/domain/compartido/permisos.js`, `back/src/domain/implementacion/implementacion.entity.js`, `back/test/domain/permisos.test.js`
- **Qué hacer**:
  - `codigoTienda.js`: mover `normalizarCodigoCentro(codigo) → string` (mismo cuerpo) y exportarlo; `implementacion.entity.js` lo importa de ahí y lo re-exporta con el mismo nombre (sin tocar `inventarioTienda.js`).
  - `permisos.js`: 
    - `puedeOperarTienda(usuario, codigoTienda) → boolean`: `if (esAnalista(usuario)) return true; const pedido = normalizarCodigoCentro(codigoTienda); if (!pedido || !Array.isArray(usuario?.tiendas)) return false; return usuario.tiendas.some((t) => { const c = normalizarCodigoCentro(t?.cod_tienda); return c !== '' && c === pedido; });`
    - `codigosTiendaDelUsuario(usuario) → string[]`: códigos normalizados no vacíos de `usuario.tiendas` (`[]` si no es arreglo).
    - `filtrarTiendasDelUsuario(usuario, tiendas) → object[]`: `tiendas.filter((t) => puedeOperarTienda(usuario, t.codigo))`.
    - Exportar las tres.
- **Criterios de aceptación**:
  - [ ] No hay valores comodín ni decisiones por `perfiles`/`nombre`.
- **Pruebas** (`permisos.test.js`, C-01, AB-14/15/16): A completa sin tiendas → true; A completa + PLA009 → true; PLA001–PLA007 + PLA009 con `[T001]` pidiendo `T002` → false y pidiendo `T001` → true; `tiendas` `undefined`/`null`/`{}`/`[]` → false; `cod_tienda: null` vs `''` → false; `' t001 '` vs `'T001'` → true; `1` vs `'1'` → true; `'*'` vs `'T002'` → false; usuario `null` → false; `filtrarTiendasDelUsuario` con regla I `[T001]` sobre `[T001,T002]` → solo T001 y con regla A → ambas.
- **Depende de**: —

### T5 — Puerto de acceso: `exigirTiendaDelUsuario`
- **Archivos**: crear `back/src/domain/compartido/accesoTienda.js`, `back/src/domain/accesoTienda/accesoFueraDeTienda.repository.js` (contrato documentado, solo JSDoc + `module.exports = {}` siguiendo el estilo de los contratos existentes en `domain/*/*.repository.js`), `back/test/domain/accesoTienda.test.js`
- **Qué hacer** en `accesoTienda.js`:
  - `MODOS_FILTRO_TIENDA = Object.freeze({ OBSERVAR: 'observar', BLOQUEAR: 'bloquear' })`.
  - `eventoFueraDeTienda(acceso, codigoTienda) → { numeroEmpleado, codTiendaPedida, tiendasUsuario: string[], metodo, ruta, modo }`: solo `String(acceso.usuario.numeroEmpleado ?? '')`, `normalizarCodigoCentro(codigoTienda)`, `codigosTiendaDelUsuario(acceso.usuario)`, `acceso.contexto?.metodo`, `acceso.contexto?.ruta`, `acceso.filtro?.modo ?? 'bloquear'`. Nunca `nombre`, `correo` ni el objeto `usuario`.
  - `exigirTiendaDelUsuario(acceso, codigoTienda, crearError) → void`:
    1. `if (!acceso?.usuario) throw crearError();`
    2. `if (puedeOperarTienda(acceso.usuario, codigoTienda)) return;`
    3. `try { acceso.filtro?.registrar?.(eventoFueraDeTienda(acceso, codigoTienda)); } catch { /* el registro nunca rompe la petición */ }`
    4. `if (acceso.filtro?.modo !== MODOS_FILTRO_TIENDA.OBSERVAR) throw crearError();`
  - `tiendasVisibles(acceso, tiendas) → object[]`: si `acceso?.filtro?.modo === 'observar'` devuelve `tiendas`; si no, `filtrarTiendasDelUsuario(acceso?.usuario, tiendas)` (no registra).
  - Contrato del repositorio: `registrar({ numeroEmpleado, codTiendaPedida, tiendasUsuario: string, ruta, metodo, modo, fecha: 'YYYY-MM-DD', incremento: number, ahora: Date }) → Promise<void>`. **Sin** `purgarAnterioresA`.
- **Criterios de aceptación**:
  - [ ] Regla A y tienda propia: `registrar` no se llama (C-16).
  - [ ] `registrar` que lanza síncrono no cambia el resultado (pasa en `observar`, lanza el error inyectado en `bloquear`).
- **Pruebas** (`accesoTienda.test.js`, C-04, C-14, AB-23): sin `acceso`, `{ usuario }` sin `filtro`, `modo: 'Observar'`, `modo: null` → lanza el error inyectado; `modo: 'observar'` → no lanza y `registrar` 1 vez con `codTiendaPedida 'T002'`; `acceso` sin `usuario` en `observar` → lanza; usuario con `nombre: 'NOMBRE SECRETO'`, `correo: 'x@y'`, `tiendas: [{ cod_tienda: 'T001\nFALSO', nombre: 'TIENDA X' }]` → `JSON.stringify(evento)` sin los marcadores ni `\n`; `tiendasVisibles` en `observar`/`bloquear`/sin `acceso`.
- **Depende de**: T4

### T6 — Repositorio `AccesoFueraDeTienda` (MERGE)
- **Archivos**: crear `back/src/infrastructure/repositories/accesoFueraDeTienda.repository.js`, `back/test/infrastructure/accesoFueraDeTienda.repository.test.js`
- **Qué hacer**:
  - `crearRepositorio(db)` (para pruebas) y export por defecto con la conexión de `infrastructure/db/connection.js`. Método `registrar(fila) → Promise<void>`.
  - SQL constante en una `const` del módulo (nombre de tabla fijo, todos los valores `?`):
    `MERGE AccesoFueraDeTienda WITH (HOLDLOCK) AS destino USING (SELECT ? AS numero_empleado, ? AS cod_tienda_pedida, ? AS tiendas_usuario, ? AS ruta, ? AS metodo, ? AS modo, ? AS fecha, ? AS incremento, ? AS ahora) AS origen ON destino.numero_empleado = origen.numero_empleado AND destino.cod_tienda_pedida = origen.cod_tienda_pedida AND destino.ruta = origen.ruta AND destino.metodo = origen.metodo AND destino.fecha = origen.fecha WHEN MATCHED THEN UPDATE SET conteo = destino.conteo + origen.incremento, ultimo_acceso = CASE WHEN origen.ahora > destino.ultimo_acceso THEN origen.ahora ELSE destino.ultimo_acceso END WHEN NOT MATCHED THEN INSERT (numero_empleado, cod_tienda_pedida, tiendas_usuario, ruta, metodo, modo, fecha, primer_acceso, ultimo_acceso, conteo) VALUES (origen.numero_empleado, origen.cod_tienda_pedida, origen.tiendas_usuario, origen.ruta, origen.metodo, origen.modo, origen.fecha, origen.ahora, origen.ahora, origen.incremento);`
  - `db.raw(SQL, [..9 valores..])`. Si el error trae `number` 2627 o 2601, reintentar una vez; si vuelve a fallar, propagar (lo atrapa `filtroTienda.js`).
  - Ningún `DELETE` ni purga (C-17).
- **Criterios de aceptación**:
  - [ ] Ningún `${` dentro del SQL; el `;` final presente.
- **Pruebas**: `db` falso con `raw` espía: dos llamadas con valores distintos → mismo SQL, valores en `bindings` en el orden esperado; primer `raw` rechaza con `{ number: 2627 }` → se llama 2 veces y resuelve; error distinto → 1 llamada y rechaza (C-12).
- **Depende de**: T3, T5

### T7 — Adaptador `filtroTienda` (modo, caché, log)
- **Archivos**: crear `back/src/infrastructure/accesoTienda/filtroTienda.js`, `back/test/infrastructure/filtroTienda.test.js`
- **Qué hacer**:
  - `crearFiltroTienda({ modo, repo, ahora = () => new Date(), log = console, intervaloMs = 5 * 60 * 1000, maxClaves = 5000 }) → { modo, registrar(evento): void, _tamanoCache(): number }`. Export por defecto: `crearFiltroTienda({ modo: env.filtroTienda.modo, repo: require('../repositories/accesoFueraDeTienda.repository') })`.
  - `registrar(evento)` es **síncrono** y todo su cuerpo va en `try { … } catch (err) { log.warn('[filtro-tienda] no se pudo registrar:', err?.message); }`:
    1. `fecha = ahora().toISOString().slice(0, 10)`; si cambió respecto del último día visto, `cache.clear()`.
    2. Normaliza y trunca: `numeroEmpleado` a 50, `codTiendaPedida` a 20, `tiendasUsuario` = `evento.tiendasUsuario` unidos por `,` agregando códigos mientras el total quepa en 500 (corte en límite de código), `ruta` a 150, `metodo` a 10.
    3. `clave = [numeroEmpleado, codTiendaPedida, metodo, ruta, fecha].join('|')`. Si no existe y `cache.size >= maxClaves`, `cache.clear()`. Entrada `{ pendiente, ultimaEscritura }`.
    4. Primer acceso de la clave: escribir con `incremento 1`. Siguientes: `pendiente++`; si `ahora - ultimaEscritura >= intervaloMs`, escribir con `incremento = pendiente` y `pendiente = 0`.
    5. Escribir = `repo.registrar({...fila, modo, fecha, incremento, ahora}).catch((err) => log.warn('[filtro-tienda] no se pudo registrar:', err?.message))` + una línea `log.warn('[filtro-tienda] modo=… numeroEmpleado=… tienda=… tiendasUsuario=… METODO ruta conteo=…')` con los campos ya normalizados. Nunca stack ni SQL.
  - Sin purga (C-17).
- **Criterios de aceptación**:
  - [ ] Ninguna excepción ni promesa rechazada escapa de `registrar`.
  - [ ] Se envían deltas, nunca el total acumulado (C-13).
- **Pruebas** (C-11, C-13, C-14, C-15, AB-18/19/20): repo que rechaza y repo que lanza síncrono → `registrar` retorna; con `process.on('unhandledRejection')` espiado y un `await` de microtareas, 0 eventos; `log.warn` contiene `err.message` y no `stack`. Reloj inyectado: 3 accesos en el minuto 0 → 1 escritura `incremento 1`; 4 más y avanzar 5 min → 1 escritura `incremento 6`; la suma de incrementos = accesos volcados. Cambio de día → nueva escritura `incremento 1`. 5 001 claves → `_tamanoCache() <= 5000`. 1 000 accesos con la misma clave → todas las escrituras con la misma clave. Marcadores de nombre/correo ausentes en `log` y en args del repo; `tiendasUsuario` con 200 códigos largos → `length <= 500` y termina en un código completo.
- **Depende de**: T6

### T8 — `accesoTiendaDe(req)` en la capa de aplicación
- **Archivos**: crear `back/src/application/compartido/accesoTienda.js`, `back/test/application/accesoTienda.test.js`
- **Qué hacer**: `accesoTiendaDe(req, filtro = filtroTienda) → { usuario: req.usuario, filtro, contexto: { metodo: req.method, ruta: \`${req.baseUrl}${req.route?.path ?? ''}\` } }`. Nunca `req.originalUrl`, query, headers ni body.
- **Criterios de aceptación**:
  - [ ] Con `baseUrl '/api/v1/tiendas'`, `route.path '/:tiendaId/implementacion'` y `originalUrl '/api/v1/tiendas/12/implementacion?token=abc'` → `ruta === '/api/v1/tiendas/:tiendaId/implementacion'` (AB-21).
- **Pruebas**: el caso anterior y `/api/v1/evidencias` + `/:id/descargar`.
- **Depende de**: T7

### T9 — Tiendas: listado filtrado y planogramas de la tienda
- **Archivos**: modificar `back/src/domain/tienda/tienda.usecases.js`, `back/src/application/tiendas/tiendas.controller.js` · crear `back/test/domain/tiendaUsecases.test.js`
- **Qué hacer**:
  - `listarTiendas(repo, filtros, acceso)`: obtener el resultado de la rama que toque (sin cambiar la consulta) y devolver `tiendasVisibles(acceso, resultado)`.
  - `obtenerPlanogramasDeTienda(repo, tiendaId, filtros, acceso)`: tras `buscarPorId` y el 404 actual, `exigirTiendaDelUsuario(acceso, tienda.codigo, () => errorNotFound(tiendaId))`, y luego `listarPlanogramasPublicados`.
  - Controller `listar` y `obtenerPlanogramas`: pasar `accesoTiendaDe(req)` como último argumento. `crear`/`editar` sin cambio.
- **Criterios de aceptación**:
  - [ ] C-06, C-16, AB-01, AB-02, AB-03, AB-17.
- **Pruebas** (`tiendaUsecases.test.js`, repo falso): regla I `[T001]` en `bloquear` con `sinVersionEspecial=true` y con `estado='todos'` → solo T001; `[]` → `[]`; regla A → todas; sin `acceso` → solo T001; `observar` → todas y `registrar` 0 veces. Planogramas: tienda 12 (`T002`) en `bloquear` → error `deepEqual` al de la tienda 99 inexistente y `listarPlanogramasPublicados` 0 llamadas, `registrar` 1; `observar` → resultado normal + 1 registro; tienda 99 → 404 sin registro; T001 → resultado normal sin registro.
- **Depende de**: T5, T8

### T10 — Implementación: resumen y productos de la tienda
- **Archivos**: modificar `back/src/domain/implementacion/implementacion.usecases.js`, `back/src/application/implementacion/implementacion.controller.js`, `back/test/domain/implementacionUsecases.test.js`
- **Qué hacer**:
  - Nuevo exportado `obtenerTiendaDelUsuarioOFallar(repo, tiendaId, acceso) → Promise<tienda>` = `obtenerTiendaActivaOFallar` + `exigirTiendaDelUsuario(acceso, tienda.codigo, errorTiendaNoEncontrada)`.
  - `obtenerResumenImplementacion(repo, inventarioPort, tiendaId, acceso)` y `obtenerProductosImplementacion(repo, inventarioPort, tiendaId, versionIds, skuRepo, acceso)` usan el helper nuevo como **primera** llamada (antes de `listarVersionesAsignadas`/`obtenerVersionesAsignadasOFallar` y CATI).
  - `obtenerTiendaActivaOFallar` y `obtenerProductosPorVersion` **no cambian** (ruta de analista).
  - Controller `obtenerResumen`/`obtenerProductos`: pasar `accesoTiendaDe(req)`.
  - Actualizar las pruebas existentes de estos casos de uso para pasar un `acceso` de analista (`{ usuario: { numeroEmpleado: '1', permisos: PLA001–PLA010, tiendas: [] }, filtro: { modo: 'bloquear', registrar() {} } }`); sin `acceso` ahora fallan cerrado.
- **Criterios de aceptación**:
  - [ ] AB-04, AB-05 (sin `details.versionIds`), AB-11, AB-13.
- **Pruebas**: tienda 12 `T002` en `bloquear` → error `deepEqual` al de tienda inexistente; `listarVersionesAsignadas` 0 y puerto de inventario 0; productos con versión 34 asignada solo a la 12 → mismo 404 de tienda sin `details`; T001 → resultado normal; `observar` → resultado normal + 1 registro; analista con `tiendas: []` → normal sin registro.
- **Depende de**: T5, T8

### T11 — Evidencias: listar, subir, descargar y eliminar
- **Archivos**: modificar `back/src/infrastructure/repositories/evidencia.repository.js`, `back/src/domain/evidencia/evidencia.repository.js` (JSDoc de `buscarPorId`: incluye `tiendaCodigo`), `back/src/domain/evidencia/evidencia.usecases.js`, `back/src/application/evidencias/evidencias.controller.js`, `back/test/domain/evidencia.test.js` · crear `back/test/infrastructure/evidencia.repository.test.js`
- **Qué hacer**:
  - Repo `buscarPorId(id)`: `db(TABLA_EVIDENCIA).leftJoin('Tienda', 'Tienda.id', 'EvidenciaImplementacion.tienda_id').select('EvidenciaImplementacion.*', 'Tienda.codigo as tienda_codigo').where('EvidenciaImplementacion.id', id).first()`. `mapEvidencia` agrega `tiendaCodigo: row.tienda_codigo ?? null` (en listados queda `null`, no se usa). Exportar una función que arme la query (o permitir inyectar `db`) para probar `.toSQL()`.
  - `validarTiendaYVersion(implementacionRepo, tiendaId, versionId, acceso)`: `obtenerTiendaDelUsuarioOFallar` (de T10) y después `obtenerVersionesAsignadasOFallar`.
  - `listarEvidencias(..., usuario, acceso)` y `agregarEvidencia(..., datos, autor, acceso)`: pasan `acceso` a `validarTiendaYVersion`. En `agregarEvidencia` el orden queda: `normalizarAutor` → `validarTiendaYVersion` → `gondolaPerteneceAVersion` → `decodificarBase64` → `subir` → `crear`.
  - `descargarEvidencia(evidenciaRepo, blobStorage, id, acceso)` y `eliminarEvidencia(evidenciaRepo, blobStorage, id, usuario, acceso)`: `buscarEvidenciaOFallar` → `exigirTiendaDelUsuario(acceso, evidencia.tiendaCodigo, () => errorEvidenciaNoEncontrada(id))` → luego `blobStorage.descargar` / `puedeEliminar` (403).
  - `formatearEvidencia` sin cambios (no expone `tiendaCodigo`).
  - Controller: los 4 handlers pasan `accesoTiendaDe(req)` como último argumento.
  - Actualizar las pruebas existentes para pasar un `acceso` de analista.
- **Criterios de aceptación**:
  - [ ] C-08, C-09, C-10; AB-06 a AB-10, AB-17.
- **Pruebas** (`evidencia.test.js`):
  - Regresión SIP-05: regla I `[T001]`, tienda 12 `T002`, `bloquear`, body válido → 404 de tienda `deepEqual` al inexistente; contadores `listarVersionesAsignadas 0`, `gondolaPerteneceAVersion 0`, `subir 0`, `crear 0`; con tienda 11 `T001` → `crear 1`. En `observar` con T002 → sube como hoy + 1 registro.
  - Regresión SIP-07: evidencia 7 `{ tiendaId: 12, tiendaCodigo: 'T002' }` → 404 `deepEqual` al de la evidencia 99999 y `blobStorage.descargar` 0; `tiendaCodigo: null` → 404.
  - `DELETE`: evidencia 7 de T002 subida por `900001` (el propio usuario) → 404 (no 204); evidencia 8 de T002 de otro autor → 404 (no 403); `eliminar` 0. Evidencia de T001 de otro → 403 como hoy.
  - Listar T002 → 404 y `listarPorTiendaYVersion` 0; T001 → claves de cada evidencia exactamente `id, nombre_original, tipo_mime, tamano_bytes, subido_por, subido_por_nombre, created_at, puedeEliminar`.
  - `evidencia.repository.test.js`: `.toSQL().sql` contiene `left join [Tienda]`, `[Tienda].[codigo] as [tienda_codigo]` y `where [EvidenciaImplementacion].[id] = ?`; `mapEvidencia` toma `id` y `created_at` de la evidencia.
- **Depende de**: T10

### T12 — Pruebas HTTP de las 8 rutas y ajuste de la matriz de permisos
- **Archivos**: crear `back/test/http/filtroTienda.test.js` · modificar `back/test/http/matrizPermisos.test.js`
- **Qué hacer**:
  - `matrizPermisos.test.js`: además de `FILTRO_TIENDA` (T2), `reemplazarModulo('infrastructure/accesoTienda/filtroTienda.js', { modo: 'bloquear', registrar: () => {} })` antes de cargar `app.js` (C-22). Las expectativas existentes (403 antes de BD, `'pasa'`) no cambian.
  - `filtroTienda.test.js` (mismo patrón de `reemplazarModulo` que `matrizPermisos.test.js`): `FILTRO_TIENDA` fijado antes del `require`; stubs de `caoAuthClient` (usuarios `tienda` = `{ numeroEmpleado: '900001', permisos: ['PLA009','PLA010'], tiendas: [{ cod_tienda: 'T001' }] }`, `analista` A completa + PLA009 con `tiendas: []`), `tienda.repository`, `implementacion.repository`, `evidencia.repository`, `skuVersion.repository`, `cati/inventarioTienda`, `storage/blobClient` (contadores) y `accesoTienda/filtroTienda.js` con `modo` mutable entre casos y `registrar` espía. Datos: tienda 11 `T001` activa, 12 `T002` activa, versión 34 asignada a ambas, evidencias 7 (T002, autor 900001) y 9 (T001, autor 900001).
- **Criterios de aceptación**:
  - [ ] `bloquear`, usuario tienda: las 8 rutas con tienda 12 / evidencia 7 → 404 (`GET /tiendas` → solo T001); con tienda 11 / evidencia 9 → 200/201/204 (C-05, AB-11).
  - [ ] `observar`: las mismas peticiones a la 12 responden como hoy y `registrar` recibe una llamada por petición con la ruta plantilla.
  - [ ] Analista: todo 200/201/204 y `registrar` 0 (AB-13).
  - [ ] POST a la 12 en `bloquear`: contador de `blobClient.subir` 0.
- **Pruebas**: este mismo archivo.
- **Depende de**: T2, T9, T10, T11

### T13 — Script DEV→PROD ignora `AccesoFueraDeTienda`
- **Archivos**: modificar `back/scripts/migracion-dev-prod/plan.js`, `back/test/scripts/migracion-dev-prod.test.js`
- **Qué hacer**: `const TABLAS_EXCLUIDAS = Object.freeze(['AccesoFueraDeTienda']);` y en `compararEsquema` (bucle de "tabla extra en PROD") saltar las excluidas; exportarla. **No** agregarla a `ORDEN_TABLAS`; comentario: contiene números de empleado y es propia de cada ambiente.
- **Criterios de aceptación**:
  - [ ] Esquema PROD con `AccesoFueraDeTienda` → sin diferencia; `ORDEN_TABLAS` no la contiene (C-24).
- **Pruebas**: los dos casos anteriores en `migracion-dev-prod.test.js`.
- **Depende de**: —

### T14 — `useTiendas` expone `error`
- **Archivos**: modificar `front/src/hooks/useTiendas.ts`
- **Qué hacer**: `const [error, setError] = useState(false);` `setError(false)` al iniciar cada carga (y cuando `filtros === null`), `setError(true)` en el `catch` (el toast actual se mantiene). Retornar `{ tiendas, cargando, error, recargar }`. Los demás llamadores no cambian.
- **Criterios de aceptación**:
  - [ ] Tras un fallo, `tiendas === []` y `error === true`; tras `recargar` exitoso, `error === false`.
- **Pruebas**: cubierto por `npx tsc -b` y por la prueba manual; la lógica de decisión se prueba en T15.
- **Depende de**: —

### T15 — Función pura `resolverSeleccionInicial`
- **Archivos**: crear `front/src/domain/implementacion/seleccionTienda.ts`, `front/src/domain/implementacion/seleccionTienda.test.ts`
- **Qué hacer**:
  ```ts
  export type SeleccionInicial = 'conservar' | 'sin-tiendas' | 'elegir' | { auto: TiendaImplementador };
  export function resolverSeleccionInicial(
    tiendas: Pick<Tienda, 'id' | 'codigo' | 'nombre'>[],
    actual: TiendaImplementador | null,
  ): SeleccionInicial
  ```
  `actual !== null` → `'conservar'`; 0 → `'sin-tiendas'`; 1 → `{ auto: { id, codigo, nombre } }`; ≥ 2 → `'elegir'`.
- **Criterios de aceptación**:
  - [ ] Sin dependencias de React.
- **Pruebas** (Vitest): los 4 casos, y que `auto` solo copie `id`, `codigo`, `nombre`.
- **Depende de**: —

### T16 — Front: provider, estado vacío, chip y modal
- **Archivos**: modificar `front/src/context/TiendaImplementadorContext.tsx`, `front/src/components/dominio/implementacion/SinTiendaElegida/SinTiendaElegida.tsx`, `front/src/components/dominio/implementacion/TiendaImplementadorChip/TiendaImplementadorChip.tsx`, `front/src/components/dominio/implementacion/ElegirTiendaModal/ElegirTiendaModal.tsx`
- **Qué hacer**:
  - Provider: `const { rol } = useAuth();` (`context/AuthContext`); `const SOLO_ACTIVAS = { estado: 'activo' } as const` a nivel de módulo; `const { tiendas, cargando, error, recargar } = useTiendas(rol === 'implementador' ? SOLO_ACTIVAS : null);` `estadoTiendas`: `rol !== 'implementador'` → `'inactivo'`; `cargando` → `'cargando'`; `error` → `'error'`; si no `'ok'`. Exponer `tiendasDisponibles: tiendas`, `estadoTiendas`, `recargarTiendas: recargar` (memoizados).
  - Preselección: `const autoHecha = useRef(false);` `useEffect`: si `estadoTiendas === 'ok'` y `!autoHecha.current`, `const r = resolverSeleccionInicial(tiendas, tienda)`; si `typeof r === 'object'`, `autoHecha.current = true; elegirTienda(r.auto);`. Sin toast.
  - `descartarTiendaInvalida`: igual que hoy, pero `setSelectorAbierto(!(estadoTiendas === 'ok' && tiendas.length <= 1))` (con 0 se ve el estado vacío; con 1 se reelige sola si aún no se autoeligió).
  - Modal: renderizar con `tiendas={tiendas} cargando={estadoTiendas === 'cargando' || estadoTiendas === 'inactivo'} error={error} onReintentar={recargar}`; en el modal quitar `useTiendas` y `SOLO_ACTIVAS`, y aplicar los textos de **UX**.
  - `SinTiendaElegida`: ramas de la tabla de **UX** según `estadoTiendas` y `resolverSeleccionInicial(tiendasDisponibles, tienda)`.
  - Chip: `if (!tienda && estadoTiendas === 'ok' && tiendasDisponibles.length === 0) return null;` con tienda, renderizar el botón "Cambiar" solo si `!(estadoTiendas === 'ok' && tiendasDisponibles.length === 1)`.
- **Criterios de aceptación**:
  - [ ] Con 0 tiendas: texto exacto "No tienes tiendas asignadas" / "Solicita acceso a Mesa de Ayuda.", sin botón, chip oculto.
  - [ ] Con 1 tienda: se elige sola sin toast ni modal; el chip no ofrece "Cambiar".
  - [ ] Con error/503: se ve "No se pudieron cargar tus tiendas" con "Reintentar" y **nunca** "No tienes tiendas asignadas".
  - [ ] Con ≥ 2: comportamiento actual.
  - [ ] Un analista en modo analista no dispara `GET /tiendas` desde el provider.
  - [ ] Una sola llamada a `GET /tiendas` por carga para el implementador (el modal no hace la suya).
- **Pruebas**: lógica cubierta por T15; `npx tsc -b`, `npm run lint`; prueba manual (Verificación final).
- **Depende de**: T14, T15

### T17 — Postman: carpetas 16 y 17 con usuario sin regla A
- **Archivos**: modificar `postman/planogramas-import.postman_collection.json` (único archivo editable de `postman/`); seguir `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md`
- **Qué hacer**: variable de colección `FILTRO_TIENDA_ESPERADO` (`observar`|`bloquear`, descripción: debe coincidir con el App Setting del ambiente). En "16 - Implementación" y "17 - Evidencias" agregar requests con `Bearer {{TOKEN_CAO_SIN_REGLA_A}}` sobre la tienda y la evidencia del fixture (que no son del usuario): `GET /tiendas/:id/implementacion`, `GET .../evidencias`, `POST .../evidencias`, `GET /evidencias/:id/descargar`, `DELETE /evidencias/:id`. Esperado: con `bloquear` → 404 `NOT_FOUND`; con `observar` → el código actual. Si `TOKEN_CAO_SIN_REGLA_A` está vacío, se omiten (mismo patrón de la carpeta 22). En la carpeta de tiendas, `GET /tiendas` con ese token: con `bloquear` ninguna tienda del fixture aparece en la respuesta.
- **Criterios de aceptación**:
  - [ ] Con `TOKEN_CAO` (regla A) las pruebas existentes no cambian.
  - [ ] El POST con `bloquear` no deja evidencia creada (la limpieza "99" no necesita cambios).
- **Pruebas**: corrida del Runner en local con `FILTRO_TIENDA=bloquear` cuando CAO esté disponible.
- **Depende de**: T12

### T18 — Documentación (commit separado)
- **Archivos**: modificar `Arquitectura/SEGURIDAD_PERMISOS.md` (§3 regla por tienda, §4 matriz con la columna de tienda en las 8 rutas, §8 despliegue, §9 deuda), `Arquitectura/Contratos/10_tiendas/GET_tiendas_lista.md`, `GET_tiendas_planogramas.md`, `Arquitectura/Contratos/16_implementacion/GET_implementacion_resumen.md`, `GET_implementacion_productos.md`, `Arquitectura/Contratos/17_evidencias/` (4 contratos + `README.md`), `Arquitectura/ENDPOINTS.md`, `Arquitectura/ESTADO_MODULOS.md` (10, 16, 17 y apartado del registro `AccesoFueraDeTienda`: contiene números de empleado, sin retención automática, limpieza manual por David con `DELETE ... WHERE fecha < @corte` parametrizado), `Arquitectura/DESPLIEGUE_AZURE.md` (paso obligatorio previo al push: `FILTRO_TIENDA=observar` en App Settings de DEV y PROD; aviso de *Health check* en `/api/v1/health` y 503 en bucle; paso a `bloquear` solo tras revisar la tabla; aplicar 019 con confirmación de David), `Arquitectura/MODELO_DATOS_V3.mmd` (tabla nueva), `Arquitectura/DEUDA_TECNICA.md` (ver **Deuda** abajo), `CLAUDE.md` (tabla de migraciones: 019 en "Pendientes" de DEV y PROD), `back/src/infrastructure/cao/caoAuthClient.js:82` (comentario: `tiendas` ya se usa para filtrar).
- **Qué hacer**: describir el 404 indistinguible, el modo degradado 503 y la variable obligatoria; DT-10, DT-12, DT-01 pasan a **Parcial** (se cierran cuando PROD esté en `bloquear`; DT-12 conserva el borrado físico sin auditoría); registrar DT-87, DT-88, DT-90, DT-91, DT-92, DT-93.
- **Criterios de aceptación**:
  - [ ] Ningún documento promete purga automática.
  - [ ] Los cambios de docs van en un commit distinto al de código.
- **Pruebas**: revisión.
- **Depende de**: T1–T17

## Verificación final

- `cd back && npm test` (también sin `back/.env` presente, como en CI: renombrarlo temporalmente o confiar en el workflow; no leer su contenido).
- `cd front && npm test && npx tsc -b && npm run lint`
- `grep -rn "process.env" back/src | grep -v config/env.js` → sin `FILTRO_TIENDA`.
- `grep -n "delete\|purgar" back/src/infrastructure/repositories/accesoFueraDeTienda.repository.js back/src/infrastructure/accesoTienda/filtroTienda.js` → vacío.
- Postman: carpetas `16 - Implementación`, `17 - Evidencias` y la de tiendas, con `TOKEN_CAO` y `TOKEN_CAO_SIN_REGLA_A` (cuando CAO vuelva, 2026-12-07).
- Prueba manual local (con la 019 aplicada **solo** en una BD local si existe; si no, verificar que el fallo del upsert solo deja `console.warn`):
  1. Sin `FILTRO_TIENDA` → `console.error` con el nombre al arrancar; `/api/v1/health` y cualquier ruta → 503 genérico; el front muestra "No se pudieron cargar tus tiendas".
  2. `observar` + implementador → ve todas las tiendas como hoy; abrir otra tienda → línea `[filtro-tienda]`.
  3. `bloquear` + implementador con 1 tienda → se preselecciona, chip sin "Cambiar"; con 0 → estado vacío y chip oculto; tienda ajena guardada en `localStorage` → toast de 404 y reelección.
  4. Analista → sin cambios.

## Riesgos

- Publicar sin `FILTRO_TIENDA` en App Settings → toda la API en 503 → paso obligatorio en `DESPLIEGUE_AZURE.md` y en el checklist de publicación; la rama no se integra hasta probar en DEV.
- *Health check* de App Service en `/api/v1/health` recicla la instancia en bucle en modo degradado → aviso en `DESPLIEGUE_AZURE.md`.
- Publicar con la 019 sin aplicar en `observar` → el upsert falla en cada acceso fuera de tienda → solo `console.warn` (C-11 lo garantiza); aplicar 019 al publicar.
- Formato de `cod_tienda` de CAO distinto al de `Tienda.codigo` en algún caso → `observar` primero y revisión de la tabla antes de `bloquear`.
- Pruebas existentes de casos de uso que no pasan `acceso` → fallan cerrado (404); T10 y T11 las actualizan.
- Caché de CAO de 2 min por token → un cambio de tiendas en CAO tarda hasta 2 min en reflejarse (aceptado).

## Deuda

| ID | Deuda | Severidad | Área |
|---|---|---|---|
| DT-10, DT-12, DT-01 | Pasan a **Parcial** mientras PROD siga en `observar` | — (actualizar) | back |
| DT-87 | Conteo de `AccesoFueraDeTienda` aproximado: el delta en memoria se pierde al reiniciar, escalar o vaciar el caché | Baja | back |
| DT-88 | Tienda del implementador guardada por navegador (`localStorage`), no por usuario: en equipos compartidos arranca con la del usuario anterior | Baja | front |
| DT-90 | `AccesoFueraDeTienda` guarda números de empleado sin retención automática; depende de limpieza manual | Baja | back / datos |
| DT-91 | `GET /tiendas` acepta de regla I parámetros de analista (`estado=todos`, `sinVersionEspecial`…); en `observar` enumeran toda la cadena | Baja | back |
| DT-92 | `GET /tiendas/:id/planogramas` no exige tienda activa (a diferencia de implementación/evidencias) | Baja | back |
| DT-93 | Otros hooks de listado del front tragan el error y lo muestran como "sin datos" (patrón de `useTiendas` antes de este cambio) | Baja | front |
| (DT-89, condicional) | Adjuntos de versión (regla I) sin filtro por tienda ni estado: se registra solo si SIP-08 se pospone | Media | back |
