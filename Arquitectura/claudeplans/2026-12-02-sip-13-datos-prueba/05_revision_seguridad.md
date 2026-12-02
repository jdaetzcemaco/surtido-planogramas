# 05 — Revisión de seguridad e integridad del diff · SIP-13

Diff revisado: `git diff eef4fb5` + archivos nuevos sin commit (rama `seg/sip-13-datos-prueba`), contra
`PLAN.md` y `02_seguridad.md`. `cd back && npm test` sin `NODE_ENV` en el shell: 517/517 en verde.
SQL de limpieza revisado con `toSQL().toNative()` sobre knex 3.3.0 (`mssql`); DDL de la 020 con
`schema.toString()`. No se tocó BD ni `.env`.

**Veredicto: aprobado con 1 Importante (documentación/orden de despliegue) y 3 Menores. Sin bloqueantes.**

## Hallazgos

### I1 · Importante — Sin la migración 020, el alta de SKU desde CATI falla en cualquier ambiente, con o sin header

- Dónde: `back/src/infrastructure/repositories/producto.repository.js:105` (`borrarMarcaHuerfana`
  incondicional dentro de `insertarProductoCati`, por diseño C10); `Arquitectura/DESPLIEGUE_AZURE.md:52`
  (procedimiento DEV) y `:77` (procedimiento PROD) siguen nombrando solo la 019;
  `PLAN.md` §Riesgos dice "toda creación **con header** falla".
- Escenario: se publica a PROD (o DEV) y la 020 no está aplicada aún. Un analista real agrega una
  posición con un SKU que no existe localmente (`POST /niveles/:id/posiciones`, `PATCH /posiciones/:id`
  o importación) → `asegurarExistencia` → `crearDesdeCati` → `DELETE FROM [DatoPrueba]` →
  `Invalid object name 'DatoPrueba'` → la transacción revierte y la request responde 500. En PROD no hay
  header ni `/pruebas`, y aun así la función de negocio queda caída hasta aplicar la migración. El
  riesgo está subestimado en el plan (no depende del header) y en DESPLIEGUE solo aparece en el
  checklist O1 (`:144`) y en la fila de `PRUEBAS_HABILITADAS` (`:195`, que habla de DEV/pruebas).
- Corrección: en `DESPLIEGUE_AZURE.md` §DEV (`:52`) y §PROD (`:77`) decir "aplicar 019 **y 020 antes**
  del push al fork" con la razón ("sin 020, crear productos desde CATI responde 500 en ese ambiente,
  aunque no se usen pruebas"); corregir el texto del riesgo en `PLAN.md`/notas de cierre. El código no
  necesita cambio (C10 exige el DELETE incondicional).

### M1 · Menor — `corridaId` de la limpieza acepta formatos que SQL Server no convierte a `uniqueidentifier`

- Dónde: `back/src/application/pruebas/pruebas.controller.js:72`
  (`Joi.string().guid({ version: VERSIONES_UUID })` sin `separator`).
- Escenario (verificado con Joi del repo): `6f9619ff8b864011b42d00c04fc964ff` (sin guiones) y
  `6f9619ff:8b86:4011:b42d:00c04fc964ff` pasan la validación → `WHERE [corrida] = @p0` falla con
  error de conversión de SQL Server (8169) → 500; en DEV (`NODE_ENV=development`,
  `errorHandler.js:58-66`) el cuerpo trae `details` con el mensaje de SQL Server. No borra nada ni
  expone datos, pero contradice "400 por `corridaId` no UUID" del contrato y es la misma clase de
  fuga que C17 buscaba evitar.
- Corrección: `Joi.string().guid({ version: VERSIONES_UUID, separator: '-' })` o, mejor, reutilizar
  la regex `UUID` exportada por `middlewares/corridaPrueba.js` (`Joi.string().pattern(UUID)`), para que
  header y body acepten exactamente lo mismo. Agregar ambos casos a `test/application/pruebasSchemas.test.js`.

### M2 · Menor — La prueba "el header se ignora en producción" es débil

- Dónde: `back/test/http/pruebasNoMontadas.test.js:91-95`.
- Escenario: solo afirma `code !== 'CORRIDA_PRUEBA_INVALIDA'`; si `GET /planogramas` respondiera 500 o
  401 por otra causa, la prueba seguiría en verde y no demostraría A6 ("201 sin fila `DatoPrueba`").
  Hoy el control real es estructural (el middleware no se registra fuera de `pruebasMontables`,
  `routes/index.js:24-29`), y lo cubren `pruebasHabilitadas.test.js` y el 404 de `/pruebas/limpieza`.
- Corrección: afirmar además `status === 200` (la BD falsa del andamiaje ya responde), o enviar un
  header **válido** en una creación y afirmar que la BD falsa no recibió ningún `insert` en `DatoPrueba`.

### M3 · Menor — `listarBlobs` fuera de la transacción de borrado (preexistente, no empeora)

- Dónde: `back/src/infrastructure/repositories/pruebas.repository.js:197-211` vs `eliminarDatos`.
- Escenario: entre `listarBlobs` y el commit de `eliminarDatos`, otra request sube un adjunto a una
  versión de un planograma marcado → la fila se borra en cascada y su blob queda huérfano en
  `adjuntos-dev`. Solo DEV, sin impacto de acceso. Registrar en la nota de DT-99/DT-102 o ignorar.

## Verificación de controles

| # | Estado | Evidencia |
|---|---|---|
| C1 | OK | `pruebasHabilitadas.js:13-18` lista permitida + `variablesInvalidas` vacío; `routes/index.js:24-29` un solo `if` con `corridaPrueba` y `/pruebas`; `corridaPrueba` no se registra en otro lugar (grep). El único lector de `contexto.corridaPrueba` es `datoPrueba.js:35`, y solo el middleware lo fija: con `NODE_ENV=production` el header no tiene ningún efecto. Mutación `!== 'production'` detectada por pruebas (04). |
| C2 | OK | `env.js:24-27`, `NODE_ENV: nodeEnv` sin default; consumidores (`errorHandler.js:58`, `index.js:18`) toleran `null`; caso 503 en `servicioNoDisponible.test.js:60`. |
| C3 | OK | `pruebas.usecases.js:262-268`: `obtenerRegistrados` → 404 antes de blobs/BD; `separarPorRegistro`; dueño por `duenoCorrida` en middleware y controller (`pruebas.controller.js:94`), nunca `'sistema'`. |
| C4 | OK | `listarBlobs(filtro)` con `permitidos`; blobs tras `eliminarDatos`. |
| C5 | OK | `insertarPlanograma/Tienda/Accesorio/ProductoCati` y fixtures registran con el mismo `trx`; `tienda.crear` llama `obtenerDetalle` tras el commit (`tienda.repository.js:134-136`). Sin otros INSERT en las 4 tablas (grep). A9 en BD real queda para la prueba manual. |
| C6 | OK | Registro solo tras INSERT; `asegurarProducto`/`asegurarAccesorio` no marcan existentes; ningún esquema acepta campo de corrida. |
| C7 | OK | Regex anclada v1–v5 + variante; sin eco; repetido (`, `) → 400. (Node recorta espacios del valor del header en HTTP real: inocuo.) |
| C8 | OK | `acotarARegistrados` en `listarBlobs` (con `db`) y en `eliminarDatos` (con `trx`). |
| C9 | OK | SQL generado: `delete from [DatoPrueba] where [corrida] = @p0 and [creado_por] = @p1 and [tabla] = @p2 and not exists (select 1 from [<tabla>] where <correlación fija>)`; tabla y correlación salen de un mapa constante; sin interpolación de entrada. La referencia correlacionada `[DatoPrueba].[clave]` dentro de un `DELETE` sin alias es T-SQL válido. Corre dentro del `trx`, después de los borrados. |
| C10 | OK | `insertarProductoCati` y `asegurarProducto`: DELETE de marca + registro opcional en el mismo `trx`. Ver I1 (efecto de despliegue). |
| C11 | OK | `plan.js:21` `TABLAS_EXCLUIDAS` con `DatoPrueba`; prueba agregada. |
| C12 | OK | `pruebasRutas.test.js`: 401, 403 regla I, 400 header, 400 fixtures sin header, 400 body; sin tocar BD. |
| C13 | Parcial | Límites, `unique`, estricto (`validarQueryEstricta`, `allowUnknown: false`). Ver M1 (separador del GUID). |
| C14 | OK | DDL: `uniqueidentifier`, `datetime2` con default nombrado, `UNIQUE INDEX ... WHERE ... IS NOT NULL` (inocuo: columnas NOT NULL), CHECK nombrado con literal fijo, `hasTable`, `down` reversible. Pendiente migrate/rollback/migrate en OTB. |
| C15 | OK | `env: NODE_ENV: test` solo en el paso de pruebas de ambos workflows; no llega al artefacto (`npm ci` con `test` instala igual que antes). |
| C16 | OK | `leerObligatoriaExacta` sin `trim` ni minúsculas. |
| C17 | OK | 2627/2601 → 409 sin SQL (`datoPrueba.js:24-27,40`). Ver M1 para otra vía de mensaje SQL en DEV. |
| C18 | Pospuesto | DT-103 registrada. |
| C19 | OK | `eliminarAuditoria`/evidencias usan solo `planogramaIds`/`tiendaIds` acotados; documentado en `99_pruebas/POST_limpieza.md`. |
| C20 | OK | Log solo con `NODE_ENV`; `corridaId` vacío en el JSON versionado; se vacía solo con 200. |

Pruebas de abuso A1–A17: cubiertas por pruebas unitarias/HTTP (A1–A5, A8, A10–A13, A15–A17) o por
diseño verificado en el diff (A6, A7, A14); A9 y el Runner completo quedan para la prueba manual en
DEV con la 020 aplicada (declarado en `04_implementacion.md`).

## Deuda

Sin deuda nueva más allá de DT-99 a DT-104. M3 puede anotarse en DT-99 si se quiere dejar rastro.
