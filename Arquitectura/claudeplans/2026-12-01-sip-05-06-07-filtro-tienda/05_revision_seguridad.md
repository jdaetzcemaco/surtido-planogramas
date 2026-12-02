# 05 — Revisión de seguridad del diff: SIP-05 + SIP-06 + SIP-07

- **Diff revisado**: `git diff 0b7ce83` + archivos sin seguimiento de `git status --short` (rama
  `seg/sip-05-06-07-filtro-tienda`, sin commits). Contrastado con `PLAN.md`, `02_seguridad.md` y `04_implementacion.md`.
- **Pruebas**: `cd back && npm test` → 426/426 (corrido en esta revisión). No se ejecutó `migrate` ni `migrate:status`; no se leyó `back/.env`.
- **Veredicto**: **Aprobado con observaciones**. 0 Bloqueantes · 0 Importantes · 4 Menores. Los Menores pueden
  corregirse en esta misma rama o registrarse como deuda; ninguno abre acceso a datos de otra tienda.

## 1. Verificación de controles (C-01 a C-25)

| Control | Estado | Evidencia |
|---|---|---|
| C-01 regla pura que falla cerrado | Cumple | `domain/compartido/permisos.js:66-75` (`puedeOperarTienda`): analista → true; pedido vacío o `tiendas` no arreglo → false; compara normalizado no vacío; sin comodines ni perfiles. Casos en `test/domain/permisos.test.js` |
| C-02 orden: filtro antes de toda lectura/escritura dependiente | Cumple | `implementacion.usecases.js:58-62` (`obtenerTiendaDelUsuarioOFallar`) es la primera llamada de resumen/productos (l.138, l.221); evidencias vía `validarTiendaYVersion` (l.30-34) antes de góndola/base64/blob/crear; descargar/eliminar filtran tras `buscarEvidenciaOFallar` y antes del blob y del 403 de autor (l.155, l.178); planogramas tras `buscarPorId` (`tienda.usecases.js:113`) |
| C-03 404 indistinguible | Cumple | Mismas fábricas (`errorNotFound(tiendaId)`, `errorTiendaNoEncontrada`, `errorEvidenciaNoEncontrada(id)`); `deepEqual` contra inexistente en `evidenciaFiltroTienda.test.js:65`, `tiendaUsecases.test.js:62`, `implementacionUsecases.test.js` (bloque l.337); productos sin `details` |
| C-04 `acceso` ausente/incompleto ⇒ bloquear | Cumple | `domain/compartido/accesoTienda.js:42,51` (igualdad estricta con `'observar'`); `accesoTienda.test.js:15` |
| C-05 todos los controllers pasan `acceso` | Cumple | 8 llamadas en los 3 controllers; `test/http/filtroTienda.test.js:139-196` recorre las 7 rutas con id + `GET /tiendas` en bloquear/observar/analista |
| C-06 `GET /tiendas` filtrado en ambas ramas | Cumple | `tienda.usecases.js:46-60` (`tiendasVisibles` en las dos ramas; sin `acceso` filtra) |
| C-07 código de la BD, inexistente sin registro | Cumple | `exigirTiendaDelUsuario` recibe `tienda.codigo` / `evidencia.tiendaCodigo`; se invoca solo tras el 404 de inexistente |
| C-08 JOIN sin colisión | Cumple | `infrastructure/repositories/evidencia.repository.js:70-76` (`select('EvidenciaImplementacion.*', 'Tienda.codigo as tienda_codigo')`, `where` calificado); `.toSQL()` en `test/infrastructure/evidencia.repository.test.js` |
| C-09 sin campos nuevos en respuestas | Cumple | `formatearEvidencia` sin cambio (no expone `tiendaCodigo`); claves exactas en `evidenciaFiltroTienda.test.js:102` |
| C-10 nada se sube para tienda ajena | Cumple | Contadores `subir/crear/gondolaPerteneceAVersion/listarVersionesAsignadas` en 0 (`evidenciaFiltroTienda.test.js:70`, HTTP l.155) |
| C-11 el registro nunca rompe la petición | Cumple | `filtroTienda.js:42` (`Promise.resolve(...).catch`), `try/catch` envolvente l.46-83; `try/catch` en dominio (`accesoTienda.js:45-49`); prueba con `unhandledRejection` espiado |
| C-12 MERGE parametrizado y atómico | Cumple | `accesoFueraDeTienda.repository.js:10-20` constante, 9 `?`, `HOLDLOCK`, `;` final; reintento único ante 2627/2601 |
| C-13 deltas, no totales | Cumple | `filtroTienda.js:62-74`; prueba con reloj inyectado. Ver M-4 sobre la documentación del alcance de la pérdida |
| C-14 contenido sin nombres, truncado, sin `\n` | Cumple (con M-1) | Evento armado en dominio solo con número/códigos/método/ruta; truncado 50/20/500/150/10 y sin `\r\n\t` en `filtroTienda.js:16-31` |
| C-15 caché acotado | Cumple | `filtroTienda.js:63` y prueba de 5 001 claves |
| C-16 sin registro en `GET /tiendas`, regla A ni propia | Cumple | `tiendasVisibles` no registra; pruebas de dominio y HTTP |
| C-17 sin purga automática | Cumple | Sin `DELETE`/`purgar` en repositorio, adaptador ni contrato; limpieza manual documentada en `ESTADO_MODULOS.md`; DT-90 registrada |
| C-18 ningún endpoint expone la tabla | Cumple | Sin rutas nuevas |
| C-19 variable obligatoria sin fallback | Cumple | `config/variablesObligatorias.js:15-18` (normaliza antes de decidir, sin defecto); prueba con fuente inyectada |
| C-20 503 genérico antes de parsers y router | Cumple (con M-3) | `app.js:27` después de `cors` y antes del primer `express.json` (l.36); cuerpo exacto sin `details` |
| C-21 solo el nombre en el log | Cumple | `index.js:14` + `mensajeVariablesInvalidas` |
| C-22 pruebas HTTP deterministas | Cumple | `FILTRO_TIENDA` fijado antes del `require` y `filtroTienda.js` sustituido en `matrizPermisos.test.js:9,60` y `http/filtroTienda.test.js:11,59`; la suite pasa con un `.env` que no define la variable |
| C-23 migración 019 segura, reversible, no aplicada | Cumple (revisión) | `hasTable`, tabla nueva, índice único de 5 columnas (~463 bytes), `IX_..._fecha`, sin FK, comentario de rollback solo DEV; `CLAUDE.md` la anota pendiente en DEV y PROD. No se verificó con `migrate:status` |
| C-24 script DEV→PROD ignora la tabla | Cumple | `plan.js:20,118` (`TABLAS_EXCLUIDAS`, no está en `ORDEN_TABLAS`) + prueba |
| C-25 variable antes del código | Cumple | `DESPLIEGUE_AZURE.md` (App Settings antes del push, aviso de *Health check*, paso a `bloquear` tras revisar la tabla, 019 con confirmación) |

**Pruebas de abuso AB-01 a AB-23**: cubiertas por las pruebas de dominio (`tiendaUsecases`, `implementacionUsecases`,
`evidenciaFiltroTienda`, `accesoTienda`, `permisos`), infraestructura (`filtroTienda`, `accesoFueraDeTienda.repository`,
`evidencia.repository`), aplicación (`accesoTienda`, AB-21) y HTTP (`filtroTienda`, `servicioNoDisponible`). Retención:
sin borrado automático, conforme a la decisión del usuario.

## 2. Hallazgos

### M-1 · Menor — Variantes de mayúsculas en la URL generan claves distintas del registro
- **Dónde**: `back/src/application/compartido/accesoTienda.js:15` (`ruta: \`${req.baseUrl}${req.route?.path ?? ''}\``).
- **Escenario** (verificado con Express 5 del repo): el enrutado no distingue mayúsculas, y `req.baseUrl` conserva el texto
  que llegó. `GET /API/V1/TiEnDaS/12/implementacion` responde igual y registra `ruta = '/API/V1/TiEnDaS/:tiendaId/implementacion'`.
  Un usuario de tienda autenticado puede generar hasta 2^11 variantes por ruta de `/tiendas` (2^13 en `/evidencias`) por tienda
  ajena y día. Cada variante es una clave nueva del caché, así que se salta el límite de 5 min: un `MERGE` y una línea
  `[filtro-tienda]` por petición, y vacía el caché al llegar a 5 000 claves, lo que borra los deltas pendientes legítimos (DT-87).
  Con la intercalación por defecto (CI) de SQL Server, las filas no se multiplican, pero `ruta` queda guardada con las
  mayúsculas del atacante. Si la intercalación de `ruta` distingue mayúsculas, sí se multiplican las filas de una tabla
  que no tiene retención. No hay fuga de datos.
- **Corrección**: `ruta: \`${req.baseUrl.toLowerCase()}${req.route?.path ?? ''}\`` (`baseUrl` no lleva parámetros en estas
  rutas; no aplicar `toLowerCase` a `route.path` para conservar `:tiendaId`). Agregar a `test/application/accesoTienda.test.js`
  el caso `baseUrl '/API/V1/TiEnDaS'` → `'/api/v1/tiendas/:tiendaId/implementacion'`.

### M-2 · Menor — `back/.env.example` no documenta `FILTRO_TIENDA`
- **Dónde**: `back/.env.example` (archivo versionado sin cambios en el diff). T1 lo pedía y `04_implementacion.md`
  marca T1 como completa.
- **Escenario**: quien arma su `.env` local a partir del ejemplo levanta la API en modo degradado, con 503 en todo `/api/v1`.
  Falla cerrado (no es riesgo de seguridad), pero hace perder tiempo y el entregable dice algo que no ocurrió.
- **Corrección**: agregar `FILTRO_TIENDA=observar` con el comentario de T1 (obligatoria; `observar` registra, `bloquear` aplica;
  si falta o es inválida, la API responde 503).

### M-3 · Menor — Ninguna prueba fija la posición real del middleware 503 en `app.js`
- **Dónde**: `back/test/http/servicioNoDisponible.test.js` monta una app mínima que copia el orden. `app.js:27` está bien hoy.
- **Escenario**: si alguien mueve la línea 27 debajo de `express.json` (l.36-40) o del router, la suite sigue en verde. En modo
  degradado se volverían a parsear bodies de hasta 21 MB y `/api/v1/health` respondería 200 (C-20).
- **Corrección**: un archivo de prueba propio que fije `process.env.FILTRO_TIENDA = 'invalido'` antes de `require('.../http/app')`
  (node:test aísla cada archivo en un proceso) y compruebe 503 en `GET /api/v1/health` y en un `POST /api/v1/agente-extractor/pdf-planograma`
  de 1 MB.

### M-4 · Menor — DT-87 subestima la pérdida de conteo
- **Dónde**: `back/src/infrastructure/accesoTienda/filtroTienda.js:67-74` y `Arquitectura/DEUDA_TECNICA.md` (DT-87).
- **Escenario**: un delta pendiente solo se escribe si llega otro acceso con la misma clave al menos 5 min después de la
  última escritura. Diez accesos en un minuto y ninguno después dejan `conteo = 1`: se pierde el delta, aunque no haya
  reinicio ni se vacíe el caché. Con las rutas de tienda del implementador este es el caso habitual. La presencia de la
  fila (lo que sirve para decidir el paso a `bloquear`) se mantiene, pero `conteo` y el número de líneas `[filtro-tienda]`
  son una cota inferior y pueden llevar a subestimar un abuso.
- **Corrección**: precisar DT-87 ("`conteo` es cota inferior: el delta posterior a la última escritura del día por clave
  no se escribe si no hay otro acceso ≥ 5 min después") y anotarlo en `ESTADO_MODULOS.md` junto a la consulta de revisión.
  Corregir el código (volcado por temporizador con `unref()`) es opcional.

## 3. Deuda detectada

- **DT-89 sin registrar**: `GET /versiones/:id/adjuntos` y `GET /adjuntos/:id/url-descarga` (regla I) siguen sin filtro por
  tienda ni estado. `04_implementacion.md` no la registró porque SIP-08 "sigue en el plan". Si esta rama llega a PROD en
  `bloquear` antes que SIP-08, el aislamiento por tienda queda incompleto. Hay que registrarla, o condicionar el paso a
  `bloquear` en PROD a que SIP-08 esté publicado (anotarlo en `SEGURIDAD_PERMISOS.md` §8).
- DT-01/DT-10/DT-12 en Parcial, DT-87/88/90/91/92/93: registradas correctamente (DT-87 con la precisión de M-4).
