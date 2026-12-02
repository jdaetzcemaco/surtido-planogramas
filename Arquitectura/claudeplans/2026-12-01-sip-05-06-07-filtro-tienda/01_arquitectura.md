# 01 — Arquitectura: SIP-05 + SIP-06 + SIP-07, filtro por tienda del usuario

- **Base**: `0b7ce83` (rama `seg/sip-05-06-07-filtro-tienda`). Líneas verificadas contra el código actual.
- **Deudas que toca**: DT-10 (Alta), DT-12 (Media), DT-01 (Crítica, parcial).

## 1. Entendimiento

El usuario que solo tiene la regla I (PLA009/PLA010) puede leer, subir, descargar y borrar datos de
implementación de **cualquier** tienda: hoy solo se valida el permiso, nunca la tienda. Se agrega una regla
de dominio `puedeOperarTienda(usuario, codigoTienda)`, se aplica en los casos de uso de las 8 rutas por tienda
y se activa en dos pasos con `FILTRO_TIENDA=observar|bloquear` (obligatoria; si falta o es inválida, modo
degradado con 503). Los accesos a tiendas ajenas se registran deduplicados en una tabla nueva (migración 019).

Casos de uso: **CU-07** (consulta para implementadores: Mi tienda, Productos de tienda, evidencias). CU-09
(adjuntos) no se toca: es SIP-08.

## 2. Flujo de proceso

Quién decide, en el caso de uso, después de cargar la tienda (o la evidencia) y **antes** de cualquier otra
lectura o escritura:

| Usuario | `observar` | `bloquear` |
|---|---|---|
| Regla A (PLA001–PLA008, aunque tenga PLA009/010) | pasa, sin registro | pasa, sin registro |
| Solo regla I, tienda en `usuario.tiendas` | pasa, sin registro | pasa, sin registro |
| Solo regla I, tienda ajena o lista vacía | **pasa** + registro (tabla y log) | **404** (mismo error que tienda/evidencia inexistente) + registro |

`GET /tiendas`: en `bloquear` devuelve solo las tiendas del usuario (regla I) o todas (regla A); en
`observar` devuelve todas. **No registra** (no hay una tienda pedida; registraría cada carga de pantalla).

Modo degradado (variable obligatoria ausente o inválida): la app levanta, `console.error` con el **nombre**
de la variable al arrancar, y todo `/api/v1/*` (incluido `/api/v1/health`) responde 503 genérico.

Front: el implementador ve en el selector solo lo que devuelve `GET /tiendas`. Con una sola tienda se
preselecciona; con cero ve el estado vacío *"No tienes tiendas asignadas. Solicita acceso a Mesa de Ayuda."*;
una tienda guardada en `localStorage` que ya no es suya recibe 404 y cae en el flujo existente
`descartarTiendaInvalida` (TiendaImplementadorContext.tsx:33).

## 3. Impacto por capa

| Capa | Archivo / módulo | Cambio |
|---|---|---|
| Config | `back/src/config/env.js` | `filtroTienda.modo` (`'observar'｜'bloquear'｜null`); helper `leerObligatoriaEnumerada(nombre, validos)` que acumula en `variablesInvalidas: string[]` (exportado, congelado). Reutilizable por SIP-13 (`NODE_ENV`) |
| Config | `back/.env.example` | `FILTRO_TIENDA=observar` con comentario |
| Arranque | `back/index.js` | si `env.variablesInvalidas.length` → `console.error('[config] Variables obligatorias ausentes o inválidas: FILTRO_TIENDA. La API responde 503.')` (solo nombres) |
| HTTP | `back/src/infrastructure/http/middlewares/servicioNoDisponible.js` (nuevo) | fábrica `crearServicioNoDisponible(variablesInvalidas)` → middleware que responde 503 si la lista no está vacía; montado en `app.js` como `app.use('/api/v1', crearServicioNoDisponible(env.variablesInvalidas))` **antes** de los parsers de body (no parsea 21 MB para devolver 503) y del router |
| Dominio | `back/src/domain/compartido/codigoTienda.js` (nuevo) | mover `normalizarCodigoCentro` desde `implementacion.entity.js:51`; `implementacion.entity.js` lo re-exporta (sin tocar a `inventarioTienda.js`) — evita que `compartido` dependa de `implementacion` |
| Dominio | `back/src/domain/compartido/permisos.js` | `puedeOperarTienda(usuario, codigoTienda)`: `esAnalista(u)` → true; si no, `Array.isArray(u.tiendas)` y `some(normalizar(t?.cod_tienda) === normalizar(codigo))` con código no vacío. Falla cerrado. `filtrarTiendasDelUsuario(usuario, tiendas)` para el listado |
| Dominio | `back/src/domain/compartido/accesoTienda.js` (nuevo) | `MODOS_FILTRO_TIENDA`; `exigirTiendaDelUsuario(acceso, codigoTienda, crearError)`: si `puedeOperarTienda` → retorna; si no → `acceso.filtro.registrar({...})` (sin `await`, errores tragados) y, si `acceso.filtro?.modo !== 'observar'`, lanza `crearError()`. **Sin `acceso` o sin `filtro` se comporta como `bloquear`** (falla cerrado) |
| Dominio | `back/src/domain/tienda/tienda.usecases.js` | `listarTiendas(repo, filtros, acceso)`: en `bloquear` aplica `filtrarTiendasDelUsuario` al resultado (ambas ramas); `obtenerPlanogramasDeTienda(repo, tiendaId, filtros, acceso)`: exige tienda tras `buscarPorId`, antes de `listarPlanogramasPublicados`, con `errorNotFound(tiendaId)` |
| Dominio | `back/src/domain/implementacion/implementacion.usecases.js` | helper nuevo exportado `obtenerTiendaDelUsuarioOFallar(repo, tiendaId, acceso)` = `obtenerTiendaActivaOFallar` + `exigirTiendaDelUsuario(..., errorTiendaNoEncontrada)`. Lo usan `obtenerResumenImplementacion` y `obtenerProductosImplementacion` (nuevo parámetro `acceso`). `obtenerTiendaActivaOFallar` **no cambia** (la usa `obtenerProductosPorVersion`, ruta de analista) |
| Dominio | `back/src/domain/evidencia/evidencia.usecases.js` | `validarTiendaYVersion(..., acceso)` usa `obtenerTiendaDelUsuarioOFallar` antes de `obtenerVersionesAsignadasOFallar`; `listarEvidencias`, `agregarEvidencia` (rechazo **antes** de `gondolaPerteneceAVersion`, `blobStorage.subir` y `evidenciaRepo.crear`), `descargarEvidencia` y `eliminarEvidencia` reciben `acceso`. En descargar/eliminar: `buscarEvidenciaOFallar` → `exigirTiendaDelUsuario(acceso, evidencia.tiendaCodigo, () => errorEvidenciaNoEncontrada(id))` → luego blob o `puedeEliminar` (403). La comprobación de tienda va **antes** del 403 de autor para no revelar existencia |
| Dominio | `back/src/domain/evidencia/evidencia.repository.js` (contrato) | `buscarPorId` documenta `tiendaCodigo` |
| Dominio | `back/src/domain/accesoTienda/accesoFueraDeTienda.repository.js` (nuevo, contrato) | `registrar({ numeroEmpleado, codTiendaPedida, tiendasUsuario, ruta, metodo, modo, fecha, incremento, ahora })`, `purgarAnterioresA(fecha)` |
| Infra | `back/src/infrastructure/repositories/evidencia.repository.js` | `buscarPorId`: `leftJoin('Tienda')` y mapear `tiendaCodigo` (una sola consulta) |
| Infra | `back/src/infrastructure/repositories/accesoFueraDeTienda.repository.js` (nuevo) | upsert con `MERGE ... WITH (HOLDLOCK)` sobre la clave única (seguro con varias instancias de App Service); purga por fecha |
| Infra | `back/src/infrastructure/accesoTienda/filtroTienda.js` (nuevo) | puerto concreto `{ modo, registrar(evento) }`: arma la clave `numero｜tienda｜metodo ruta｜fecha`, caché en memoria (`Map`), escribe en el primer acceso del día y después como máximo **una vez cada 5 min por clave** con el conteo acumulado; purga de claves de días anteriores y tope de 5 000 claves (al superarlo vacía el mapa); una línea `console.warn('[filtro-tienda] ...')` por escritura (modo, número, tienda pedida, tiendas del usuario, método y ruta, conteo); si la BD falla → `console.warn('[filtro-tienda] no se pudo registrar ...', err.message)`. Una vez al día por instancia dispara `purgarAnterioresA(hoy − 90 días)` |
| Aplicación | `back/src/application/compartido/accesoTienda.js` (nuevo) | `accesoTiendaDe(req)` → `{ usuario: req.usuario, filtro: filtroTienda, contexto: { metodo: req.method, ruta: req.baseUrl + req.route.path } }` (plantilla de ruta, nunca la URL con ids ni query) |
| Aplicación | `tiendas.controller.js` (`listar`, `obtenerPlanogramas`), `implementacion.controller.js` (`obtenerResumen`, `obtenerProductos`), `evidencias.controller.js` (4 handlers) | pasan `accesoTiendaDe(req)` al caso de uso; nada más |
| Infra/rutas | `tiendas.routes.js`, `evidencias.routes.js` | **sin cambio** de guards (la decisión vive en el caso de uso); solo comentarios |
| Infra/rutas | `back/src/infrastructure/cao/caoAuthClient.js:82` | actualizar comentario (`tiendas` ya se usa para filtrar) |
| Script | `back/scripts/migracion-dev-prod/plan.js` | `TABLAS_EXCLUIDAS = ['AccesoFueraDeTienda']`: no se copia DEV→PROD y no se reporta como "tabla extra en PROD" (l. 113-116); ajustar `test/scripts/migracion-dev-prod.test.js` |
| BD | `back/src/infrastructure/db/migrations/019_acceso_fuera_de_tienda.js` (nuevo) | ver §5 |
| Pruebas back | `test/domain/permisos.test.js`, `test/domain/accesoTienda.test.js` (nuevo), `test/domain/evidencia.test.js`, `test/domain/implementacionUsecases.test.js`, `test/domain/tiendaUsecases.test.js` (nuevo), `test/infrastructure/filtroTienda.test.js` (nuevo), `test/http/servicioNoDisponible.test.js` (nuevo), `test/http/matrizPermisos.test.js` | ver §6 y criterios; **todas** las pruebas HTTP que cargan `app.js` deben fijar `process.env.FILTRO_TIENDA` antes del `require` (CI no tiene `.env`; sin ella todo respondería 503) |
| Front | `components/dominio/implementacion/SinTiendaElegida/SinTiendaElegida.tsx` | consulta `useTiendas({ estado: 'activo' })`: 0 → estado vacío Mesa de Ayuda (sin botón "Elegir tienda"); 1 → `elegirTienda(...)` automático; ≥2 → como hoy |
| Front | `components/dominio/implementacion/ElegirTiendaModal/ElegirTiendaModal.tsx:63` | lista vacía sin búsqueda → mismo texto de Mesa de Ayuda (hoy "No hay tiendas activas") |
| Front | `domain/implementacion/seleccionTienda.ts` (nuevo) + `.test.ts` | función pura `resolverSeleccionInicial(tiendas, actual)` → `'sin-tiendas' ｜ { auto: tienda } ｜ 'elegir'` |
| Docs | `Arquitectura/SEGURIDAD_PERMISOS.md`, `Contratos/10_tiendas/GET_tiendas_lista.md`, `GET_tiendas_planogramas.md`, `Contratos/16_implementacion/GET_implementacion_resumen.md`, `GET_implementacion_productos.md`, `Contratos/17_evidencias/*` (4), `ENDPOINTS.md`, `ESTADO_MODULOS.md` (10, 16, 17), `DESPLIEGUE_AZURE.md` (variable obligatoria), `MODELO_DATOS_V3.mmd`, `DEUDA_TECNICA.md`, `CLAUDE.md` (tabla de migraciones: 019 pendiente en DEV y PROD) | documentación |

## 4. Contratos

No hay endpoints nuevos. Cambios en los existentes (contratos en `Arquitectura/Contratos/10_tiendas`,
`16_implementacion`, `17_evidencias`):

| Método y ruta | Cambio con `bloquear` (con `observar`: ninguno) |
|---|---|
| `GET /api/v1/tiendas` | Solo regla I: `[]` o solo sus tiendas (los filtros `tipo`, `estado`, `sinVersionEspecial` se aplican igual). Forma de la respuesta sin cambio (arreglo) |
| `GET /api/v1/tiendas/:tiendaId/planogramas` | Tienda ajena → `404 { error: { code: 'NOT_FOUND', message: 'Tienda {id} no encontrada' } }` (idéntico a inexistente) |
| `GET /api/v1/tiendas/:tiendaId/implementacion` | Tienda ajena → `404 NOT_FOUND 'Tienda no encontrada o inactiva'`; **sin** llamar a CATI |
| `GET /api/v1/tiendas/:tiendaId/implementacion/productos` | Igual; sin CATI |
| `GET /api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias` | Igual (404 de tienda); el autor ya no es visible fuera de la tienda |
| `POST /api/v1/tiendas/:tiendaId/versiones/:versionId/evidencias` | Igual; **sin** subir blob ni escribir fila. El orden de errores queda: 400 (Joi del body, en el controller) → 404 tienda |
| `GET /api/v1/evidencias/:id/descargar` | Evidencia de tienda ajena → `404 NOT_FOUND` de evidencia (idéntico a inexistente) |
| `DELETE /api/v1/evidencias/:id` | Tienda ajena → 404 (antes del 403 de autor) |
| **Todas** `/api/v1/*` (incl. `/health`) | Modo degradado → `503 { error: { code: 'SERVICIO_NO_DISPONIBLE', message: 'El servicio no está disponible. Intenta más tarde.' } }`, sin `details` |

Nota: 403 de permiso (guards de ruta) sigue resolviéndose **antes** de tocar BD (lo exige
`matrizPermisos.test.js`); el 404 de tienda llega después de leer la tienda/evidencia.

## 5. Datos

Migración **`019_acceso_fuera_de_tienda.js`** (SIP-13 pasa a 020). Se crea **sin aplicar**; en `CLAUDE.md`
queda como pendiente en DEV y PROD.

Tabla `AccesoFueraDeTienda`:

| Columna | Tipo | Nota |
|---|---|---|
| `id` | `increments` | PK |
| `numero_empleado` | `nvarchar(50) NOT NULL` | mismo largo que `EdicionAsignacion.usuario_numero`; sin nombres |
| `cod_tienda_pedida` | `nvarchar(20) NOT NULL` | `Tienda.codigo` normalizado (máx. 20, como `campoCodigo`) |
| `tiendas_usuario` | `nvarchar(500) NOT NULL` | códigos separados por coma, truncado a 500; `''` = lista vacía |
| `ruta` | `nvarchar(150) NOT NULL` | plantilla (`/api/v1/tiendas/:tiendaId/implementacion`) |
| `metodo` | `nvarchar(10) NOT NULL` | |
| `modo` | `nvarchar(10) NOT NULL` | `observar`/`bloquear` |
| `fecha` | `date NOT NULL` | día (UTC, como el resto de timestamps del back) |
| `primer_acceso`, `ultimo_acceso` | `datetime NOT NULL` | |
| `conteo` | `int NOT NULL DEFAULT 1` | |

Índices: **único** `UX_AccesoFueraDeTienda_clave (numero_empleado, cod_tienda_pedida, ruta, metodo, fecha)`
(clave del upsert); `IX_AccesoFueraDeTienda_fecha (fecha)` para la purga. Sin FK a `Tienda` (es un registro
de auditoría que debe sobrevivir a cambios de catálogo). `modo` no entra en la clave: si el día cambia de
modo, la fila conserva el del primer acceso (aceptable). Idempotente (`hasTable`); `down` = `dropTableIfExists`.

Retrocompatible: tabla nueva, ningún dato existente cambia. Retención propuesta: **90 días** (purga diaria
automática desde el propio registro).

## 6. Rendimiento y escalabilidad

- Regla A: costo cero (decisión en memoria). Regla I propia: costo cero adicional (la tienda ya se carga hoy).
- `GET /evidencias/:id/*`: se agrega un `LEFT JOIN Tienda` en la misma consulta; sin N+1.
- `GET /tiendas`: filtrado en memoria sobre ≤ ~100 tiendas; sin cambio de SQL. Sin paginación (como hoy).
- Registro: como máximo 1 escritura por clave cada 5 min por instancia; una enumeración de 1 000 ids de
  evidencia genera 1 000 claves → 1 000 upserts en el primer barrido (aceptable y precisamente lo que se
  quiere detectar). Fire-and-forget: no alarga la respuesta. Caché acotado a 5 000 claves.
- Sin transacciones nuevas. La pérdida del conteo acumulado no volcado al reiniciar la instancia se acepta.
- `GET /implementacion` y `/productos` de tienda ajena en `bloquear` **ya no llaman a CATI** (menos carga).

## 7. Alternativas descartadas y decisión

- Guard de ruta `requiereTiendaDelUsuario` (propuesta SIP-06): descartada; no cubre `/evidencias/:id` sin otra
  consulta y deja la regla fuera del último punto de decisión (acuerdo: en el caso de uso).
- Filtrar en SQL (`whereIn codigo`) en `GET /tiendas`: descartado; obliga a normalizar en SQL y duplica la regla.
- Leer `FILTRO_TIENDA` en el dominio: descartado; viola hexagonal. Se inyecta como puerto `filtro.modo`.
- Tiendas del usuario desde `GET /auth/sesion` en el front: descartado; el acuerdo es armar el chip con `GET /tiendas`.
- Registro solo en log: descartado por el usuario (tabla en BD).
- Valor por defecto `observar`: descartado por el usuario (obligatoria, modo degradado).

**Decisión recomendada**: regla pura en `permisos.js` + `exigirTiendaDelUsuario(acceso, codigo, crearError)`
en `domain/compartido/accesoTienda.js`, invocada por los casos de uso con un objeto `acceso` que arma el
controller (usuario + puerto `filtroTienda` + plantilla de ruta). Modo degradado genérico en `env.js` +
middleware 503. Tabla `AccesoFueraDeTienda` con upsert `MERGE` y caché con volcado cada 5 min.

## 8. Preguntas abiertas

1. **Orden de despliegue (bloqueante para publicar)**: como la variable es obligatoria, si esta rama llega a
   DEV/PROD antes de cargar `FILTRO_TIENDA` en App Settings, **toda la API responde 503**. ¿Confirmas que
   cargarás `FILTRO_TIENDA=observar` en DEV y PROD **antes** del push al fork? (Se documentará en
   `DESPLIEGUE_AZURE.md` como paso previo.)
2. **Migración 019 sin aplicar + `observar`**: si se publica con la tabla sin crear, cada acceso fuera de tienda
   solo deja el `console.warn` (el upsert falla). ¿Lo aceptas, o la 019 se aplica en DEV junto con la publicación?
3. **Retención de 90 días** para `AccesoFueraDeTienda` (número de empleado): ¿de acuerdo, o prefieres otro plazo?
4. **Tienda inactiva del usuario**: `GET /tiendas` del implementador ya filtra por `estado=activo`, así que una
   tienda suya inactiva lo deja en "No tienes tiendas asignadas". ¿Correcto, o debe ver otro mensaje?

## 9. Para UX

1. Estado vacío "sin tiendas asignadas" en `SinTiendaElegida` (Mi tienda y Productos de tienda) con el texto
   acordado; sin acción, o con una acción secundaria si existe un canal de Mesa de Ayuda enlazable.
2. El mismo caso dentro de `ElegirTiendaModal` (lista vacía sin búsqueda) — mismo texto y componente `EmptyState`.
3. Preselección silenciosa con una sola tienda: ¿necesita aviso (toast) o basta el chip? El chip debe dejar de
   ofrecer "cambiar" si solo hay una tienda.
4. Mensaje del toast actual de `descartarTiendaInvalida` ("La tienda guardada ya no está disponible…") cuando
   la causa es que la tienda dejó de ser del usuario (navegador compartido en tienda).
5. Estado de error ante 503 (modo degradado): mensaje genérico ya existente o pantalla específica.

## 10. Para Seguridad

1. 404 indistinguible (mismo `code`, `message` y tiempo aproximado) entre tienda/evidencia ajena e inexistente,
   y orden 404-tienda antes del 403-autor en `DELETE`.
2. `POST` de evidencia: confirmar que el rechazo ocurre antes de decodificar/subir el blob y de escribir fila.
3. Falla cerrado: `acceso`/`filtro` ausentes ⇒ `bloquear`; `tiendas` ausente o no arreglo ⇒ sin acceso;
   códigos vacíos no coinciden entre sí.
4. Registro: sin nombres, `tiendas_usuario` truncado, ruta como plantilla (sin ids ni query), el fallo de BD no
   rompe la petición, caché acotado (no es vector de DoS de memoria), retención 90 días.
5. Modo degradado: 503 sin nombres de variables ni detalle en HTTP, `/health` incluido, y que ningún
   router (pruebas, auth) quede montado antes del middleware.

## 11. Deuda detectada

| ID sugerido | Deuda | Severidad |
|---|---|---|
| (actualizar) DT-10 / DT-12 / DT-01 | Pasan a **Parcial** con `observar`; se cierran cuando PROD esté en `bloquear` (DT-12 conserva el borrado físico sin auditoría, fuera de alcance) | — |
| DT-87 | Conteo de `AccesoFueraDeTienda` acumulado en memoria se pierde al reiniciar o escalar la instancia (conteos aproximados) | Baja |
| DT-88 | La tienda del implementador se guarda por navegador (`localStorage`), no por usuario: en dispositivos compartidos de tienda arranca con la tienda del usuario anterior (con `bloquear` termina en 404 + reelección) | Baja |
| DT-89 | `GET /versiones/:id/adjuntos` (regla I) sigue sin filtro por tienda ni estado — ya cubierto por SIP-08; registrar solo si SIP-08 se pospone | Media |
