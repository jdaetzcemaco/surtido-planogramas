# 05 — Revisión de calidad SIP-08 (ronda 1)

Diff revisado: `git diff c4b401b` más los archivos sin seguimiento (`back/src/infrastructure/repositories/tiendasEspeciales.js`,
`back/test/application/versionesSchemas.test.js`), contra `PLAN.md` y `04_implementacion.md`.

Lo que se comprobó:
- `cd back && npm test`: 455 de 455 pasan.
- `cd front && npx tsc -b`: sin errores.
- `grep reemplazarTiendas|useTiendasVersion|TiendasDeVersion|schemaTiendas` en `back/src` y `front/src`: sin resultados.
- Postman: el JSON es válido y no queda ningún `PUT /versiones/.../tiendas`.
- `listarAdjuntos` y `obtenerUrlDescarga` no tienen otros llamadores aparte de `adjuntos.controller.js`.
- Ningún import quedó sin uso en `version.repository.js`, `asignacion.repository.js` ni `versiones.routes.js`.

## Hallazgos

### Importante

**I-1 — La dueña de una especial es arbitraria cuando la especial tiene varias filas `VersionTienda`, y ahora esa dueña decide un 422**
- `back/src/infrastructure/repositories/tiendasEspeciales.js:21-24`, que se usa desde `version.repository.js:499` y `version.usecases.js:273`.
- **Problema**: `tiendasDeEspeciales` toma la primera fila de `VersionTienda` que devuelve la consulta, y la consulta no tiene `ORDER BY`. Antes de SIP-08 esto solo afectaba lo que se mostraba en la matriz. Ahora es lo que decide el 422 de C-14 (`validarTiendasEspecial`). La matriz de Estructura (`asignacion.repository.js:35`, `versionesConDuena`) calcula la misma dueña con una consulta aparte.
- **Escenario**: una especial en desarrollo recibió con el `PUT` antiguo filas en las tiendas 3 (la dueña real según el sufijo del código) y 8. Este residuo es justo el que describe DT-95. SQL Server puede devolver primero la fila de la 8. Pasa lo siguiente:
  - la matriz coloca la especial en la 8;
  - el front manda `tiendaIds: [8]`;
  - el back acepta y monta la especial en una tienda que no es su dueña, que es justamente lo que DT-96 dice cerrar.

  Si el orden cambia entre la consulta de la matriz y la de promover, sale lo contrario: un 422 "especial de otra tienda" aunque el analista no hizo nada mal.
- **Corrección sugerida**: hacer que la resolución sea determinista y fiable para la validación. Hay dos opciones:
  - tomar como autoridad el sufijo del código cuando coincide con una tienda, y usar la fila asignada solo como respaldo;
  - o, si hay más de una fila asignada, devolver `null`, que da 422 y obliga a limpiar.

  Como mínimo, ampliar la consulta de diagnóstico del plan para contar las especiales con más de una fila `VersionTienda`, y documentar el caso en DT-95. Si el diagnóstico en DEV da 0, puede quedar como deuda registrada en lugar de corregirse ahora.

### Menor

**M-1 — Faltan partes de T10 que el plan pedía**
- `Arquitectura/SEQ_CU-02_versiones_ciclo_vida.md` y `.mmd`: se quitó el `PUT`, pero no se agregaron los dos 422 de promover a piloto (tiendas inactivas o inexistentes, y especial de otra tienda), aunque el plan los pide.
- `Arquitectura/ESTADO_MODULOS.md`: no tiene ninguna nota del módulo 13 sobre la regla I. Falta indicar que la regla de estado se exige siempre, que la tienda depende de `FILTRO_TIENDA` y que el 404 no distingue los casos.
- **Corrección**: completarlo en el commit de documentación.

**M-2 — Desviación de normalización (`'5'` frente a `'0005'`) sin deuda registrada**
- `back/test/domain/permisos.test.js` (último caso) y el caso AB-07 de `adjunto.test.js`.
- **Problema**: el criterio de T1/T4 pedía que `'5'` coincidiera con `'0005'`. El desarrollador mantuvo con razón la normalización de SIP-05/06/07, que falla cerrado, y fijó ese comportamiento en las pruebas. Es una decisión correcta, pero deja un riesgo real que no está registrado. Si CAO entrega códigos sin ceros a la izquierda y CATI con ceros, los implementadores reciben 404 en `bloquear`, y en `observar` se generan registros espurios.
- **Corrección**: registrar DT-99 en `DEUDA_TECNICA.md`, como propone `04_implementacion.md`, y anotar en el plan que el criterio se corrigió.

**M-3 — Postman sin correr en DEV**
- `postman/planogramas-import.postman_collection.json`.
- **Problema**: el setup "201 - Quitar la tienda del piloto vía asignaciones" depende de que `POST /asignaciones/ediciones` acepte dejar en `null` la celda de una piloto con una sola tienda. Si el dominio de asignaciones rechaza que una piloto quede sin tiendas, la prueba siguiente ("422 - publicar una piloto sin tiendas") no se prepara. En el back no encontré esa regla, pero hay que confirmarlo corriendo la colección.
- **Corrección**: correr las carpetas `versiones` y `16 - Implementación` en DEV antes del merge. Ya está como pendiente del coordinador.

## Lo que está bien (no requiere acción)

- **C-02**: `exigirVersionVisible` decide la regla A primero y sin consultas, y url-descarga no llama a `buscarPorId` para el analista. Está probado (`buscarVersion` = `[11]`).
- **C-04**: `versionId` sale de `adjunto.versionId`, probado con `[10]`.
- **C-05**: el 404 es el mismo mensaje del recurso inexistente, sin `details`.
- **C-06**: `exigirTiendaDelUsuario` solo delega, y las pruebas de SIP-05/06/07 no cambiaron. Lo único tocado en `filtroTienda.test.js` es el sumando `sas`, que el plan autorizaba.
- **C-09**: el 400 de `modo` va antes del 404.
- **C-12 y C-13**: el 422 va antes de la transacción, `.where('estado', 'activo')` está dentro de `promoverAPiloto`, y `.max(500).unique()` está cubierto por `versionesSchemas.test.js`.
- **C-14**: cubierto en dominio (`[4]`, `[3,4]`, dueña `null`, `[3]`), con la salvedad de I-1, que es de infraestructura.
- **Arquitectura**: las validaciones nuevas son puras en `version.entity.js`, el caso de uso orquesta y las consultas viven en el repositorio, sin `knex.raw`. `tiendasEspeciales.js` evita el require circular sin duplicar lógica.
- **Front**: solo se borró código sin consumidor, y `tsc -b` pasa. El 422 de promover usa el toast existente (`mensajeDeError`). La matriz solo lista tiendas activas, así que el 422 de inactivas en la práctica solo aparece por una carrera.

## Deuda reportada

- DT-99 (propuesta, M-2): normalización de ceros a la izquierda entre los códigos de tienda de CAO y CATI.
- Ampliar DT-95 (I-1): especiales con más de una fila `VersionTienda` y la resolución no determinista de su dueña, si no se corrige en esta ronda.

## Veredicto

**Requiere cambios.** Antes de aprobar hay que resolver I-1: corregir la resolución de la dueña, o confirmar con el diagnóstico en DEV que no hay especiales con varias filas y registrarlo como deuda. M-1 y M-2 se cierran en el commit de documentación.

## Ronda 1

Alcance: solo lo corregido según "Correcciones ronda 1" de `04_implementacion.md` (I-1/M-02, M-01 de seguridad y M-1 de T10). Back: `npm test` da 458 pruebas, 458 pasan y 0 fallan.

### I-1 / M-02: dueña ambigua de una especial. Resuelto

- `back/src/infrastructure/repositories/tiendasEspeciales.js:25-41`: agrupa por versión. Si hay **una** fila, esa es la dueña. Si hay **varias**, la versión no entra al mapa y tampoco cae al sufijo, porque `sinAsignar` excluye `porVersion.has`. Si hay **cero** filas, se usa el sufijo del código. El resultado ya es determinista y no depende del orden de SQL Server.
- **Promover a piloto falla cerrado**: `buscarTiendaDuenaEspecial` devuelve `null` (`version.repository.js:500`), y `validarTiendasEspecial` (`version.entity.js:170`) convierte `null` en 422 antes de `promoverAPiloto` (`version.usecases.js:273-274`). No se escribe nada.
- **Asignaciones falla cerrado**: `mapVersion` deja `tiendaEspecialId: null`, y `validarVersionMontable` (`asignacion.entity.js:81`) rechaza el montaje de esa especial en cualquier tienda. Para corregir el dato sigue habiendo salida: una celda con `versionId` nulo no pasa por esa validación (`asignacion.usecases.js:75`), así que el analista puede desmontar la tienda sobrante y después volver a montar la especial en su dueña.
- **El caso normal no cambia**: `VersionTienda` tiene PK `(planograma_version_id, tienda_id)` (`001_esquema_inicial.js:108`), así que una tienda no puede contar dos veces. `crearConClon` escribe una sola fila, la de la dueña, y `promoverAPiloto` borra las filas de la versión antes de montar `[dueña]` (`version.repository.js:553`). Una especial bien formada siempre tiene 0 o 1 fila y se resuelve igual que antes.
- La prueba `back/test/infrastructure/tiendasEspeciales.test.js` cubre tres casos: una fila que gana al sufijo (versión 1), varias filas aunque el sufijo coincida (versión 2) y cero filas con y sin coincidencia de sufijo.

### M-01 (seguridad): 404 indistinguible. Resuelto

- `back/test/domain/adjunto.test.js:148-173`: compara status, code, message y details reales, sin sobrescribir nada, entre borrador e inexistente con el mismo id. Lo hace en `observar` y en `bloquear`, para la lista y para url-descarga. Eso cubre AB-15.
- La prueba de tienda ajena (`:181`) sigue construyendo la referencia con `status`/`code`/`message` literales. Como son literales, el `code` de la respuesta ajena queda fijado igual. No hace falta tocarla.

### M-1 (T10): documentación. Resuelto

- `SEQ_CU-02` (`.md` y `.mmd`) ya incluye los dos 422 de promover a piloto: el de tiendas inactivas, con `details.tiendaIds`, y el de especial de otra tienda o con dueña ambigua.
- `ESTADO_MODULOS.md` ya tiene la nota del módulo 13. Incluye la regla de estado, el 404 único, el modo `bloquear` y la resolución de la dueña.

### Pendientes que se mantienen

- **M-2**: el usuario confirmó que CAO y `Tienda.codigo` usan el mismo formato, así que se acepta no registrar DT-99.
- **M-3**: falta correr Postman en DEV. Le toca al coordinador antes del merge.
- **Menor (front, sin acción)**: con una dueña ambigua, `asignaciones.ts` oculta la especial en la vista por tienda, pero no la bloquea. Quien decide es el back, y el caso es anómalo.

### Veredicto ronda 1

**Aprobado con menores.** I-1 está corregido sin romper el flujo normal. Quedan solo M-3, que es operativo, y la nota menor del front.
