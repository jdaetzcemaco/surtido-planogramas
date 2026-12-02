# 01 — Arquitectura (impacto) · SIP-08: adjuntos para la regla I solo en versiones publicadas/piloto de sus tiendas

- **Base**: `c4b401b` · rama `seg/sip-08-adjuntos` (depende de `seg/sip-05-06-07-filtro-tienda`) · Tamaño L, sin UX.
- **Piezas reutilizadas de SIP-05/06/07** (`2026-12-01-sip-05-06-07-filtro-tienda/PLAN.md`): `puedeOperarTienda` y
  `codigosTiendaDelUsuario` (`back/src/domain/compartido/permisos.js`), `exigirTiendaDelUsuario` y
  `eventoFueraDeTienda` (`back/src/domain/compartido/accesoTienda.js`), `accesoTiendaDe(req)`
  (`back/src/application/compartido/accesoTienda.js`), adaptador `infrastructure/accesoTienda/filtroTienda.js` y
  tabla `AccesoFueraDeTienda` (migración 019, sin aplicar).

## 1. Entendimiento

Hoy cualquier usuario con PLA009/PLA010 lista los adjuntos y obtiene una URL SAS de **cualquier** versión (incluidas
borrador, en desarrollo y archivadas) y de cualquier tienda. Tras el cambio, un usuario **sin** regla A solo los ve si
la versión está en piloto/publicado (siempre) **y** está montada en alguna de sus tiendas (según `FILTRO_TIENDA`).
Además se elimina `PUT /versiones/:id/tiendas` (sin consumidor; asignaba tiendas a versiones no montables) y
promover a piloto rechaza tiendas inactivas o inexistentes con 422.

CU afectados: **CU-09-02** (listar adjuntos) y **CU-09-05** (descargar adjunto) pasan a actor "Analista / Implementador
(restringido)"; **CU-02-03** (promover a piloto: 422 por tiendas); **CU-02-05** (asignar tiendas a versión) deja de
existir como endpoint propio — la asignación de versiones montables vive en el módulo 15 (Estructura). CU-07 (Mi tienda)
sin cambio funcional.

## 2. Flujo de proceso

**Ver adjuntos de una versión (Mi tienda → "Archivos")**

| Quién | Condición | Resultado |
|---|---|---|
| Regla A (PLA001–PLA008) | — | Todo como hoy, **sin consultas extra** y sin registro |
| Solo regla I | Versión inexistente | 404 (como hoy) |
| Solo regla I | Versión en `borrador`, `en_desarrollo` o `archivado` | 404 idéntico al de inexistente, **en cualquier modo**, sin registro |
| Solo regla I | Piloto/publicado, montada en alguna de sus tiendas activas | 200 |
| Solo regla I | Piloto/publicado, sin ninguna de sus tiendas | `observar`: 200 + registro · `bloquear`: 404 + registro |

`GET /adjuntos/:id/url-descarga` sigue la misma tabla sobre la versión del adjunto; al rechazar **no se firma SAS**.

"Asignación vigente" = fila en `VersionTienda` de la versión, con la versión en `ESTADOS_MONTABLES` (piloto,
publicado) y la `Tienda` en estado `activo`: es exactamente lo que ve Mi tienda (`obtenerTiendaActivaOFallar` +
`listarVersionesAsignadas`). Una versión archivada o reemplazada deja de verse aunque conserve filas en `VersionTienda`
(ver §5).

**Promover a piloto (Estructura, analista)**: `en_desarrollo` → validar transición (422 como hoy) → **validar que todas
las `tiendaIds` (sin duplicados) existan y estén activas** → si alguna no: 422 `UNPROCESSABLE`
"Hay tiendas inactivas en la selección", `details: { tiendaIds: [...] }`, sin escribir nada → si todas: transacción
actual de `promoverAPiloto`. El front muestra el toast existente (`useVersiones.ts`, `mensajeDeError`).

**Regla "solo publicado/piloto se asignan a tiendas" — verificación de todas las escrituras en `VersionTienda`:**

| Escritura | Cumple | Nota |
|---|---|---|
| Módulo 15 `asignacion.repository.js:170` | Sí | `validarVersionMontable` (`asignacion.entity.js:78`) |
| `promoverAPiloto` / `promoverAPublicado` | Sí | la versión queda en piloto/publicado en la misma transacción |
| `reemplazarTiendas` (`version.repository.js:484`) | **No** — rama `!esMontable` reemplaza filas "informativas" | Se elimina con el PUT |
| `crearConClon` (`version.repository.js:203`) | **Excepción** — la versión especial nace en `borrador` con la fila de su tienda dueña | No es un montaje: es el vínculo dueño (`tiendaEspecialId`, `asignacion.repository.js:55`). Se mantiene; la regla de estado de SIP-08 la cubre. Se documenta |
| `pruebas.repository.js:103,107` | Sí (datos de prueba de versiones publicadas) | — |

`archivarVersion` (`actualizarEstado`) deja las filas `VersionTienda` de una piloto archivada a mano: no es asignación
nueva, pero es dato residual → deuda DT-95.

## 3. Impacto por capa

| Capa | Archivo | Cambio |
|---|---|---|
| Dominio | `back/src/domain/compartido/permisos.js` | Nueva `puedeOperarAlgunaTienda(usuario, codigos) → boolean` (analista → true; si no, `Array.isArray(codigos) && codigos.some((c) => puedeOperarTienda(usuario, c))`) |
| Dominio | `back/src/domain/compartido/accesoTienda.js` | Nueva `exigirAlgunaTiendaDelUsuario(acceso, codigosTienda, crearError)`; `exigirTiendaDelUsuario(acceso, codigo, crearError)` pasa a delegar en ella con `[codigo]` (una sola implementación). Evento: `codTiendaPedida` = primer código normalizado en orden ascendente de la lista, `''` si está vacía |
| Dominio | `back/src/domain/adjunto/adjunto.usecases.js` | Helper privado `exigirVersionVisible(versionRepo, acceso, version, crearError)`; `listarAdjuntos(adjuntoRepo, versionRepo, versionId, acceso)` y `obtenerUrlDescarga(adjuntoRepo, versionRepo, blobStorage, id, modo, acceso)` (**cambia la firma**: recibe `versionRepo`) |
| Dominio | `back/src/domain/version/version.repository.js` (contrato) | `listarCodigosTiendasVigentes(versionId) → Promise<string[]>`; `buscarEstadoTiendas(ids) → Promise<{ id, estado }[]>`; se quita `reemplazarTiendas` |
| Dominio | `back/src/domain/version/version.usecases.js` | `promoverVersion`: validación de tiendas activas antes de `promoverAPiloto` (función pura `tiendasNoActivas(ids, filas) → number[]` en `version.entity.js`); se elimina `reemplazarTiendasVersion` y su export |
| Infraestructura | `back/src/infrastructure/repositories/version.repository.js` | Implementa los dos métodos nuevos; en `promoverAPiloto` la consulta de `tiendasValidas` agrega `.where('estado', 'activo')` (defensa ante carrera); se elimina `reemplazarTiendas` (sin otro uso) |
| Aplicación | `back/src/application/adjuntos/adjuntos.controller.js` | `listar` y `urlDescarga` pasan `accesoTiendaDe(req)`; `urlDescarga` pasa `versionRepo` |
| Aplicación | `back/src/application/versiones/versiones.controller.js` | Se eliminan `reemplazarTiendas` y `schemaTiendas` |
| HTTP | `back/src/infrastructure/http/routes/versiones.routes.js:49-50` | Se elimina la ruta PUT. `GET /:id/tiendas` se mantiene (regla A) |
| Front | `front/src/hooks/useVersiones.ts:201-233` | Se elimina `useTiendasVersion` (sin consumidor) |
| Front | `front/src/services/versiones.service.ts:42-46` | Se eliminan `reemplazarTiendas` y `obtenerTiendas` (este último solo lo usaba el hook) |
| Front | `front/src/types/version.ts:66` | Se elimina `TiendasDeVersion` si `tsc -b` confirma que queda sin uso |
| Pruebas back | `test/domain/permisos.test.js`, `test/domain/accesoTienda.test.js`, `test/domain/adjunto.test.js`, `test/domain/version.test.js`, `test/http/filtroTienda.test.js`, `test/http/matrizPermisos.test.js:89` | Ver §6 del plan; la matriz quita `PUT /versiones/1/tiendas` de prohibidas y verifica 404 de ruta para el analista |
| Postman | `postman/planogramas-import.postman_collection.json` | Quitar 5 PUT de la carpeta de tiendas de versión; **reemplazar el setup** "Quitar todas las tiendas del piloto" (línea ~3871, lo usa la prueba 422 de publicar sin tiendas) por `POST /asignaciones/ediciones` con `versionId: null`; agregar 422 de promover con tienda inexistente/inactiva y 404 de regla I (versión borrador y versión de otra tienda) |
| Docs | `ENDPOINTS.md`, `Contratos/02_versiones/{PUT_versiones_tiendas,POST_versiones_promover}.md`, `Contratos/13_adjuntos/{GET_adjuntos_lista,GET_adjuntos_url_descarga}.md`, `CASOS_DE_USO.md`, `SEGURIDAD_PERMISOS.md:77,94`, `ESTADO_MODULOS.md` (02, 13), `DEUDA_TECNICA.md`, `DESPLIEGUE_AZURE.md`, `SEQ_CU-02_versiones_ciclo_vida.md` | Commit separado |
| BD | — | Sin migración |

## 4. Contratos

Sin endpoints nuevos. Guards de ruta sin cambio (403 antes de BD).

| Método y ruta | Cambio |
|---|---|
| `GET /api/v1/versiones/:id/adjuntos` (`Contratos/13_adjuntos/GET_adjuntos_lista.md`) | Regla I en versión no montable: `404 { error: { code: 'NOT_FOUND', message: 'Versión {id} no encontrada' } }` (misma fábrica que inexistente). Piloto/publicado ajena: igual con `bloquear`; 200 + registro con `observar`. Respuesta 200 sin cambios de forma |
| `GET /api/v1/adjuntos/:id/url-descarga` (`GET_adjuntos_url_descarga.md`) | Mismas reglas sobre la versión del adjunto; 404 `'Adjunto {id} no encontrado'`. Orden: 400 (query `modo`, controller) → 404. Sin SAS al rechazar |
| `PUT /api/v1/versiones/:id/tiendas` (`PUT_versiones_tiendas.md`) | **Eliminado** → 404 del manejador de rutas inexistentes. El contrato se marca "Eliminado (SIP-08, 2026-12-02)" con remisión a `POST /asignaciones/ediciones` |
| `POST /api/v1/versiones/:id/promover` (`POST_versiones_promover.md`) | Con `estadoDestino: 'piloto'`: `422 { error: { code: 'UNPROCESSABLE', message: 'Hay tiendas inactivas en la selección', details: { tiendaIds: [ids inactivos o inexistentes, ascendente] } } }`. Se corrige la regla 4 del contrato ("Los ids que no existen se ignoran" → 422). Orden: 400 → 404 versión → 422 transición → 422 tiendas |
| `GET /api/v1/versiones/:id/tiendas` | Sin cambio (regla A). Su único consumidor queda Postman (ver Preguntas abiertas) |

Diferencias con contratos existentes: los dos de adjuntos hoy dicen "404 = versión/adjunto no existe" y no mencionan
la regla I; el de promover declara que ignora ids inexistentes.

## 5. Datos

- **Sin migración.** Siguiente número disponible: **020** (019 existe sin aplicar en DEV/PROD).
- `listarCodigosTiendasVigentes(versionId)`: `VersionTienda ⋈ PlanogramaVersion ⋈ Tienda` con
  `VersionTienda.planograma_version_id = ?`, `PlanogramaVersion.estado IN (ESTADOS_MONTABLES)`, `Tienda.estado = 'activo'`,
  `pluck('Tienda.codigo')`. Usa la PK `(planograma_version_id, tienda_id)` de `VersionTienda` → búsqueda por prefijo;
  no hace falta índice nuevo.
- `buscarEstadoTiendas(ids)`: `Tienda whereIn id` → `{ id, estado }` (PK).
- **Retrocompatible.** Pueden existir filas `VersionTienda` en versiones no montables (PUT antiguo sobre
  borrador/en desarrollo, piloto archivadas a mano, especiales en borrador): quedan inertes porque la regla de estado se
  evalúa siempre y la consulta filtra por estado. No se limpian en este cambio (DT-95). Consulta de diagnóstico para
  David (solo lectura, opcional):
  `SELECT v.estado, COUNT(*) FROM VersionTienda vt JOIN PlanogramaVersion v ON v.id = vt.planograma_version_id WHERE v.estado NOT IN ('piloto','publicado') GROUP BY v.estado`.

## 6. Rendimiento y escalabilidad

- Regla A: 0 consultas extra (la decisión `esAnalista` va antes de cualquier consulta nueva).
- Regla I: listar = 1 consulta extra (PK); url-descarga = 2 extra (versión + códigos). Una por apertura del modal o
  por clic de descarga: volumen bajo. Sin N+1 (los códigos salen en una sola consulta por versión).
- Promover a piloto: 1 consulta extra fuera de la transacción; la transacción vuelve a filtrar por `estado = 'activo'`
  para cerrar la carrera de una tienda desactivada entre validación y escritura (en ese caso se omite, como hoy con
  inexistentes; ventana de milisegundos aceptada).
- Registro: reutiliza el caché con deltas de `filtroTienda.js` (C-13/C-15 de la rama base); sin cambios.

## 7. Alternativas descartadas y decisión

- Guard de ruta para adjuntos → descartado: no conoce estado ni tiendas sin consultar BD; el acuerdo es decidir en el caso de uso (igual que SIP-05/06/07).
- Reutilizar `versionRepo.listarTiendas(id)` → descartado: trae además todas las tiendas disponibles (escaneo completo) y no filtra estado.
- Inyectar `implementacionRepo` en adjuntos → descartado: obliga a cambiar la firma de 7 casos de uso; basta un método en `versionRepo`, que ya reciben.
- Registrar también los rechazos por estado → descartado: el registro sirve para calibrar el paso a `bloquear`; la regla de estado no tiene modo observar.
- Columna `recurso`/`version_id` en `AccesoFueraDeTienda` (019 sin aplicar) → descartado por alcance; la ruta plantilla ya distingue adjuntos (DT-94).
- Validar tiendas solo dentro de la transacción del repositorio → descartado: la regla de negocio queda en infraestructura; se valida en dominio y se refuerza en el repo.
- Mantener `PUT /versiones/:id/tiendas` restringido a montables → descartado: duplica el módulo 15 y no tiene consumidor.

**Decisión recomendada**: regla en el caso de uso con `exigirVersionVisible` (estado siempre → códigos vigentes →
`exigirAlgunaTiendaDelUsuario`), un único núcleo de filtro por tienda compartido con SIP-05/06/07, validación de tiendas
activas en dominio al promover a piloto, eliminación completa del PUT (back, front, Postman, contrato) conservando el
GET.

Pseudocódigo de referencia para el plan:

```js
async function exigirVersionVisible(versionRepo, acceso, version, crearError) {
  if (esAnalista(acceso?.usuario)) return;
  if (!esMontable(version.estado)) throw crearError();          // siempre, sin registro
  const codigos = await versionRepo.listarCodigosTiendasVigentes(version.id);
  exigirAlgunaTiendaDelUsuario(acceso, codigos, crearError);    // observar/bloquear + registro
}
// obtenerUrlDescarga: buscarAdjuntoOFallar → (si no analista) versionRepo.buscarPorId(adjunto.versionId)
//   ?? throw errorAdjunto → exigirVersionVisible(..., () => errorNotFound(`Adjunto ${id} no encontrado`)) → generarUrlDescarga
```

## 8. Preguntas abiertas

1. **`GET /versiones/:id/tiendas`**: al quitar `useTiendasVersion` queda sin consumidor en el front; solo lo usa Postman
   (verificación tras promover). ¿Se mantiene (recomendado: lectura de regla A, útil para verificar en Postman) o se
   elimina también?
2. **Tienda inactiva del usuario**: la decisión es que una versión montada solo en una tienda **inactiva** del
   implementador no le muestre adjuntos (coherente con Mi tienda, que ya responde 404 para tiendas inactivas). ¿Correcto?
3. **Datos residuales**: ¿se quiere ejecutar en DEV/PROD la consulta de diagnóstico de §5 antes de publicar, para saber
   cuántas filas `VersionTienda` hay en versiones no montables? (No cambia el comportamiento; decide la prioridad de DT-95.)

## 9. Para UX

No aplica (sin cambios de pantalla). Solo verificar en la revisión que el 422 de promover se ve con el toast existente
de `useVersiones.ts` ("Hay tiendas inactivas en la selección").

## 10. Para Seguridad

1. Orden y falla cerrada de `exigirVersionVisible`: sin `acceso`/`usuario` → regla de estado + `bloquear`; analista
   decidido solo con `esAnalista` (nunca perfil); 0 llamadas a `generarUrlDescarga` y a `listarPorVersion` al rechazar.
2. 404 indistinguible (mismo `status`, `code`, `message`, `details`) entre versión/adjunto inexistente, versión no
   montable y versión ajena en `bloquear`.
3. Refactor de `exigirTiendaDelUsuario` para delegar en `exigirAlgunaTiendaDelUsuario`: las pruebas de SIP-05/06/07
   deben seguir pasando sin cambios; evento con `codTiendaPedida` de la BD (primer código ordenado o `''`), sin datos
   personales.
4. Eliminación del PUT: confirmar 404 de ruta inexistente (no 403/405) y que ningún otro camino escribe `VersionTienda`
   en versiones no montables salvo `crearConClon` (excepción documentada).
5. Promover a piloto: 422 sin escritura parcial (la validación va antes de la transacción) y `details` solo con ids
   (sin nombres de tienda); la URL SAS ya emitida no se revoca (vigencia de `MINUTOS_VIGENCIA_DESCARGA`, fuera de alcance).

## 11. Deuda detectada

| ID sugerido | Deuda | Severidad | Área |
|---|---|---|---|
| DT-89 | Se **cierra** con este cambio; quitar de `DESPLIEGUE_AZURE.md` la condición "no pasar PROD a `bloquear` hasta SIP-08" | — | back · docs |
| DT-94 | `AccesoFueraDeTienda` no identifica la versión/adjunto pedido en los accesos a adjuntos (solo ruta plantilla y un código de tienda de la versión) | Baja | back |
| DT-95 | Filas `VersionTienda` residuales en versiones no montables (PUT antiguo, piloto archivada a mano por `archivarVersion` sin desmontar ni auditar); inertes para Mi tienda y adjuntos, pero inflan `totalTiendas` en el listado de versiones (`planograma.repository.js:105`) y apariciones (`producto.repository.js:193`) | Baja | back · datos |
| DT-96 | `promoverVersion` no valida que una versión **especial** promovida a piloto use solo su tienda dueña (verificar si el front lo impide; el back no) | Media (a confirmar) | back |
| — | `CASOS_DE_USO.md` CU-09-05 dice "a través del backend" (es SAS directa) y CU-09-02/05 tienen actor solo Analista: corregir en el commit de docs | — | docs |
