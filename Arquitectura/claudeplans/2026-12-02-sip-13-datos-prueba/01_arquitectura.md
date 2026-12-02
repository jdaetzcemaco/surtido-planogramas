# 01 — Arquitectura (impacto) · SIP-13 datos de prueba marcados y `NODE_ENV` obligatoria

Base: `eef4fb5` (rama `seg/sip-13-datos-prueba`). Líneas verificadas sobre este commit.

## 1. Entendimiento

Hoy `POST /pruebas/limpieza` (montado con `PRUEBAS_HABILITADAS=true` y `NODE_ENV!=='production'`,
`routes/index.js:47`) borra físicamente, con la regla A, cualquier planograma, tienda, producto o
accesorio por ID, con versiones, evidencias, auditoría y blobs (`pruebas.repository.js:215`
`eliminarDatos`). Y `env.js:31` cae a `development` si falta `NODE_ENV`, lo que monta `/pruebas`
en un ambiente mal configurado. Se corrige con: (a) registro de lo creado por una corrida en la tabla
`DatoPrueba` (migración 020), (b) limpieza solo de la intersección "ids pedidos ∩ registrados en la
corrida por el mismo usuario", y (c) `NODE_ENV` obligatoria con el modo degradado existente.

Nota: `DECISIONES-FASE9.md` dice "la app no arranca si falta `NODE_ENV`"; el acuerdo de la etapa 0
lo sustituye por el modo degradado (503 genérico) de SIP-05/06/07. Se sigue el acuerdo.

Casos de uso tocados (solo como punto de registro, sin cambio de comportamiento funcional):
CU-01-01 (crear planograma), alta de tienda (módulo 10), alta de accesorio (módulo 09), CU-04-01 /
CU-04-02 e importación (módulo 20), que crean `Producto` local desde CATI vía
`productoRepo.asegurarExistencia`. Soporte de pruebas (sin CU): `/pruebas/fixtures`, `/pruebas/limpieza`.

## 2. Flujo de proceso

Actor: analista (regla A) ejecutando la colección Postman en local/DEV.

1. El pre-request de colección genera `corridaId` (`{{$guid}}`) si está vacío y agrega el header
   `X-Corrida-Prueba: {{corridaId}}` a cada request.
2. Con pruebas montables (ver §3), el middleware `corridaPrueba` (después de `autenticacion`) valida el
   header: ausente → la request sigue sin marca; UUID inválido → 400; válido → lo guarda en el
   contexto de la solicitud (`contextoSolicitud`, AsyncLocalStorage) junto con el número de empleado.
   Sin pruebas montables el middleware no existe: el header se ignora por completo.
3. Al crear Planograma, Tienda, Accesorio o Producto (y en `POST /pruebas/fixtures`), el repositorio
   inserta la entidad y, si el contexto trae corrida, una fila `DatoPrueba` **en la misma
   transacción**. Si la fila falla, la entidad no queda.
4. `POST /pruebas/limpieza { corridaId, planogramaIds, tiendaIds, skus, accesorioIds }`:
   - lee lo registrado por `(corrida = corridaId, creado_por = usuario actual)`; si no hay nada → 404;
   - separa los ids pedidos en `permitidos` (registrados) e `ignorados` (el resto);
   - borra en una transacción los permitidos con su cascada actual y las filas `DatoPrueba` de la
     corrida del usuario; después borra los blobs (como hoy);
   - responde conteos + `ignorados`.

Estados de un dato de prueba: *no marcado* (todo lo existente y lo creado sin header) → *marcado*
(creado con header, inmutable) → *eliminado* (limpieza). No existe transición *no marcado → marcado*.

## 3. Impacto por capa

| Capa | Archivo / módulo | Cambio |
|---|---|---|
| BD | `back/src/infrastructure/db/migrations/020_dato_prueba.js` | Nueva tabla `DatoPrueba` (§5) |
| Config | `back/src/config/env.js` | `NODE_ENV` vía `leerObligatoriaEnumerada('NODE_ENV', ['development','test','production'])`; si es `null` → `variablesInvalidas.push('NODE_ENV')`. Sin `|| 'development'`. `NODE_ENV` exportado puede ser `null` |
| Config | `back/src/config/pruebasHabilitadas.js` (nuevo, función pura) | `pruebasMontables(env)` = `env.pruebas.habilitadas && ['development','test'].includes(env.NODE_ENV) && env.variablesInvalidas.length === 0`. Lista permitida, no "distinto de production" |
| Config | `back/index.js` | Sin cambio funcional (el log de `variablesInvalidas` ya cubre `NODE_ENV`); el log `entorno:` muestra `null` si falta |
| Infra HTTP | `back/src/infrastructure/http/routes/index.js:47` | Usar `pruebasMontables(env)`; si es true, montar `router.use(corridaPrueba)` justo después de `router.use(autenticacion)` y `/pruebas` como hoy |
| Infra HTTP | `back/src/infrastructure/http/middlewares/corridaPrueba.js` (nuevo) | Valida header (UUID v1-v5, regex canónica, minúsculas al guardar); 400 `CORRIDA_PRUEBA_INVALIDA`; 403 `CORRIDA_PRUEBA_SIN_USUARIO` si `req.usuario.numeroEmpleado` falta (no se admite `'sistema'` como dueño); re-ejecuta `ejecutarConContexto({ ...obtenerContexto(), corridaPrueba: { id, usuario } }, next)` |
| Infra HTTP | `back/src/infrastructure/http/contextoSolicitud.js` | Documentar el campo opcional `corridaPrueba` en el JSDoc; sin cambio de código |
| Infra repos | `back/src/infrastructure/repositories/datoPrueba.js` (nuevo, helper interno) | `registrarSiHayCorrida(trx, tabla, clave)`: lee `obtenerContexto()?.corridaPrueba`; si existe inserta en `DatoPrueba` con el `trx` recibido; si no, no hace nada. Constantes de `tabla` |
| Infra repos | `planograma.repository.js:69` `crear` | Ya transaccional: agregar `registrarSiHayCorrida(trx, 'Planograma', id)` |
| Infra repos | `tienda.repository.js:124` `crear` | Envolver en `db.transaction`; registrar `'Tienda'` |
| Infra repos | `accesorio.repository.js:48` `crear` | Envolver en `db.transaction`; registrar `'Accesorio'` |
| Infra repos | `producto.repository.js:84` `crearDesdeCati` | Envolver en `db.transaction`; registrar `'Producto'` con el SKU. Cubre posiciones e importación sin tocar sus casos de uso |
| Infra repos | `pruebas.repository.js` | `sembrarFixtures`: registrar cada Tienda, Planograma creado y Producto/Accesorio **solo si se insertó** (`asegurarProducto`/`asegurarAccesorio`) con el mismo `trx`. Nuevo `obtenerRegistrados({ corridaId, usuario })` → `{ planogramaIds, tiendaIds, skus, accesorioIds }`. `eliminarDatos` recibe `{ corridaId, usuario }` y borra las filas `DatoPrueba` dentro de su transacción |
| Dominio | `back/src/domain/pruebas/pruebas.repository.js` | Contrato: `obtenerRegistrados`, firma nueva de `eliminarDatos` |
| Dominio | `back/src/domain/pruebas/pruebas.usecases.js` | `sembrarFixtures(repo, usuario)` sin cambio de firma (la corrida va por contexto; ver §7). `limpiarDatos(repo, blobStorage, { corridaId, usuario, ...ids })`: obtener registrados → 404 si vacío → `separarPorRegistro` → listar blobs y eliminar solo permitidos → devolver `ignorados` |
| Dominio | `back/src/domain/pruebas/datoPrueba.entity.js` (nuevo) | Pura: `separarPorRegistro(pedidos, registrados)` → `{ permitidos, ignorados }` (ids numéricos comparados como número; SKUs con `trim`, comparación exacta) y `errorCorridaNoEncontrada()` |
| Aplicación | `back/src/application/pruebas/pruebas.controller.js` | `schemaLimpieza`: `corridaId: Joi.string().guid({ version: [...] }).required()`; listas con `.max(500)`; `sembrarFixtures` exige corrida en contexto → 400 `CORRIDA_PRUEBA_REQUERIDA` si falta (fixtures sin marca no se podrían limpiar nunca); pasa `usuarioActual(req)` a `limpiarDatos` |
| Infra HTTP | `back/src/infrastructure/http/middlewares/errorHandler.js:58` | Sin cambio: con `NODE_ENV` `test`/`null` `isDev` es false (más seguro) |
| CI | `.github/workflows/develop_planogramas-api-dev.yml` y `main_planogramas-api-prod.yml` | `env: NODE_ENV: test` en el paso "Pruebas automatizadas" |
| Pruebas back | `back/test/http/*.test.js` que cargan `app` | Fijar `process.env.NODE_ENV = 'test'` al inicio, como ya hacen con `FILTRO_TIENDA` (`filtroTienda.test.js:11`, `matrizPermisos.test.js:9`) |
| Postman | `postman/planogramas-import.postman_collection.json` | Variable `corridaId`; pre-request de colección (genera si vacío + `pm.request.headers.upsert`); `99 - Limpieza` envía `corridaId`, valida `ignorados` vacíos y vacía `corridaId`; nuevos escenarios 400/404 en la carpeta de pruebas |
| Docs | `CLAUDE.md`, `Arquitectura/DESPLIEGUE_AZURE.md` (§variables, líneas 145 y 184), `Arquitectura/ESTANDAR_PRUEBAS_POSTMAN.md` §5.1, `Arquitectura/MODELO_DATOS_V3.mmd`, `Arquitectura/ESTADO_MODULOS.md` (soporte de pruebas) | Tabla de migraciones (020 pendiente en DEV y PROD), `NODE_ENV` obligatoria, header y corrida |
| Front | — | Sin cambio |

Regla de dependencia: el dominio no conoce el header ni la corrida al crear; el marcado es
responsabilidad de infraestructura (middleware → contexto → repositorio), igual que el token CAO que
lee `infrastructure/cati/tokenManager.js`. La limpieza sí es lógica de dominio (intersección y
propiedad) y se prueba con repositorio falso.

## 4. Contratos

No existe carpeta de contrato para `/pruebas` en `Arquitectura/Contratos/` (solo se documenta en
`ESTANDAR_PRUEBAS_POSTMAN.md` §5.1 y `DESPLIEGUE_AZURE.md`). Se crea
`Arquitectura/Contratos/99_pruebas/` con los dos contratos.

**Header `X-Corrida-Prueba`** (todas las rutas de `/api/v1` cuando `pruebasMontables(env)`)
- Ausente: sin efecto. Presente con UUID válido: marca lo que la request cree.
- `400 { error: { code: 'CORRIDA_PRUEBA_INVALIDA', message } }` si no es UUID.
- `403 { error: { code: 'CORRIDA_PRUEBA_SIN_USUARIO', message } }` si el token no trae número de empleado.
- Con pruebas no montables: ignorado (ni valida ni marca).
- Orden: `autenticacion` (401) → `corridaPrueba` (400/403) → autorización de la ruta.

**`POST /api/v1/pruebas/fixtures`** (regla A)
- Requiere header válido. Sin header → `400 CORRIDA_PRUEBA_REQUERIDA`.
- Response 201 igual que hoy. Todo lo insertado queda registrado en la corrida.

**`POST /api/v1/pruebas/limpieza`** (regla A + dueño de la corrida)
- Request: `{ corridaId: uuid (obligatorio), planogramaIds: int[] ≤500, tiendaIds: int[] ≤500, skus: string[] ≤500, accesorioIds: int[] ≤500 }`.
- 200: `{ planogramas, tiendas, productos, accesorios, blobs, blobsConError: string[], ignorados: { planogramaIds, tiendaIds, skus, accesorioIds } }`.
- 400 `VALIDACION` (Joi) si `corridaId` falta o no es UUID, o listas inválidas.
- 404 `CORRIDA_NO_ENCONTRADA` si no hay filas `DatoPrueba` de `(corridaId, usuario actual)`.
  Misma respuesta para "no existe" y "es de otro usuario" (no revela corridas ajenas). No borra nada.
- Diferencia con hoy: `corridaId` obligatorio, campo `ignorados`, 404 nuevo, límite de listas.

## 5. Datos

Migración **`020_dato_prueba.js`** (siguiente disponible; 019 = `AccesoFueraDeTienda`, aún pendiente
en DEV y PROD: 020 depende del orden, no de su contenido).

```
DatoPrueba
  id           int identity PK
  corrida      uniqueidentifier NOT NULL        -- t.uuid
  tabla        varchar(20) NOT NULL             -- CHECK IN ('Planograma','Tienda','Accesorio','Producto')
  clave        nvarchar(50) NOT NULL            -- id como texto o SKU (Producto.sku es string(50))
  creado_por   nvarchar(50) NOT NULL            -- número de empleado
  creado_en    datetime2 NOT NULL DEFAULT SYSUTCDATETIME()
  UX_DatoPrueba_clave       UNIQUE (tabla, clave)              -- un registro solo puede ser de una corrida
  IX_DatoPrueba_corrida     (corrida, creado_por, tabla)
```

- Una sola columna `clave` (en vez de `registro_id` + `sku`): evita columnas nulas cruzadas; la
  intersección se calcula en la aplicación.
- `UNIQUE (tabla, clave)` y no `(corrida, tabla, clave)`: un registro pertenece como máximo a una
  corrida (los ids identity no se reutilizan; un SKU borrado y re-creado tiene antes su fila eliminada
  por la limpieza).
- Sin FK a las tablas marcadas: `Producto` usa clave string y la fila debe tolerar que la entidad se
  borre por la API normal (la limpieza ignora claves que ya no existen y elimina su fila).
- Retrocompatible: tabla nueva; los datos existentes quedan sin marca y la limpieza nunca los toca.
  Limpiar los datos de prueba antiguos de OTB queda fuera (manual, DT nueva).
- `down`: `dropTableIfExists('DatoPrueba')` (solo DEV; pierde las marcas de corridas abiertas).
- Patrón `if (await knex.schema.hasTable(...)) return;` como 019. CHECK con `knex.raw` después del
  `createTable`.

## 6. Rendimiento y escalabilidad

- Volumen: decenas de filas por corrida, pocas corridas por día en DEV; en PROD la tabla queda vacía
  (pruebas nunca montadas).
- Registro: un INSERT extra por creación, solo con header. `tienda.crear`, `accesorio.crear` y
  `crearDesdeCati` pasan a transacción de un INSERT + uno opcional: costo despreciable. Sin header no
  se abre consulta a `DatoPrueba` (el helper sale antes de tocar la BD).
- `obtenerRegistrados`: una consulta por índice `(corrida, creado_por, tabla)`.
- Limpieza: una transacción como hoy; listas acotadas a 500 por tipo para no generar `IN` gigantes
  (SQL Server limita a 2100 parámetros por consulta: 4×500 cabe con holgura en las consultas que
  combinan dos listas).
- Sin N+1 nuevos. Los bucles existentes (`eliminarVersiones`, `eliminarProductosHuerfanos`) se
  mantienen.
- Concurrencia: dos corridas creando el mismo SKU desde CATI → la segunda falla por PK de `Producto`
  como hoy (no empeora). La transacción de registro no amplía bloqueos sobre tablas de negocio.

## 7. Alternativas descartadas y decisión

- Pasar la corrida como parámetro explícito controller → caso de uso → repositorio: tocaría 6+ casos
  de uso (planograma, tienda, accesorio, posición crear/editar, importación ×2) para un asunto de
  infraestructura de pruebas; descartada en favor del contexto de solicitud ya existente.
- Registrar en `DatoPrueba` desde el caso de uso después de crear (sin transacción común): rompe la
  atomicidad pedida.
- Columna `es_prueba` en cada tabla: invade 4 tablas de negocio y no guarda corrida ni dueño.
- Limpiar "todo lo registrado en la corrida" ignorando el body: más simple, pero el acuerdo exige
  intersección con ids y reporte de `ignorados`.
- 403 para corrida ajena: revela que la corrida existe; se usa 404 uniforme.
- Rechazar con 409 la creación con una corrida de otro usuario: innecesario, la limpieza filtra por
  `creado_por` fila a fila y el UUID no es adivinable.
- `NODE_ENV` con arranque fallido (`process.exit`): contradice el acuerdo (modo degradado observable).

**Decisión**: tabla `DatoPrueba` (020) poblada por los repositorios dentro de la transacción de
creación, leyendo la corrida del `contextoSolicitud`; middleware `corridaPrueba` montado solo con
`pruebasMontables(env)` (lista permitida `development|test`, pruebas habilitadas y sin variables
inválidas); limpieza = intersección con lo registrado por `(corrida, creado_por)` y 404 uniforme;
`NODE_ENV` en `variablesInvalidas` con el mecanismo de SIP-05/06/07.

Pruebas a prever (detalle en `PLAN.md`): `separarPorRegistro` y `limpiarDatos` con repo falso
(ignorados, 404, solo permitidos llegan a `eliminarDatos`/`listarBlobs`); `pruebasMontables` (tabla de
combinaciones, incluido `NODE_ENV` null/`production`/`PRODUCTION`); `env` con `NODE_ENV` ausente →
`variablesInvalidas` incluye `NODE_ENV`; middleware `corridaPrueba` (ausente, inválido 400, válido
pone contexto, sin número de empleado 403); `registrarSiHayCorrida` usa el `trx` recibido y no hace
nada sin contexto; `rutasProtegidas`/`matrizPermisos` siguen en verde con `NODE_ENV=test`.

## 8. Preguntas abiertas

1. **Filas `DatoPrueba` que no se borran**: el acuerdo dice "borra las filas de la corrida". Si un
   registro marcado no viene en el body, o es un producto/accesorio que sigue referenciado y no se
   borra, al eliminar su fila pierde la marca para siempre. Recomendación: borrar solo las filas de
   registros eliminados o que ya no existen y conservar las demás (la corrida sigue limpiable).
   ¿Se acepta este ajuste o se mantiene "borrar todas"?
2. **`skuRealEnCatiNoLocal`**: hoy la colección borra un SKU real de CATI que la corrida trajo a la
   tabla local. Con el cambio solo se borra si esa corrida lo creó (si ya existía localmente queda en
   `ignorados`). ¿De acuerdo con que la prueba Postman deje de exigir `ignorados` vacío para `skus`,
   o se prefiere exigirlo vacío y aceptar falsos fallos en corridas posteriores?
3. **P5 (prerrequisito)**: confirmar `NODE_ENV=production` en `planogramas-api-prod` y
   `NODE_ENV=development` en `planogramas-api-dev` antes de publicar; sin ellas el ambiente queda en
   503.
4. ¿Algún otro proceso (scripts de `back/scripts/`, jobs, local de otros desarrolladores) arranca la
   API sin `NODE_ENV`? Los scripts de migración no se afectan (`knexfile.js` solo usa `env.db`), pero
   un `.env` local sin `NODE_ENV` dejará la API local en 503 hasta agregarla.

## 9. Para Seguridad

1. Que el header solo se lea con `pruebasMontables(env)` (lista permitida `development|test`) y que
   el middleware no exista en PROD aunque llegue el header.
2. Propiedad de la corrida: filtro por `creado_por` en lectura y borrado, 404 uniforme, y rechazo de
   usuarios sin número de empleado (no se admite `'sistema'` como dueño compartido).
3. Que ningún camino permita marcar registros existentes (solo INSERT de entidades nuevas; `UNIQUE
   (tabla, clave)`; `asegurarProducto/asegurarAccesorio` registran solo si insertan).
4. Atomicidad: el `trx` del registro es el mismo que el de la creación en los 5 puntos
   (planograma, tienda, accesorio, producto, fixtures).
5. Cascada de la limpieza: al borrar una tienda marcada se borran evidencias y auditoría de
   asignaciones asociadas a ella aunque pertenezcan a planogramas reales (comportamiento actual);
   validar que es aceptable.

UX: no aplica (sin cambios de front).

## 10. Deuda detectada

- **DT-99** (Baja · back · datos): datos de prueba antiguos sin marca en OTB (tiendas `PMF*`,
  planogramas "Fixture …", productos/accesorios fixture) quedan fuera del alcance de la limpieza;
  requieren limpieza manual.
- **DT-100** (Baja · back): el marcado lee la corrida desde `contextoSolicitud` en repositorios (acople
  repositorio → contexto HTTP, mismo patrón que `tokenManager`); si se agregan más tablas marcables,
  revisar si conviene un puerto explícito.
- **DT-11** sigue abierta: `/pruebas` usa la regla A transitoria, sin permiso propio en CAO.
- Si la pregunta 1 se resuelve como "borrar todas", registrar la pérdida de marca como deuda Baja.
