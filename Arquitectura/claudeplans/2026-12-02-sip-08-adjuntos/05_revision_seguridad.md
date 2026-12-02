# 05 — Revisión de seguridad del diff · SIP-08

- **Diff revisado**: `git diff c4b401b` (sin commit) + nuevos `back/src/infrastructure/repositories/tiendasEspeciales.js`
  y `back/test/application/versionesSchemas.test.js`. Contra `PLAN.md`, `02_seguridad.md` y `04_implementacion.md`.
- **Pruebas**: `cd back && npm test` → 455/455 en verde (corrido en esta revisión). `grep` de
  `reemplazarTiendas|useTiendasVersion|TiendasDeVersion|schemaTiendas` en `back/src` y `front/src` → vacío.
- **Normalización de códigos** (desviación 1 de `04_implementacion.md`): el usuario confirmó que `cod_tienda` de CAO y
  `Tienda.codigo` tienen el mismo formato. Comparar sin quitar ceros es correcto y falla cerrado (`'5'` ≠ `'0005'`).
  No hace falta DT-99.

## Veredicto

**Aprobado.** No hay hallazgos bloqueantes ni importantes. Quedan 2 hallazgos menores (abajo); ninguno bloquea el
commit. Se pueden corregir en este mismo cambio o registrar como deuda.

## Verificación de controles

| # | Estado | Evidencia |
|---|---|---|
| C-01 | Cumple | `adjunto.usecases.js:82-87` (`exigirVersionVisible`): `esMontable` de `asignacion.entity` antes de cualquier consulta de tiendas, registro, `listarPorVersion` o SAS; prueba estado × modo (`adjunto.test.js`, primer `it` de SIP-08) |
| C-02 | Cumple | `esAnalista(acceso?.usuario)` como primer paso; en url-descarga el analista no consulta la versión (prueba de `buscarVersion == [11]`). La regla A incompleta da 404 (prueba) |
| C-03 | Cumple | Sin valor por defecto en `acceso`; `exigirAlgunaTiendaDelUsuario` lanza si falta `acceso.usuario`; `modo !== 'observar'` exacto bloquea. Prueba con `undefined`, sin filtro, sin tiendas, `'OBSERVAR'` y `undefined` |
| C-04 | Cumple | `listarCodigosTiendasVigentes` (`version.repository.js:484-493`) usa solo el query builder, sin `raw`, con filtros de estado de versión y de tienda; en url-descarga el `versionId` sale de `adjunto.versionId` (prueba `buscarVersion == [10]`) |
| C-05 | Cumple (código) | El 404 de rechazo usa el mismo `errorNotFound` y el mismo texto que el de inexistente, sin `details`. En url-descarga el mensaje nunca menciona la versión. Ver M-01 sobre la fuerza de la prueba |
| C-06 | Cumple | `exigirTiendaDelUsuario` delega en `exigirAlgunaTiendaDelUsuario` (`accesoTienda.js:66-68`). El evento es equivalente al anterior (`eventoFueraDeTienda` ya normalizaba). Las pruebas de SIP-05/06/07 pasan sin cambios. Lista vacía o `null` → false |
| C-07 | Cumple | `codigoParaEvento` determinista; prueba de claves exactas y de que un `registrar` que lanza no corta la respuesta |
| C-08 | Cumple | `accesoTiendaDe(req)` en ambos handlers; la ruta plantilla se comprueba con las entradas nuevas de `RUTAS` en `filtroTienda.test.js` |
| C-09 | Cumple | `modo=evil` sobre un adjunto de borrador → 400 (`filtroTienda.test.js`, prueba SIP-08) |
| C-10 | Cumple | Ruta, handler, schema, caso de uso, contrato e implementación de repo, front y Postman eliminados; `matrizPermisos.test.js` con analista y soloPLA009 → 404, y GET → 403 |
| C-11 | Cumple | El diff no agrega escrituras en `VersionTienda`; se elimina la única que escribía sobre versiones no montables (`reemplazarTiendas`) |
| C-12 | Cumple | `promoverVersion` (`version.usecases.js:267-275`) valida antes de `promoverAPiloto`; `details` = `{ tiendaIds }` ordenados y únicos; el filtro `.where('estado','activo')` está dentro de la transacción (`version.repository.js:538`) |
| C-13 | Cumple | `.min(1).max(500).unique()` (`versiones.controller.js:51`); `versionesSchemas.test.js` cubre 500/501, duplicados y publicado sin `tiendaIds` |
| C-14 | Cumple | `validarTiendasEspecial` exige exactamente `[dueña]` y una dueña `null` → 422. `mapVersion` entrega `versionBaseId: null` para línea base, así que la línea base no se valida de más. Ver M-02 |
| C-15 | Fuera de alcance (decisión del plan) | Registrado como DT-97 |
| C-16 | Cumple | `SEGURIDAD_PERMISOS.md` §4 actualizado. DT-89 y DT-96 quedan "Cerrada (SIP-08)". Se registran DT-94, DT-95, DT-97 y DT-98. `DESPLIEGUE_AZURE.md` no tenía la condición de DT-89, así que no hay nada que quitar |

Pruebas de abuso: AB-01..AB-14, AB-16..AB-18 y AB-20..AB-25 están cubiertas por pruebas. AB-19 (401 sin token) queda
cubierta de forma estructural: `routes/index.js:19` aplica `autenticacion` antes de todo el router y
`rutasProtegidas.test.js` sigue en verde. AB-15 está cubierta solo en parte (M-01).

Sin regresión funcional en el front: la matriz de asignaciones solo carga tiendas activas
(`asignacion.repository.js:46-47`). Por eso `tiendasConVersion` no puede mandar una tienda inactiva, y el nuevo 422 no
bloquea la promoción normal.

## Hallazgos

### M-01 · Menor · La prueba del 404 indistinguible es débil y AB-15 no se compara

- **Dónde**: `back/test/domain/adjunto.test.js:153` y `:143`.
- **Escenario**: en `:153` el objeto de referencia es `forma({ ...errInexistente, status: 404, code: 'NOT_FOUND', message: … })`.
  Sobrescribe `status`, `code` y `message`, así que solo se compara de verdad `details`. Si un cambio futuro hace que el
  rechazo por tienda devuelva otro `code` (p. ej. `FORBIDDEN`) o agregue `details`, la prueba seguiría en verde solo si
  el error de inexistente cambia igual. En la práctica no protege el `code`. Además, AB-15 (adjunto 301 de borrador frente
  al inexistente 999) no se compara con `deepStrictEqual`: `:143` solo revisa `status` y `message`. Hoy el código es
  correcto porque los dos caminos usan la misma fábrica.
- **Corrección**: en `:153` comparar
  `forma(errAjena)` con `{ ...forma(errInexistente), message: 'Versión 10 no encontrada' }` (solo se sustituye el texto,
  que depende del id). En el caso de `:143`, capturar también el 999 y hacer
  `assert.deepStrictEqual(forma(err301), { ...forma(err999), message: 'Adjunto 301 no encontrado' })`.

### M-02 · Menor · La dueña de una especial se resuelve sin orden determinista y ahora sirve de control

- **Dónde**: `back/src/infrastructure/repositories/tiendasEspeciales.js:21-24`. Se movió sin cambiar la lógica, como
  pedía el plan. Hoy la usan `version.repository.js` (`buscarTiendaDuenaEspecial`) y la matriz de asignaciones.
- **Escenario**: una especial con más de una fila en `VersionTienda`. Puede tenerlas por residuos de DT-95, por el PUT
  antiguo o por un abuso de DT-96 anterior a este cambio. La dueña es la primera fila que devuelve SQL Server, y la
  consulta no tiene `ORDER BY`. Antes este valor solo guiaba la UI y el módulo 15; con C-14 decide si el back acepta la
  promoción. La matriz podría mostrar como dueña la tienda 3 mientras promover acepta solo la 4, o al revés: el analista
  ve un 422 que no entiende o promueve a la tienda equivocada. El de la 4 es justo el escenario de §4 de `02_seguridad.md`
  que C-14 quería cerrar, ahora atado a datos residuales.
- **Corrección** (elegir una):
  (a) agregar `.orderBy([{ column: 'planograma_version_id' }, { column: 'tienda_id' }])` para que sea determinista;
  (b) mejor aún, en `buscarTiendaDuenaEspecial`, si la especial tiene más de una fila en `VersionTienda`, devolver `null`
  (lo que da 422, falla cerrada).
  Si se pospone, agregar el escenario a DT-95. La consulta de diagnóstico del plan sirve para medirlo agregando
  `HAVING COUNT(*) > 1` por especial.

### Observaciones (sin acción)

- Ventana entre la validación y la transacción: si una tienda se desactiva justo entonces, `promoverAPiloto`
  (`version.repository.js:538`) la omite en silencio. Si era la única, la versión queda en piloto sin tiendas. Es un
  riesgo aceptado en el plan, y `validarPublicable` impide publicar esa piloto. Es de la misma familia que DT-98.
- Postman: sin tokens ni secretos en el diff; el token de regla I sigue siendo la variable `{{TOKEN_CAO_SIN_REGLA_A}}`.
- La migración 019 sigue sin aplicar: con `observar`, los accesos a adjuntos de otras tiendas no quedan registrados
  hasta aplicarla. Ya está anotado en `DESPLIEGUE_AZURE.md`.

## Deuda

- Sin deuda nueva si se corrige M-02. Si no se corrige, ampliar DT-95 con "dueña ambigua de especiales con varias filas
  en `VersionTienda` (afecta C-14)".
