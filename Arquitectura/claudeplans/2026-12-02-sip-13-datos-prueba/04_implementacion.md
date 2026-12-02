# 04 — Implementación SIP-13 (datos de prueba marcados y `NODE_ENV` obligatoria)

Rama `seg/sip-13-datos-prueba`, base `eef4fb5`. Sin commits, sin push, sin migraciones ejecutadas, sin tocar `.env`.

## Tareas

| ID | Estado | Archivos |
|---|---|---|
| T1 | Completa (solo `node --check`; migración no aplicada) | `back/src/infrastructure/db/migrations/020_dato_prueba.js` |
| T2 | Completa | `config/variablesObligatorias.js` (`leerObligatoriaExacta`), `config/env.js`, `config/pruebasHabilitadas.js`; pruebas `test/config/variablesObligatorias.test.js`, `test/config/pruebasHabilitadas.test.js` |
| T3 | Completa | `domain/pruebas/datoPrueba.entity.js`; `test/domain/datoPrueba.test.js` |
| T4 | Completa | `domain/pruebas/pruebas.usecases.js`, `domain/pruebas/pruebas.repository.js`; `test/domain/pruebasUsecases.test.js` |
| T5 | Completa | `infrastructure/repositories/datoPrueba.js`, `infrastructure/http/contextoSolicitud.js` (JSDoc); `test/infrastructure/datoPrueba.test.js` |
| T6 | Completa | repositorios `planograma`, `tienda`, `accesorio`, `producto` (`insertarPlanograma/Tienda/Accesorio/ProductoCati` exportadas); `test/infrastructure/marcadoRepositorios.test.js` |
| T7 | Completa | `infrastructure/repositories/pruebas.repository.js`; `test/infrastructure/pruebas.repository.test.js` |
| T8 | Completa | `infrastructure/http/middlewares/corridaPrueba.js`; `test/http/corridaPrueba.test.js` |
| T9 | Completa | `routes/index.js`, `routes/pruebas.routes.js` (cabecera), `application/pruebas/pruebas.controller.js` (cabecera) |
| T10 | Completa | `application/pruebas/pruebas.controller.js` (`schemaLimpieza` estricto exportado, dueño, fixtures exige header); `test/application/pruebasSchemas.test.js` |
| T11 | Completa | `NODE_ENV='test'` en 6 pruebas HTTP existentes + `servicioNoDisponible.test.js` (caso `NODE_ENV`); nuevas `test/http/pruebasRutas.test.js`, `test/http/pruebasNoMontadas.test.js` |
| T12 | Completa | `scripts/migracion-dev-prod/plan.js`, `test/scripts/migracion-dev-prod.test.js` |
| T13 | Completa | `.github/workflows/develop_planogramas-api-dev.yml`, `main_planogramas-api-prod.yml` (`env: NODE_ENV: test` solo en el paso de pruebas) |
| T14 | Completa (Runner manual pendiente) | `postman/planogramas-import.postman_collection.json` |
| T15 | Preparada, sin commit | `CLAUDE.md`, `Arquitectura/DESPLIEGUE_AZURE.md`, `ESTANDAR_PRUEBAS_POSTMAN.md` §5.1, `MODELO_DATOS_V3.mmd`, `ESTADO_MODULOS.md`, `DEUDA_TECNICA.md` (DT-99 a DT-104 + nota DT-11), `Contratos/README.md`, `Contratos/99_pruebas/POST_fixtures.md`, `POST_limpieza.md` |

## Verificación

- `cd back && npm test`: 517 pruebas, 517 pasan, 0 fallan; igual con `NODE_ENV` sin definir y con `NODE_ENV=development` (y con `NODE_ENV=` vacío).
- Front: sin cambios, no se ejecutó `npm test`/`tsc`/lint (no aplica).
- Postman: JSON válido (`JSON.parse`), `corridaId` vacío en el archivo; el archivo conserva CRLF y sangría de 2 espacios (diff acotado).
- `grep "NODE_ENV ||"` en `back/src` vacío; no queda ninguna comparación `!== 'production'` en código (solo en un comentario).
- Regresiones (mutación manual, restauradas después): (1) en `limpiarDatos`, pasar al repositorio las listas pedidas en lugar de `permitidos` hace fallar `pruebasUsecases.test.js` (A2/A3/A4); (2) cambiar `pruebasMontables` a `NODE_ENV !== 'production'` hace fallar `pruebasHabilitadas.test.js` y `pruebasNoMontadas.test.js` (C1/A6). Las demás pruebas nuevas prueban código nuevo (no hay estado anterior contra el cual fallar).

## Desviaciones respecto al plan

1. T2: el plan dice que "exactamente 4 combinaciones" dan `true`; con `NODE_ENV ∈ {test, development}` × `habilitadas=true` × `variablesInvalidas=[]` son **2**. La prueba afirma 2 (error aritmético del plan; el criterio funcional es el mismo).
2. T4/T7: `separarPorRegistro` se llama con el objeto de datos completo (sus campos de lista) como `pedidos`; equivalente a lo descrito.
3. T7: `consultaBorrarMarcasSinEntidad` arma la subconsulta `not exists` con `conn.select(conn.raw('1')).from(tabla).whereRaw(...)` y la tabla sale de un mapa fijo (`TABLAS`), sin interpolar entrada del usuario.
4. T7: `pruebas.repository.js` exporta además `asegurarProducto`, `asegurarAccesorio`, `consultaRegistrados`, `acotarARegistrados`, `consultaBorrarMarcasSinEntidad` solo para probarlos.
5. T11: `servicioNoDisponible.test.js` también fija `NODE_ENV='test'` por consistencia con el plan; el caso nuevo usa el harness existente (`crearServicioNoDisponible`), no `env.js` real.
6. Los archivos nuevos se escribieron con LF (git los normaliza); los existentes conservan CRLF.

## Bloqueos

Ninguno.

## Pendiente para quien integre / publicar

- Migración 020 sin aplicar; **debe aplicarse antes del push junto con la 019**: sin ella el alta de SKU desde CATI responde 500 aunque no se use el encabezado (migrate → rollback → migrate en OTB, con confirmación de David); `CLAUDE.md` ya la lista como pendiente en DEV y PROD.
- Runner completo de la colección Postman en local/DEV con 020 aplicada (T14 criterio de aceptación) y la prueba manual de la sección "Verificación final" del plan (A9 atomicidad, quitar `NODE_ENV`).
- Prerrequisito P5: confirmar `NODE_ENV` exacta en App Settings de DEV y PROD antes de publicar; `.env` locales necesitan `NODE_ENV=development`.
- No se probó contra SQL Server real: el SQL de `consultaBorrarMarcasSinEntidad` y el `CHECK` se validan solo por forma (`toSQL`) y en la prueba manual.

## Deuda detectada

Ya registrada en T15 (`DEUDA_TECNICA.md`): DT-99 a DT-104. Adicional menor: la prueba `pruebasRutas` no ejercita el camino 200 de limpieza ni la transacción real (requiere BD); queda para la prueba manual/Runner.

## Correcciones ronda 1

| Hallazgo | Corrección | Archivos |
|---|---|---|
| I-1 / I1 | Paso 0 de §3 (DEV) y §4 (PROD) exige `NODE_ENV` exacta (`development`/`production`) en App Settings y aplicar la migración 020 además de la 019 antes del push; explica que sin la 020 el alta de SKU desde CATI da 500 aunque no se use el encabezado. Ajustado el pendiente de publicación en este archivo | `Arquitectura/DESPLIEGUE_AZURE.md`, este archivo |
| M1 | `corridaId` solo UUID con guiones: `guid({ separator: '-' })` + `pattern` (Joi acepta llaves); pruebas con UUID sin guiones y con llaves | `pruebas.controller.js`, `pruebasSchemas.test.js` |
| M2 | `pruebasNoMontadas.test.js` verifica `code === 'NOT_FOUND'` y que no hubo accesos a BD/CATI/Blob | `back/test/http/pruebasNoMontadas.test.js` |
| M-1 | `crearTienda` y `crearPlanograma` exportados para prueba; tests de marcado con y sin corrida. Que `eliminarDatos`/`listarBlobs` reciben las listas acotadas ya lo cubría `pruebasUsecases.test.js` (A2/A3/A4) y `acotarARegistrados` (C8) | `pruebas.repository.js`, `pruebas.repository.test.js` |
| M-2 | Quitada la importación/reexportación sin uso de `TABLAS` en `datoPrueba.js` | `back/src/infrastructure/repositories/datoPrueba.js` |

Verificación: `cd back && npm test` → 520 pruebas, 520 pasan, 0 fallan.
