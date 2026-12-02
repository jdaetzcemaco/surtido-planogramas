# 05 — Revisión de calidad SIP-13 (ronda 1)

Rama `seg/sip-13-datos-prueba`, diff `git diff eef4fb5` más los archivos nuevos sin commit. Contra
`PLAN.md` (T1–T15, C1–C20) y `04_implementacion.md`.

## Verificación ejecutada

- `cd back && npm test` (con `NODE_ENV` sin definir en el shell): **517 pruebas, 517 pasan**.
- `grep "NODE_ENV ||"` y `!== 'production'` en `back/src`: solo queda un comentario en `pruebasHabilitadas.js:4`.
- **Regresión del hallazgo (limpieza con ids no registrados) contra el código base**: worktree temporal
  en `eef4fb5` con `test/domain/pruebasUsecases.test.js` copiado (worktree eliminado al terminar).
  - Base: `A2/A3/A4` **falla** (`r.ignorados` es `undefined`). Con esa aserción desactivada vuelve a
    **fallar** en la comprobación de lo que llega al repositorio: `listarBlobs`/`eliminarDatos` reciben
    `planogramaIds: [1, 99]` en lugar de `[1]`, que es justo el bug original (se borraba cualquier id).
    `A1/A5` **falla** (`Missing expected rejection`: la base borra sin verificar la corrida).
  - Base: `C4/A14`, `blobsConError` y `A17` pasan. Es lo esperado, porque prueban comportamiento que
    se conserva.
  - Con el cambio: 5/5 pasan.
  - Conclusión: la regresión detecta el bug real contra el código base y no depende solo de mutaciones.
- Todos los puntos de INSERT en `Planograma`, `Tienda`, `Accesorio` y `Producto` de `back/src` pasan por
  `registrarSiHayCorrida`, con el mismo `trx`. Son 4 repositorios y 4 de fixtures, y no queda ninguna
  ruta de creación sin marcar que deje ids de la colección en `ignorados`.
- Criterios de aceptación T1–T14: cumplidos según el diff, incluidos el `if` único de montaje, la
  validación estricta con Joi (también verifiqué que `unique` compara después del `trim`) y que
  `tienda.crear` llama a `obtenerDetalle` después del commit. El Runner de Postman y la prueba manual
  siguen pendientes porque necesitan la 020 aplicada; el plan ya lo prevé.

## Hallazgos

### Importante

**I-1 — Sin la migración 020, cualquier ambiente pierde el alta de SKU desde CATI, y el procedimiento de publicación no lo exige.**
- `back/src/infrastructure/repositories/producto.repository.js:105` (`borrarMarcaHuerfana` en
  `insertarProductoCati`) se ejecuta **siempre**, haya corrida o no (C10). Si la tabla `DatoPrueba` no
  existe, el DELETE falla con "Invalid object name", la transacción se revierte y
  `asegurarExistencia` → `crearDesdeCati` responde 500.
- Escenario: se publica a DEV o a PROD con la 019 aplicada (el Paso 0 actual) pero sin la 020. Un
  analista agrega una posición o importa un planograma con un SKU que solo existe en CATI y recibe un
  500. Afecta a usuarios reales, no solo a las pruebas.
- El riesgo está subestimado en los documentos:
  - `PLAN.md` (Riesgos) dice que solo falla "toda creación con header".
  - `Arquitectura/DESPLIEGUE_AZURE.md`, Paso 0 de §3 (líneas 51–53) y Paso 0 de §4 (líneas 76–78), que
    son los pasos que se siguen al publicar, solo exigen `FILTRO_TIENDA` y la 019. No mencionan la 020
    ni la confirmación de `NODE_ENV`, que también deja la API en 503 si falta.
  - La fila `PRUEBAS_HABILITADAS` (línea 195) presenta la 020 como requisito de las pruebas.
  - La 020 solo aparece en el checklist O1 de la migración DEV→PROD (línea 144).
- Corrección sugerida (solo documentación, dentro de T15): en el Paso 0 de §3 y de §4, agregar
  "aplicar 019 **y 020** y confirmar `NODE_ENV` exacta (`development`/`production`) en App Settings
  antes del push; sin la 020 el alta de SKU desde CATI responde 500 en cualquier ambiente". En la fila
  `PRUEBAS_HABILITADAS`, aclarar que la 020 es obligatoria en todos los ambientes. Corregir también la
  línea de Riesgos del plan.

### Menor

**M-1 — `eliminarDatos`, `listarBlobs` y los fixtures `crearTienda`/`crearPlanograma` no tienen prueba de su uso del acotado ni del marcado.**
- `back/src/infrastructure/repositories/pruebas.repository.js:196-198`, `:286-305`, `:55-70`.
- `pruebas.repository.test.js` prueba `acotarARegistrados` por separado, pero ninguna prueba comprueba
  lo siguiente:
  - que `eliminarDatos`/`listarBlobs` usen el resultado acotado y no `filtroPedido`;
  - que `borrarMarcasSinEntidad` corra dentro del mismo `trx`;
  - que `crearTienda`/`crearPlanograma` registren la marca.
- Escenario: si en un refactor se cambia `await acotarARegistrados(trx, filtroPedido)` por
  `filtroPedido`, se pierde C8 en silencio y la suite sigue en verde. El caso de uso todavía protege
  (C3), pero la defensa en profundidad ya no tiene prueba.
- Sugerencia: una prueba de `eliminarDatos` con `db.transaction` falso (reemplazando
  `db/connection` como en `pruebasRutas.test.js`) que registre los argumentos de `whereIn` y compruebe
  que un id no registrado no aparece. Exportar `crearTienda`/`crearPlanograma` para probarlos con
  `trxFalso`.

**M-2 — Import y reexport sin uso de `TABLAS` en el helper.**
- `back/src/infrastructure/repositories/datoPrueba.js:9` y `:56`: `TABLAS` se importa y se reexporta,
  pero el archivo no lo usa y ningún consumidor lo toma de ahí (todos lo importan desde
  `domain/pruebas/datoPrueba.entity`).
- Sugerencia: quitar el import y el reexport.

## Deuda

No agrego deuda nueva. I-1 se corrige en la documentación de esta misma entrega.

## Veredicto

**Requiere cambios**: 0 bloqueantes, 1 importante, 2 menores.

El código cumple el plan y la regresión está verificada contra la base. El único cambio necesario es
de documentación de despliegue (I-1): exigir la 020 y `NODE_ENV` en el Paso 0 de §3 y §4 de
`DESPLIEGUE_AZURE.md`. Los menores son opcionales.
