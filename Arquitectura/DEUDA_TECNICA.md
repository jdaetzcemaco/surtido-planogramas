# Deuda técnica

Registro de lo que sabemos que hay que corregir y decidimos no corregir todavía. Es la fuente única:
los agentes de `/desarrollo` reportan deuda nueva en sus entregables y el coordinador la consolida
aquí en la etapa de cierre.

**Reglas**
- Un ID por ítem (`DT-NN`, nunca se reutiliza). Al resolverlo, cambiar el estado a `Resuelta` con la
  fecha y el plan que lo cerró; no borrar la fila.
- Severidad: **Crítica** (riesgo de seguridad o pérdida de datos), **Alta** (bloquea crecer o publicar
  con confianza), **Media** (frena o genera inconsistencias), **Baja** (limpieza).
- Antes de planear un cambio, el arquitecto revisa si toca alguna deuda abierta y la incluye o la
  menciona en el plan.

| ID | Título | Severidad | Área | Detectada | Estado |
|----|--------|-----------|------|-----------|--------|
| DT-01 | Autorización por permisos/tiendas de CAO (permisos resueltos; falta el filtro por tienda) | Crítica | back | 2026-10-12 · configuración de `/desarrollo` | Parcial (permisos resueltos 2026-10-12; filtro por tienda implementado en SIP-05/06/07, se cierra con PROD en `bloquear`) |
| DT-02 | 78 archivos CSS con valores fuera de los tokens (lista legacy en `front/.stylelintrc.json`) | Media | front | 2026-10-12 · reglas de stylelint | Abierta |
| DT-03 | `listarPlanogramas` devuelve `pageSize: NaN` si recibe un valor no numérico | Baja | back | 2026-10-12 · pruebas de dominio | Abierta |
| DT-04 | Sin tokens de escala tipográfica ni de espaciado | Media | front | 2026-10-12 · configuración de `/desarrollo` | Abierta |
| DT-05 | 26 errores de stylelint preexistentes y `npm run lint` no corre en CI | Media | front · CI | 2026-10-12 · configuración de `/desarrollo` | Abierta |
| DT-06 | Cobertura de pruebas mínima: sin pruebas del resto de entidades, casos de uso ni integración HTTP/BD | Media | back · front | 2026-10-12 · configuración de `/desarrollo` | Abierta |
| DT-07 | `adjuntos` (13) y `agente-extractor` (salvo `/vision`, que ya tiene Postman; faltan `mensaje`, `imagen`, `facings` y `pdf-planograma`) sin carpeta de pruebas Postman | Media | back | 2026-10-12 · `CLAUDE.md` | Abierta |
| DT-08 | Estado de migraciones de PROD sin verificar | Alta | BD | 2026-10-12 · `CLAUDE.md` | Resuelta (2026-10-16: PROD verificado y en `017_indices_consolidado.js`, aplicada con `npm run migrate:prod`) |
| DT-09 | El workflow de API PROD instala devDependencies y usa `actions/setup-node@v3` (DEV usa `--omit=dev` y v4) | Baja | CI | 2026-10-12 · configuración de `/desarrollo` | Absorbida por DT-121 (H9) |
| DT-10 | Sin filtro por tienda del usuario en los endpoints I | Alta | back · front | 2026-10-12 · plan `2026-10-12-permisos-cao` | Parcial (SIP-05/06/07: filtro por tienda implementado; se cierra con PROD en `bloquear`) |
| DT-11 | Acciones con la regla transitoria A sin permiso propio en CAO | Media | back · front | 2026-10-12 · plan `2026-10-12-permisos-cao` | Abierta |
| DT-12 | Evidencias de cualquier tienda: lectura, carga y borrado por el usuario de tienda | Media | back | 2026-10-12 · plan `2026-10-12-permisos-cao` | Parcial (filtro por tienda en SIP-05/07; queda el borrado físico sin auditoría) |
| DT-13 | Nombre provisional del perfil de tienda (`TIENDA-EST`) | Baja | back · docs | 2026-10-12 · plan `2026-10-12-permisos-cao` | Abierta |
| DT-14 | La revocación de permisos tarda hasta 2 min (caché de CAO) | Baja | back | 2026-10-12 · plan `2026-10-12-permisos-cao` | Abierta (aceptada) |
| DT-15 | `fetch` a CAO sin timeout y `details` del 503 con `causa.message` | Baja | back | 2026-10-12 · plan `2026-10-12-permisos-cao` | Resuelta (2026-12-03, plan `2026-12-02-hardening-back`) |
| DT-16 | `express.json` (8 MB / 12 MB de `/vision` / 21 MB) corre antes de la autenticación | Baja | back | 2026-10-12 · plan `2026-10-12-permisos-cao` | Absorbida por DT-122 (H10) |
| DT-17 | Las consultas de lectura que fallan (403, 500) se muestran como lista vacía sin mensaje | Media | front | 2026-10-15 · revisión en navegador de `2026-10-12-permisos-cao` | Abierta |
| DT-18 | A 1024 px de ancho el `AppTopbar` del analista desborda y aparece scroll horizontal | Baja | front | 2026-10-15 · revisión en navegador de `2026-10-12-permisos-cao` | Abierta |
| DT-19 | Postman sin sub-carpeta de 403 con `TOKEN_CAO_TIENDA` | Baja | back · pruebas | 2026-10-15 · plan `2026-10-12-permisos-cao` (T15) | Abierta |
| DT-20 | Importación concurrente duplica SKUs: estado de la versión y `skusDeVersion` se leen fuera de la transacción (mitigado por el botón deshabilitado en vuelo) | Media | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-21 | `mensajeDeError` ignora `details` de los 400 en todo el front (solo se resolvió en el modal de importar Excel) | Media | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-22 | Campos legado `accesorio_codigo`/`tamano_accesorio_pulgadas` de importar-productos: retirarlos cuando el front nuevo esté en DEV y PROD | Baja | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-23 | Resolución de accesorios en la importación con una consulta por código (tope de 200); falta `buscarPorCodigos` en lote | Baja | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-24 | Sin índice en `PosicionAccesorio.posicion_id` | Baja | BD | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Resuelta (2026-10-16, plan `2026-10-15-consolidado-tiendas`, migración 017; aplicada en DEV, PROD pendiente por DT-08) |
| DT-25 | `importarProductos` no registra quién importó | Baja | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-26 | Importación de Excel sin caso de uso en `CASOS_DE_USO.md` | Baja | docs | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-27 | Extractores de PDF e imagen numerada solo devuelven ganchos enteros: el PDF sí imprime `54E`, hoy se lee como 54 o no cruza con "Por ubicar" | Media | back · IA | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Resuelta 2026-10-15 · plan `2026-10-15-ganchos-exhibicion-pdf` |
| DT-28 | `Gancho = number \| string` (forma mixta) en vez de un tipo explícito | Baja | back · front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-29 | Reglas duplicadas entre back y front: ganchos y código de accesorio | Baja | back · front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-30 | La unicidad de ganchos solo se valida dentro de cada posición, no entre posiciones de la versión (preexistente) | Baja | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-31 | Accesorio eliminado entre la verificación de catálogo y el `insert` de la importación termina en rollback y `500` genérico | Baja | back | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-32 | `GondolaFrameLienzo`, `NivelFilaLienzo` y `PosicionLienzo` no se montan en ninguna página (solo `GondolaEscalaLienzo`): posible código muerto | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-33 | Un texto de gancho `54. 5` (espacio tras el punto) se parte en `[54, 5]` en el lector del Excel | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-34 | Reglas de entrada de ganchos distintas entre chips (`54 E` no se acepta), drawer y Excel (unión `\d\s+E` sin helper compartido) | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-35 | Varios ganchos de exhibición en un facing angosto del lienzo a escala se recortan (el `title` los lista) | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-36 | El front no aplica dos topes del back en la importación: 100 ganchos por producto y 100 facings implícitos (el lote falla con 400 de Joi sin fila de Excel) | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-37 | Enteros de importación sin máximo (`unidades_por_facing`, `cantidad_apilable`, `capacidad_maxima`) pueden desbordar `INT` y terminar en `500` con rollback | Baja | back · front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-38 | El lector del Excel convierte en silencio un `0` explícito en `Cantidad_x_facing`/`cantidad_apilable` (a 1) y `capacidad_maxima` (a `null`) | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-tamano-accesorio` | Abierta |
| DT-39 | El extractor de imagen numerada descarta los ganchos de exhibición `54E` (schema `integer[]`) | Baja | back · IA | 2026-10-15 · plan `2026-10-15-ganchos-exhibicion-pdf` | Abierta |
| DT-40 | `datos_vision` de `importar-layout` sin tope de tamaño y con `ganchos_pdf`/`moduleId` sin validar | Baja | back | 2026-10-15 · plan `2026-10-15-ganchos-exhibicion-pdf` | Abierta |
| DT-41 | `TIPO_TIENDA_META.EXPRESS` usa el color literal `#7a5900` en vez de un token | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-bloque-tamano` | Abierta |
| DT-42 | En el Excel, un campo por bloque que venga sin sufijo (p. ej. `Facings` en vez de `Facings_TM`) se toma en silencio para TM/TE | Baja | front | 2026-10-15 · plan `2026-10-15-importar-excel-bloque-tamano` | Abierta |
| DT-43 | Catálogo de columnas del consolidado duplicado back (Excel) / front (tabla); mitigado con el mismo literal de 24 claves en una prueba de cada lado | Baja | back · front | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-44 | "Una versión por planograma por tienda" solo la garantiza el dominio, no la BD | Baja | back · BD | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-45 | El consolidado recalcula toda la base en cada request (sin caché); medir p95 en PROD (objetivo < 2 s) | Baja | back | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-46 | `validarConJoi` fuerza `stripUnknown: true`: los parámetros desconocidos se descartan en silencio en los módulos 16 y 17 | Media | back | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-47 | Limitadores por IP sin `trust proxy`: en App Service `vozLimiter` agrupa a todos los usuarios bajo la IP del proxy | Media | back | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Resuelta (2026-12-03, plan `2026-12-02-hardening-back`) |
| DT-48 | Exportación del consolidado síncrona en el event loop (mitigada con tope y semáforo de 1) | Baja | back | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-49 | `ui/Modal` sin Escape, foco inicial, trampa de foco ni devolución del foco al disparador | Media | front | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-50 | Colores literales en modales y filtros compartidos (`Modal.css`, `SeleccionMultipleModal.css`, `BotonSeleccionMultiple.css`, `SeleccionVersionesModal.css`, `ProductosVersiones.css`, `ProductosFiltros.css`), `constants/tiendas.ts` y `ESTADO_VERSION_IMPLEMENTACION_META` | Baja | front | 2026-10-15 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-51 | Vista Productos (`/productos`) oculta del menú del analista pero viva: ruta, página, endpoints y pruebas siguen activos sin acceso visible | Baja | front · back | 2026-10-16 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-52 | Tablas de Productos por versión y por tienda duplicadas (`ProductosVersiones` y `ConsolidadoTable`) y ruta de Por tienda fuera del grupo Productos (`/mantenimiento/consolidado-tiendas`) | Baja | front | 2026-10-16 · plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-53 | Consolidado: la exportación carga toda la base antes de tomar el semáforo y `/consolidado/tiendas/filtros` no tiene limitador | Media | back | 2026-10-16 · revisiones de calidad (M2) y seguridad (M1, M2) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-54 | El `down` de la 017 borra índices que la migración no creó y el `up` solo compara por nombre (posible índice duplicado en PROD) | Baja | BD | 2026-10-16 · revisión de seguridad (M3) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-55 | Deduplicación en vuelo de `listarSkusPorJerarquia`: si la primera llamada falla, todas las que esperaban reciben el mismo 503 | Baja | back | 2026-10-16 · revisión de seguridad (M4) del plan `2026-10-15-consolidado-tiendas` | Abierta (aceptada) |
| DT-56 | Las pruebas no fijan el orden de capas del consolidado (`validarQuery` → limitador) y `/consolidado/*` no tiene filas en `matrizPermisos.test.js` | Baja | back · pruebas | 2026-10-16 · revisión de seguridad (R1-M1) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-57 | Ganchos de exhibición menores que 10: el consolidado muestra `5E` y el resto de la app `05E`; helper de texto de gancho duplicado en el front | Baja | back · front | 2026-10-16 · revisión de calidad (M1) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-58 | Consolidado: peticiones y conteos desfasados (la búsqueda desde una página > 1 hace una petición de más; "Descargar" usa el resumen anterior mientras recarga) | Baja | front | 2026-10-16 · revisión de calidad (M4, M7) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-59 | Consolidado: estados incompletos (429 del listado se muestra como falla de conexión; filtros sin indicio de carga, chips con ids y selector de versión deshabilitado sin estilo) | Baja | front | 2026-10-16 · revisión de calidad (M8, N1, N2) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-60 | `ConsolidadoTable` repite chevron y badge `N planogramas` en cada fila principal de un grupo duplicado (controles idénticos para teclado y lector de pantalla) | Baja | front | 2026-10-16 · revisión de calidad (M6) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-61 | Limpieza del consolidado: `useConRetardo` definido en la página, `NIVELES_JERARQUIA` exportado junto al componente (aviso `only-export-components`) y rango de diacríticos con caracteres invisibles | Baja | back · front | 2026-10-16 · revisión de calidad (M5, M9, M10) del plan `2026-10-15-consolidado-tiendas` | Abierta |
| DT-62 | Filas antiguas de `EvidenciaImplementacion` y `Adjunto` con `subido_por` no numérico (nombre completo, `sistema`, fixtures): no se pueden atribuir y, en evidencias, nadie puede eliminarlas | Media | BD · back | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-63 | `mapAdjunto` expone `blobContainer`/`blobPath`/`blobUrl` en las respuestas de adjuntos | Baja | back | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-64 | `agregarAdjunto`/`reemplazarAdjunto` no borran el blob nuevo si falla la escritura en BD (queda huérfano) | Baja | back | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-65 | `usuarioActual` conserva respaldos `usuario`/`id`/`'sistema'` aunque el middleware garantiza `numeroEmpleado` | Baja | back | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-66 | El módulo 17 (evidencias) no tiene casos de uso en `CASOS_DE_USO.md` (los contratos citan CU-07-03, que no existe) | Baja | docs | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-67 | El nombre del autor de una carga puede salir de los claims del JWT si CAO no manda `username` | Baja | back | 2026-10-16 · plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-68 | Menores sin corregir de la revisión de calidad del autor de la carga: pruebas faltantes en `adjunto.test.js`, `formatearAutor` duplicado en el montaje, `title` que tapa el aviso "Supera el máximo", `tipoTitulo` con guiones y apóstrofos e indentación de `VersionResumenModal` | Baja | back · front | 2026-10-16 · revisión de calidad (M-01, M-02, M-03, M-05, M-06) del plan `2026-10-16-evidencia-usuario-carga` | Abierta |
| DT-69 | Script de un solo uso `back/scripts/migracion-dev-prod/` en el repo y desplegado al App Service PROD: retirarlo cuando PROD esté estable | Baja | back | 2026-10-16 · plan `2026-10-16-migracion-datos-dev-prod` | Abierta |
| DT-70 | Menores sin corregir de la revisión del script de migración DEV → PROD (filtro por esquema `dbo`, PK vacía en el hash, validación de la URL del blob, mensajes duplicados, identity antes/después si la transacción lanza excepción) | Baja | back | 2026-10-16 · revisiones de calidad y seguridad del plan `2026-10-16-migracion-datos-dev-prod` | Abierta |
| DT-71 | `catiClient.js` guarda su caché en un `Map` sin tope ni limpieza (mitigado: solo se consultan códigos de jerarquía existentes) | Media | back | 2026-10-19 · plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-72 | `ganchosPorPosicion` del listado Por versión carga cada versión en serie (`skuRepo.cargarVersion` × hasta 50) | Baja | back | 2026-10-19 · plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-73 | `accesoriosDePosiciones(posicionIds)` pasa ids de posición como parámetros SQL y con muchas versiones puede rozar el límite de 2 100 | Baja | back | 2026-10-19 · plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-74 | Área y Departamento del archivo de descarga salen de `Producto.categoria_nivel1/2` (dato registrado) y pueden diferir del filtro CATI en vivo | Baja | back | 2026-10-19 · plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-75 | El importador de categorías no avisa cuando el archivo trae varias filas del mismo SKU con estados distintos (gana la primera) | Baja | back | 2026-10-19 · plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-76 | `errorHandler` responde el 413 de `express.json` con `code: 'ERROR'` genérico; falta un código propio (`PAYLOAD_TOO_LARGE`) | Baja | back | 2026-10-19 · `04_implementacion.md` del plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-77 | Sin prueba cruzada del literal de encabezados del Pivote entre `columnasExportacion.js` (back) y `descargaPorVersion.ts` (front) | Baja | back · front | 2026-10-19 · `04_implementacion.md` del plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-78 | Postman sin escenario 422 `PIVOTE_NO_APLICABLE`: falta un Setup con dos versiones del mismo planograma, tipo y estado | Baja | docs | 2026-10-19 · `04_implementacion.md` del plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-79 | Filtro de jerarquía CATI (Área › Departamento) oculto en Productos por planograma (`MOSTRAR_FILTRO_JERARQUIA = false`): reactivarlo o eliminar el código muerto | Baja | front · back | 2026-10-19 · ronda 3 de `04_implementacion.md` del plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-80 | La vista extendida de Productos por planograma no tiene el modo compacto con chips (`ResumenFiltrosCompacto`): la barra completa se oculta | Baja | front | 2026-10-19 · ronda 2 de `04_implementacion.md` del plan `2026-10-19-productos-planograma-filtros-descarga` | Abierta |
| DT-81 | Limitadores del agente extractor en memoria del proceso: con varias instancias de App Service el cupo es por instancia | Baja | back | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Abierta |
| DT-82 | Sin tope de solicitudes simultáneas por usuario en `/agente-extractor/vision` | Baja | back | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Abierta |
| DT-83 | Sin cancelación encadenada en `/vision`: si el usuario cierra el modal, el back sigue esperando a n8n y Anthropic cobra | Baja | back | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Abierta |
| DT-84 | Timeouts de CAO/CATI sin `AbortSignal.timeout` uniforme (resto de H5; `catiClient` solo lo aplica con `timeoutMs`) | Baja | back | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Resuelta (2026-12-03, plan `2026-12-02-hardening-back`) |
| DT-85 | `ENDPOINTS.md` y `Contratos/` no documentan `mensaje`, `imagen`, `facings` ni `pdf-planograma` de `agente-extractor` | Baja | docs | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Abierta |
| DT-86 | `N8N_API_KEY` (y demás secretos del back) en App Settings en texto; mover a Azure Key Vault con referencias `@Microsoft.KeyVault(...)` | Baja | infra | 2026-12-01 · plan `2026-12-01-sip-09-vision-backend` | Abierta |
| DT-87 | Conteo de `AccesoFueraDeTienda` aproximado: el delta en memoria se pierde al reiniciar, escalar o vaciar el caché | Baja | back | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-88 | Tienda del implementador guardada por navegador (`localStorage`), no por usuario: en equipos compartidos arranca con la del usuario anterior | Baja | front | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-89 | `GET /versiones/:id/adjuntos` y su URL de descarga siguen sin filtro por tienda ni por estado para la regla I. **No pasar PROD a `FILTRO_TIENDA=bloquear` hasta publicar SIP-08** | Media | back | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Cerrada (SIP-08, 2026-12-02) |
| DT-90 | `AccesoFueraDeTienda` guarda números de empleado sin retención automática; depende de limpieza manual (David) | Baja | back · datos | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-91 | `GET /tiendas` acepta de regla I parámetros de analista (`estado=todos`, `sinVersionEspecial`…); en `observar` enumeran toda la cadena | Baja | back | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-92 | `GET /tiendas/:id/planogramas` no exige tienda activa (a diferencia de implementación/evidencias) | Baja | back | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-93 | Otros hooks de listado del front tragan el error y lo muestran como "sin datos" (patrón de `useTiendas` antes de SIP-05/06/07) | Baja | front | 2026-12-02 · plan `2026-12-01-sip-05-06-07-filtro-tienda` | Abierta |
| DT-94 | `AccesoFueraDeTienda` no identifica versión/adjunto en los accesos a adjuntos (`codTiendaPedida` es la primera tienda vigente o vacío) | Baja | back | 2026-12-02 · plan `2026-12-02-sip-08-adjuntos` | Abierta |
| DT-95 | Filas `VersionTienda` residuales en versiones no montables (PUT antiguo, piloto archivada a mano, o la fila dueña de una especial en borrador creada por `crearConClon`); inflan `totalTiendas` y apariciones, inertes para adjuntos | Baja | back · datos | 2026-12-02 · plan `2026-12-02-sip-08-adjuntos` | Abierta |
| DT-96 | Una versión especial promovida a piloto podía montarse en una tienda que no es su dueña | Media | back | 2026-12-02 · plan `2026-12-02-sip-08-adjuntos` | Cerrada (SIP-08, 2026-12-02) |
| DT-97 | `GET /versiones/:id/adjuntos` expone `blobContainer`, `blobPath`, `blobUrl` y `subidoPor` a la regla I | Baja | back | 2026-12-02 · plan `2026-12-02-sip-08-adjuntos` | Abierta |
| DT-98 | `promoverVersion`/`archivarVersion` validan el estado fuera de la transacción; doble promoción concurrente repite desmontaje y auditoría | Baja | back | 2026-12-02 · plan `2026-12-02-sip-08-adjuntos` | Abierta |
| DT-99 | Datos de prueba antiguos sin marca en OTB (fixtures de corridas previas a SIP-13); su limpieza manual debe borrar también sus filas `DatoPrueba` | Baja | datos | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-100 | Los repositorios leen la corrida de pruebas desde `contextoSolicitud`; si crecen las tablas marcables, considerar un puerto explícito | Baja | back | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-101 | Montar `/pruebas` en PROD depende solo de configuración; pendiente no empaquetar `pruebas.routes.js` en PROD | Baja | despliegue | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-102 | `migrar:dev-a-prod` copia a PROD los datos de prueba de DEV | Baja | scripts | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-103 | La limpieza puede borrar un producto de prueba curado por un usuario real (C18) | Baja | back | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-104 | `asegurarExistencia` verifica y luego inserta; dos requests concurrentes con el mismo SKU nuevo → 500 (preexistente) | Baja | back | 2026-12-02 · plan `2026-12-02-sip-13-datos-prueba` | Abierta |
| DT-105 | `tokenManager.obtenerAccessToken` no deduplica el exchange en vuelo: con caché fría, las 3 búsquedas de catálogo en paralelo hacen 3 exchanges por usuario | Baja | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-106 | CSP en Report-Only sin colector (`report-to`): las violaciones solo se ven en consola; pasar a bloqueante es un paso manual pendiente | Media | front · despliegue | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-107 | El pre-commit es opcional por clon (`core.hooksPath`); un clon sin activarlo empuja secretos a `origin` y el CI los ve tarde | Media | repo · CI | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-108 | `VITE_CAO_PORTAL_URL` no se configura en los workflows (decisión 2026-12-02): el botón para volver a CAO no aparece en DEV/PROD; revisar si el enlace al portal se necesita y, si sí, configurarla | Baja | front · despliegue | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-110 | La CSP depende de hosts de terceros (Stibo vía CATI, OpenAI, Google Fonts): un cambio de CDN rompe imágenes/voz con la CSP bloqueante; autohospedar las fuentes | Baja | front | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-111 | Sin limitador antes de `autenticacion`: cada JWT inválido distinto genera una llamada a `validar_token` de CAO (solo se cachean los válidos); con `trust proxy = 1` ya es viable un limitador por IP previo (normalizando `ip:puerto`) | Media | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-112 | `evidencias.controller.js:64` hace `stream.pipe(res)` sin escuchar `'error'` del stream de Blob: un corte de Azure a mitad de la descarga lanza una excepción no capturada y tumba el proceso. Usar `stream.pipeline` y registrar el error | Media | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-113 | Azure Blob sin timeout por intento (`retryOptions.tryTimeoutInMs`): subida o descarga de evidencias pueden colgarse hasta el corte de 230 s de App Service | Baja | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-114 | `mapearUsuario` completa `numeroEmpleado` y `nombre` con claims del JWT sin verificar cuando el 200 de CAO no trae `user`/`username`; exigir `user` cuando se confirme que siempre viene | Baja | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-115 | H3b — Token de sesión en cookie `HttpOnly` en vez de almacenamiento del navegador. Espera dominio propio bajo cemaco.com o backend enlazado de la SWA (plan Standard). Al migrar, el logout limpia la cookie y los cachés del back (SIP-02) | Media | front · back · infra | 2026-12-02 · plan `2026-12-02-hardening-back` | Parcial (2026-12-21, rama `seg/h3b-cookie-sesion`): código listo (cookie con id + JWT cifrado en `SesionNavegador`, migración 021; trabajos asíncronos en el extractor); falta SWA Standard + enlace, `SESION_LLAVE`, migración 021 y verificación en DEV; PROD con `SESION_TRANSPORTE=cookie`. Mejora posterior: llave en Key Vault |
| DT-116 | Sin `Permissions-Policy` (solo se necesita `microphone=(self)`); no tiene modo Report-Only: probar en móvil con `<input capture>` antes de aplicarla | Baja | front | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-117 | `.gitleaks.toml`/`.gitleaksignore` se leen del mismo commit escaneado: quien empuja puede debilitarlos en el mismo push (solo hay aviso); sin CODEOWNERS ni rama protegida en el fork personal; lo mismo vale para la acción `.github/actions/gitleaks/` y los workflows (el aviso ya los cubre, no los bloquea); resolver con H9 | Media | CI | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-118 | La base del escaneo (`GITLEAKS_BASE_SHA`) deja fuera el historial previo con la URL de n8n (no reescrito por decisión de David); si se rota o retira el webhook, documentarlo y considerar adelantar la base o escanear todo con huella | Baja | CI | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-119 | El JWT de CAO sigue en `localStorage` y la CSP es Report-Only: hasta pasar a bloqueante, un XSS lo lee sin barrera; encadenar DT-106 con H3b | Media | front | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Parcial (2026-12-21): el token sale de `localStorage` con H3b (DT-115); queda la CSP en Report-Only (DT-106) |
| DT-121 | H9 — CI/CD: OIDC separado por ambiente, `environment: produccion` con aprobación, acciones fijadas a SHA y `npm ci --omit=dev` en PROD (absorbe DT-09) | Media | CI | 2026-12-02 · plan `2026-12-02-hardening-back` | Parcial (2026-12-14, `ci.yml` + `publicar.yml`); falta la identidad por ambiente (DT-128) |
| DT-122 | H10 — Cuerpos grandes antes de autenticar: `express.json` (8/12/21 MB) parsea antes de `autenticacion` (absorbe DT-16; distinto de DT-111) | Media | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-123 | H11 — SAS de subida: solo permiso `c` (crear), vigencia corta y revisión de los primeros bytes del archivo subido | Media | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-124 | H12 — Concurrencia de cambios de estado de versión y archivar piloto sin reasignar sus tiendas (relacionada con DT-20 y DT-98) | Media | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-125 | H13 — Tope de SKUs en `importar-layout` y validación de `..` en los valores que se envían a CATI | Baja | back | 2026-12-02 · plan `2026-12-02-hardening-back` | Abierta |
| DT-126 | `gitleaks git` y el rechazo del marcador no escanean el diff propio de los commits de merge (`merge --no-ff`): un secreto introducido al resolver un conflicto y borrado en un commit posterior del mismo push solo lo vería `gitleaks dir .` si siguiera en el árbol; probar `--log-opts="-m ..."` en la calibración | Baja | CI | 2026-12-02 · plan `2026-12-02-hardening-front-ci` | Abierta |
| DT-127 | 29 errores previos de stylelint en el front (orden de selectores, `currentcolor`, `break-word`, tokens de `border-radius`); en el CI el paso de stylelint es informativo hasta corregirlos | Baja | front | 2026-12-14 · H9 | Abierta |
| DT-128 | Una identidad OIDC por ambiente (DEV y PROD) con rol mínimo solo sobre su App Service y Static Web App y credencial federada `environment:<ambiente>`; hoy se usa la identidad existente, con permiso sobre todo `RG-scraping` | Media | CI · infra | 2026-12-14 · H9 | Abierta (mesa de ayuda) |
| DT-129 | La lista de tokens revocados por `POST /auth/salir` vive en memoria de cada instancia: con varias instancias del App Service, el logout solo lo conoce la instancia que lo recibió (residual acotado por las 2 h de CAO) | Baja | back | 2026-12-14 · sección 6 | Abierta (aceptada mientras haya una instancia) |
| DT-130 | El timeout de 5 s hacia CAO (H5, `TIMEOUT_CAO_MS`) responde 503 cuando CAO tarda más; al cargar la app con un token guardado, el front trata cualquier error de `GET /auth/sesion` como no autenticado y muestra "Acceso restringido", así que una lentitud de CAO saca al usuario (3 timeouts en ~45 min en DEV el 2026-12-15) | Baja | back · front | 2026-12-15 · publicación de la cola de seguridad a DEV | Parcial (timeout subido a 15 s el 2026-12-15; falta que el front distinga 503 de 401 al cargar) |
| DT-131 | `CORS_ORIGIN=*` en App Settings de `planogramas-api-dev`: la API de DEV acepta cualquier origen en lugar de solo su Static Web App (la sesión va en `Authorization`, no en cookies, por eso el riesgo es bajo) | Baja | infra | 2026-12-15 · publicación de la cola de seguridad a DEV | Abierta (configuración) |
| DT-132 | Los trabajos asíncronos del agente extractor (H3b) viven en memoria de la instancia: con varias instancias, la consulta puede caer en otra y responder 404 (ARR Affinity del App Service lo evita; los trabajos duran ≤ 6 min). Si se escala: tabla o Blob para el estado | Baja | back | 2026-12-21 · H3b | Abierta (aceptada mientras haya una instancia) |

## Detalle

### DT-01 — Autorización por permisos y tiendas (Parcial)
**Permisos resueltos (2026-10-12, plan `2026-10-12-permisos-cao`)**: todos los endpoints validan la
regla de `Arquitectura/SEGURIDAD_PERMISOS.md` (guards A/I/C/PLA00X) y el front oculta lo no permitido.
**Falta el filtro por tienda** (DT-10): se cierra cuando CAO actualice las tiendas por usuario y los
repositorios las apliquen.

### DT-02 — Valores fuera de los tokens
312 colores hex, 37 `rgb()`, 62 radios y 32 sombras sueltos al activar las reglas. 92 de los hex son
`#fff` (equivale a `var(--white)`). Al tocar un archivo de la lista, migrarlo y quitarlo de la lista.

### DT-03 — `pageSize: NaN`
`domain/planograma/planograma.usecases.js` → `Math.max(1, parseInt('x'))` es `NaN`. Hoy no ocurre
porque el controller valida con Joi antes; corregir si el caso de uso se reutiliza sin ese controller.

### DT-04 — Escala tipográfica y de espaciado
Hay 8 tamaños de fuente distintos (de 9px a 15px, incluido 10.5px) y unos 674 `padding/gap/margin`
en px. Definir `--text-*` y `--space-*` en `tokens.css` y una regla de stylelint que los exija.
Propuesta a cargo del agente disenador-ux.

### DT-05 — Lint en CI
Corregir los 26 errores (15 se arreglan con `--fix`) y agregar `npm run lint` a los workflows del front.

### DT-10 — Sin filtro por tienda del usuario
Cualquier usuario con PLA009/PLA010 consulta implementación y productos de cualquier `tiendaId` y
elige cualquier tienda en el chip. Depende de que CAO actualice `tiendas` por usuario (ya llega en
la sesión). Al resolverlo, DT-01 se cierra. El Consolidado Tiendas (`/consolidado/*`, módulo 21) muestra todas las
tiendas porque es solo de analista (regla A); no abrirlo a implementadores sin intersecar `cargarBase({ tiendaIds })`
con `req.usuario.tiendas`.

### DT-10 / DT-12 — estado tras SIP-05/06/07 (2026-12-02)
El filtro por tienda está implementado (`FILTRO_TIENDA=observar|bloquear`, tabla `AccesoFueraDeTienda`). Pasan a **Parcial** y se cierran cuando PROD esté en `bloquear`. DT-12 conserva el borrado físico sin auditoría.

### DT-87 a DT-93 — Filtro por tienda (SIP-05/06/07)
- **DT-87**: el caché envía deltas cada 5 min; lo pendiente en memoria se pierde al reiniciar o escalar.
- **DT-88**: la tienda elegida vive en `localStorage` del navegador.
- **DT-90**: sin purga automática; limpieza manual con `DELETE FROM AccesoFueraDeTienda WHERE fecha < @corte` (parametrizado).
- **DT-91**: restringir los parámetros de analista de `GET /tiendas` para regla I.
- **DT-92**: exigir tienda activa en `GET /tiendas/:id/planogramas`.
- **DT-93**: agregar `error` a los demás hooks de listado.
- DT-89 cerrada por SIP-08 (2026-12-02): adjuntos con regla I + versión piloto/publicada + filtro por tienda; ya no bloquea pasar PROD a `bloquear`.

### DT-94 a DT-98 — SIP-08
- **DT-94**: agregar versión/adjunto al evento de `AccesoFueraDeTienda`.
- **DT-95**: limpiar filas `VersionTienda` de versiones no montables. Excepción documentada: `crearConClon` escribe la fila dueña de una especial aunque nazca en borrador.
- **DT-97**: proyectar solo los campos necesarios para la regla I en el listado de adjuntos (revisar `ArchivosVersionModal`).
- **DT-98**: revalidar el estado dentro de la transacción de promover/archivar (misma familia que DT-20).

### DT-99 a DT-104 — Datos de prueba (SIP-13)
- **DT-99**: limpiar a mano los fixtures antiguos de OTB y sus filas `DatoPrueba` si las hubiera.
- **DT-100**: puerto explícito para la corrida si crecen las tablas marcables.
- **DT-101**: no empaquetar `pruebas.routes.js` en el artefacto de PROD.
- **DT-102**: excluir los datos de prueba en `migrar:dev-a-prod`.
- **DT-103**: no borrar productos curados por un usuario real (C18 del plan).
- **DT-104**: carrera de `asegurarExistencia`.

### DT-11 — Acciones con la regla transitoria A
(SIP-13: `/pruebas/*` sigue con la regla A transitoria, sin permiso propio en CAO.) Solicitar a IT CAO permisos para: archivar planograma; promover, archivar y guardar (cambio de
estado) de versión; gestionar adjuntos; gestionar accesorios; editar dimensiones de producto; agente
extractor (foto/PDF/IA, incluido `/vision`, que nace con la regla A); voz; Consolidado Tiendas (+3 rutas `/consolidado/*`; la descarga usa el mismo permiso que la
vista, decisión D1 revisable del plan `2026-10-15-consolidado-tiendas`). Mientras tanto un perfil con un subconjunto de PLA001–PLA008 queda
fuera de todas las vistas de analista, y cualquier perfil con los 8 puede archivar/promover. Al
llegar los códigos: reemplazar A en la ruta, en `matrizPermisos.test.js`, en `puede(...)` del front y
en `SEGURIDAD_PERMISOS.md`. **Condición de cierre**: al reemplazar A, la prueba de rutas debe comparar
la regla de cada ruta contra una tabla declarativa (hoy los `PLA00X` por ruta quedan tapados por A y
la prueba no detectaría que se quite uno; hallazgo M-03 de `05_revision_seguridad.md`).

### DT-12 — Evidencias de cualquier tienda
Sin filtro por tienda, un implementador lista y descarga evidencias de otra tienda (IDs secuenciales
en `/evidencias/:id/descargar`), sube evidencias a otra tienda (contamina su avance) y borra las que
él mismo subió en cualquier tienda (el dominio limita el borrado al autor). El borrado es físico, sin
auditoría. Además, desde 2026-10-16 la lista de evidencias de otra tienda expone el nombre y el número de
empleado de quien las subió (`subido_por`, `subido_por_nombre`); se aceptó (herramienta interna, usuarios CAO
autenticados). Se resuelve con DT-10 y, si se requiere trazabilidad, con borrado lógico.

### DT-13 — Nombre provisional del perfil de tienda
IT CAO está validando el nombre (en la matriz original aparece `TIENDAS-EST`; hoy `TIENDA-EST`). Vive
solo en `PERFILES.TIENDA` de `back/src/domain/compartido/permisos.js` y en la doc; no afecta reglas.
Actualizar cuando el usuario confirme.

### DT-14 — Revocación de permisos con retraso
TTL de 2 min del caché por token en `caoAuthClient`; el keepalive no refresca permisos. Aceptado.

### DT-15 — Timeout de `fetch` a CAO (Resuelta 2026-12-03)
Resuelta con el plan `2026-12-02-hardening-back`: timeouts con `AbortSignal.timeout` (5 s) y la causa en `cause`, no en `details`. Texto original:
`caoAuthClient.js`: expone nombres de host internos en `details` del 503 y un CAO colgado deja
colgado el request. Preexistente.

### DT-16 — Parseo de body antes de autenticar
`app.js`: `express.json` (8 MB / 12 MB de `/vision` / 21 MB) corre antes de la autenticación; un cliente sin token fuerza
el parseo de cuerpos grandes. Preexistente.

### DT-17 — Errores de lectura se ven como lista vacía
Las consultas de lectura que fallan (p. ej. 403 o 500) se muestran como lista vacía sin mensaje:
ninguna página usa `isError` de React Query. Comprobado en navegador: Accesorios con 403 muestra
"0 accesorios que coinciden". Incumple el estado "Error" de `DISENO_SISTEMA.md` §4. Corregir con un
estado de error por página o un componente común.

### DT-18 — `AppTopbar` desborda a 1024 px
A 1024 px de ancho el `AppTopbar` del analista desborda ~74 px y aparece scroll horizontal en la
página (`scrollWidth` 1098 vs 1024). Ajustar el layout (agrupar o compactar la navegación).

### DT-19 — Postman: 403 con usuario de tienda
La sub-carpeta de 403 con `TOKEN_CAO_TIENDA` se omitió porque no existe usuario de tienda (el caso
lo cubren los stubs de `back/test/http/matrizPermisos.test.js`). Agregarla a la carpeta `auth` de la
colección cuando exista el usuario.

### DT-20 — Importación concurrente
`importarProductos` lee el estado de la versión y `skusDeVersion` fuera de la transacción: dos importaciones
simultáneas del mismo archivo pueden duplicar SKUs. El botón deshabilitado en vuelo lo mitiga. Mover ambas
lecturas dentro de la transacción.

### DT-21 — `mensajeDeError` y `details`
El toast global ignora `details` de los 400. Solo `ImportarExcelProductosModal` lo resuelve por su cuenta.

### DT-22 — Campos legado de importar-productos
`accesorio_codigo`/`tamano_accesorio_pulgadas` se aceptan solo si `accesorios` viene vacío. Retirarlos
cuando el front nuevo esté publicado en DEV y PROD.

### DT-23 — Resolución de accesorios sin consulta en lote
Una consulta `buscarPorCodigo` por código (tope de 200). Agregar `buscarPorCodigos`.

### DT-24 — Índice en `PosicionAccesorio.posicion_id` (Resuelta)
Sin índice; se nota al leer accesorios de muchas posiciones. **Resuelta (2026-10-16, plan `2026-10-15-consolidado-tiendas`)**: la migración
`017_indices_consolidado.js` crea `IX_PosicionAccesorio_posicion` y, además, `IX_Gondola_version`, `IX_Nivel_gondola`,
`IX_Posicion_nivel` e `IX_VersionTienda_tienda`. Aplicada en DEV (`OTB`) y en PROD (`db-planogramas`)
el 2026-10-16 (ver DT-54).

### DT-25 — Sin auditoría de la importación
`importarProductos` no registra quién importó ni cuándo.

### DT-26 — Caso de uso de la importación
La importación del Excel de productos no tiene caso de uso en `CASOS_DE_USO.md`. Al escribirlo, notar que
la elección del bloque TG/TM/TE vive solo en el front: el back no valida que los productos vengan del bloque
de la versión (plan `2026-10-15-importar-excel-bloque-tamano`).

### DT-27 — Extractores sin ganchos de exhibición
El PDF imprime `54E` y los extractores (PDF e imagen numerada) solo devuelven enteros; el espacio se lee como
54 o el producto `54E` no cruza con "Por ubicar" y se arrastra a mano. Requiere un plan aparte.

**Resuelta 2026-10-15** (plan `2026-10-15-ganchos-exhibicion-pdf`): el extractor de PDF pide los ganchos como
texto y los normaliza con `normalizarGancho` (`ganchosDelEspacio`); `importar-layout` con `usar_por_ubicar` cruza
`54E` con `54E`. El extractor de imagen numerada pasa a DT-39.

### DT-28 — `Gancho` como forma mixta
`number | string` (`54` normal, `"54E"` exhibición). Si aparecen otras variantes, migrar a `{ numero, tipo }`
con migración de datos.

### DT-29 — Reglas duplicadas back/front
Ganchos (`back/src/domain/compartido/gancho.js` ↔ `front/src/domain/ganchos/gancho.ts`) y código de accesorio
(`normalizarCodigo` ↔ `normalizarCodigoAccesorio`). Se mantienen con las mismas pruebas en ambos lados.

### DT-30 — Unicidad de ganchos entre posiciones
Dos posiciones de la misma versión pueden guardar el mismo `54`/`54E`; solo los chips del front lo impiden.
Un cliente directo de `importar-layout` puede mandar el mismo gancho en dos espacios: el extractor de PDF solo lo
advierte, y `cruzarConPorUbicar` **no** lo evita (`usados` solo limpia "Por ubicar"), así que llena ambos espacios
con el mismo producto (prueba en `back/test/domain/importacion.test.js`, también con ganchos enteros).

### DT-31 — Carrera accesorio eliminado
Si un accesorio se elimina entre la verificación del catálogo y el `insert`, la FK falla: rollback y `500`.
Si ocurre en la práctica, mapear el error de FK a `409`.

### DT-32 — Componentes del lienzo sin montar
`GondolaFrameLienzo`, `NivelFilaLienzo` y `PosicionLienzo` no los monta ninguna página. Revisar si son
código muerto; si se eliminan, mover los tipos compartidos de `GondolaFrameLienzo`.

### DT-33 — Gancho `54. 5` en el Excel
`ganchosCelda` rechaza decimales con `/\d\.\d/`; con espacio tras el punto se parte en `[54, 5]`. Usar
`/\d\s*\.\s*\d/`.

### DT-34 — Reglas de ganchos distintas entre chips, drawer y Excel
`leerGancho('54 e')` en los chips da error, mientras `leerListaGanchos` (drawer) y `ganchosCelda` (Excel) unen
`54 E`; además la regla de unión difiere (lookahead). Compartir un helper en `domain/ganchos/gancho.ts`.

### DT-35 — Ganchos `E` recortados en facings angostos
`.gondola-escala__facing` tiene `overflow: hidden`; `54E, 55E, 56E` se corta (el `title` lista todos).
Mostrar `+nE` o un solo span por facing.

### DT-36 — Topes de ganchos y facings implícitos en el front
`interpretarHojaProductos` no bloquea más de 100 ganchos ni facings implícitos > 100; el back responde 400 con
el mensaje de Joi sin la fila. Registrar un `ErrorLectura` en la columna de gancho o Facings.

### DT-37 — Enteros de importación sin máximo
Un valor como `Cantidad_x_facing = 3000000000` pasa el front y Joi y el `insert` falla por desbordar `INT`
(rollback, `500` sin fila ni columna). Poner un máximo razonable en `importacion.schemas.js` y en `enteroCelda`.

### DT-38 — `0` explícito convertido en silencio
`unidades || 1`, `apilable || 1`, `capacidad || null` en el lector del Excel contradicen "el front no convierte
inválidos". Que `0` sea `ErrorLectura` ("debe ser al menos 1") y dejar `?? 1`/`?? null` solo para vacíos.

### DT-39 — Imagen numerada sin ganchos de exhibición
El extractor de imagen numerada (`extractorImagenNumerada.js`, schema `integer[]`) descarta los ganchos `54E`. Hoy
solo afecta el texto que se manda al chat del Agente Extractor (no se persisten ganchos). Atender si ese flujo llega
a guardar `Posicion.ganchos`: reutilizar `ganchosDelEspacio` del extractor de PDF.

### DT-40 — `datos_vision` sin tope ni validación
`datos_vision` en `importar-layout` (`importacion.schemas.js`, `Joi.object().unknown(true)`) no tiene tope de tamaño,
y `ganchos_pdf`/`moduleId` no se validan. Validar `ganchos_pdf` con `schemaGanchos` y limitar el tamaño del objeto
cuando se toque ese esquema.

### DT-41 — Color literal en `TIPO_TIENDA_META.EXPRESS`
`front/src/constants/tiendas.ts` usa `#7a5900` para el texto de Express en vez de un token semántico. Ahora
también se ve en el Badge del bloque del modal de importación. Moverlo a un token de `tokens.css`.

### DT-42 — Columna común sin sufijo en archivos de tres bloques
Para mantener los archivos antiguos, una columna sin sufijo vale para cualquier tipo. Si un archivo de tres
bloques trae un campo sin sufijo (`Facings` en vez de `Facings_TM`), una versión TM/TE lo importa sin aviso.
Si aparece, avisar cuando el archivo tiene bloques y el campo del bloque falta pero existe el común.

### DT-43 — Columnas del consolidado duplicadas
La lista blanca vive en `back/src/domain/consolidado/columnas.js` (encabezados y celdas del Excel) y su espejo en
`front/src/domain/consolidado/columnasConsolidado.ts` (tabla). Las pruebas de cada lado comparan el mismo literal de
24 claves (como DT-29). Al agregar una columna, tocar ambos lados y ambas pruebas.

### DT-44 — Una versión por planograma por tienda
La regla la aplican `asignaciones` y `promover`; la BD no tiene una restricción única que la garantice. El
consolidado la da por cierta para el conteo `planogramasEnTienda`.

### DT-45 — Consolidado sin caché
Cada listado y cada descarga recargan toda la base (7 consultas) y recalculan la tubería. Con DEV (~3 200 filas) es
suficiente; en PROD se esperan 10⁵–3·10⁵ filas expandidas. Medir el p95 con los logs `[consolidado] listado ms=…`
y, si supera 2 s, agregar una caché de la base de ~60 s.

### DT-46 — `validarConJoi` con `stripUnknown`
`application/compartido/validacion.js` → `validarConJoi` descarta en silencio los parámetros desconocidos. El
consolidado usa `validarQueryEstricta` (sin `stripUnknown`); los módulos 16 y 17 siguen con el comportamiento laxo.
Migrarlos a la validación estricta (cuidar que el front no mande parámetros de más).

### DT-47 — Limitadores por IP detrás del proxy (Resuelta 2026-12-03)
Resuelta con el plan `2026-12-02-hardening-back`: `trust proxy = 1` y `vozLimiter` por usuario. Texto original:
`vozLimiter` (`middlewares/rateLimit.js`) usa la IP y la app no configura `trust proxy`: en App Service todos los
usuarios comparten la IP del proxy y el cupo. Los limitadores del consolidado ya son por `numeroEmpleado`
(`crearLimiterPorUsuario`); usar lo mismo en `/voz`.

### DT-48 — Exportación síncrona
`write-excel-file` genera el libro en el event loop; con el tope de 100 000 filas puede bloquear varios segundos.
Mitigado con el tope (`422`), el semáforo de 1 (`503 EXPORTACION_EN_CURSO`) y `exportacionLimiter` (5/min). Si el
uso crece: worker thread o descarga asíncrona. Ver también DT-53.

### DT-49 — `ui/Modal` sin manejo de foco
El modal base no cierra con Escape, no pone el foco inicial, no atrapa el foco ni lo devuelve al disparador. Afecta
a todos los modales (incluidos los del consolidado). Resolverlo en `components/ui/Modal/`.

### DT-50 — Colores literales en componentes compartidos
Literales en `Modal.css`, `SeleccionMultipleModal.css`, `BotonSeleccionMultiple.css`, `SeleccionVersionesModal.css`
(`#f7f8fe`, `0 0 0 3px`, `6px`), `ProductosVersiones.css`, `ProductosFiltros.css` (incl. `999px`),
`constants/tiendas.ts` y `ESTADO_VERSION_IMPLEMENTACION_META`. Faltan tokens como `--danger-bg-hover` o
`--row-sub-bg` (propuesta del agente disenador-ux). Complementa DT-02.

### DT-51 — Vista Productos oculta sin retirar
El usuario pidió ocultar Productos del menú del analista sin eliminarla (2026-10-16). Solo se quitó la entrada
de `front/src/constants/navegacion.ts`; la ruta `/productos` (`router/routes.tsx`), `ProductosListado`, los
endpoints `GET /catalog/productos` y `GET /catalog/productos/{sku}/planogramas` y sus pruebas siguen activos y se
llega por URL directa. Decidir si vuelve al menú (p. ej. dentro de Mantenimiento) o se retira con su código; al
retirarla, cuidar lo compartido con el consolidado (`CadenaJerarquia`, `PanelColumnas`, `preferenciasColumnas`).

### DT-52 — Productos por versión y por tienda: tabla duplicada
Por decisión del usuario (2026-10-16) las dos vistas se agrupan solo en el menú (grupo "Productos": "Por versión"
y "Por tienda") y siguen siendo páginas separadas, por su granularidad y carga distintas. Comparten
`PanelColumnas`, `preferenciasColumnas` y `SeleccionVersionesModal`, pero la tabla está duplicada
(`ProductosVersiones` y `ConsolidadoTable`: celdas, cabeceras y columnas fijas). Extraer una tabla común. La ruta de
Por tienda se dejó en `/mantenimiento/consolidado-tiendas` para no romper enlaces; si se mueve a
`/productos/por-tienda`, dejar una redirección (y resolver antes DT-51, que usa `/productos`).

### DT-53 — Consolidado: base fuera del semáforo y `/filtros` sin limitador
`exportarConsolidado` (`domain/consolidado/consolidado.usecases.js`) carga la base, arma los grupos y filtra antes de
`semaforo.intentarTomar()`: N exportaciones simultáneas hacen N veces las 7 consultas y cargan N copias de la base, y
solo la generación del libro queda en serie (el semáforo protege el event loop, no la BD ni la memoria). Tomar el
semáforo al inicio y envolver todo (base, `422` y libro) en el `try/finally`, con una prueba de que un `422` lo
libera. Además `GET /consolidado/tiendas/filtros` (4 consultas, dos `COUNT(DISTINCT sku)` sobre todas las posiciones
montables) no tiene limitador: montar `consolidadoLimiter` (o una instancia propia). Relacionada con DT-48.

### DT-54 — `down` de la 017 y chequeo por nombre
El `up` se salta un índice que ya existe por nombre (`IF NOT EXISTS`), pero el `down` hace `DROP INDEX IF EXISTS`
igual: si en PROD existía, p. ej., `IX_Posicion_nivel` creado a mano, un rollback lo elimina. Un índice equivalente con
otro nombre quedaría duplicado. La 017 ya se aplicó en PROD (2026-10-16); antes de un rollback, revisar `sys.indexes` de `Gondola`, `Nivel`,
`Posicion`, `PosicionAccesorio` y `VersionTienda` por columna y anotarlo en la migración.

### DT-55 — Fallo compartido en la deduplicación de CATI
`catiClient.listarSkusPorJerarquia` comparte la promesa en vuelo por clave: si la primera llamada en frío falla
(timeout de 30 s), todas las que esperaban la misma clave reciben el mismo `503`. Aceptado. El token de CATI es por usuario (exchange del JWT de CAO): la promesa en vuelo comparte el resultado obtenido con el token del primer usuario. El catálogo no depende del usuario, así que no hay fuga de datos, pero un 401/403 de CATI para ese usuario se propaga como 503 a los demás que esperaban la misma clave.

### DT-56 — Orden de capas del consolidado sin prueba
`test/http/consolidadoRutas.test.js` solo comprueba que listar y exportar tengan 3 capas (`length`); si el limitador
quedara antes de `validarQuery`, la prueba pasaría y los `400` volverían a gastar cupo. `rateLimitUsuario.test.js`
usa un validador simulado, no `validarQuery`. Verificar el orden comparando `route.stack.map((l) => l.handle)` con los
middlewares importados, y agregar las 3 rutas `/consolidado/*` a `matrizPermisos.test.js` (hoy la regla A la cubren
`consolidadoRutas.test.js` y `rutasProtegidas.test.js`).

### DT-57 — Texto de ganchos de exhibición en el consolidado
`textoGancho` del back (`domain/compartido/gancho.js`) rellena solo los números (`5` → `05`) y deja `"5E"` tal cual;
el front del consolidado repite esa regla en `textoGanchoConsolidado` (`domain/consolidado/columnasConsolidado.ts`) en
vez de usar `textoGancho` de `domain/ganchos/gancho.ts`, que muestra `05E` (lienzo, Por planograma). Unificar: en el
front usar `textoGancho`; en el back rellenar también la exhibición y agregar `'5E' → '05E'` a `gancho.test.js`.
Relacionada con DT-29.

### DT-58 — Consolidado: peticiones y conteos desfasados
- Búsqueda (`ConsolidadoTiendas.tsx`): `cambiarFiltros({ busqueda })` vuelve a la página 1 en el momento, pero la
  búsqueda espera 300 ms; desde la página 3 se pide la página 1 con la búsqueda anterior y luego la buena (las dos
  gastan cupo de 60/min). Reiniciar la página cuando cambia el valor ya retrasado.
- "Descargar" solo depende de `!resumen`: si se abre el modal mientras recarga, `Filas estimadas` y la validación del
  máximo usan el resumen anterior (el `422` del servidor sigue protegiendo). Usar `disabled={!resumen || cargando}`.

### DT-59 — Consolidado: estados de error y carga incompletos
- `detalleErrorListado` (`domain/consolidado/filtrosConsolidado.ts`) muestra un `429` como "Revisa tu conexión…";
  mostrar un texto de espera y agregar el caso a `filtrosConsolidado.test.ts`.
- `.consolidado-filtros__selector` no tiene estilo `:disabled` (mantiene cursor y hover mientras carga o tras el error
  de `/filtros`); copiar el patrón de `BotonSeleccionMultiple.css`.
- Mientras llega `/filtros` (o si falla), los chips de tiendas muestran ids (`7`, `12`) y no hay indicio de carga más
  allá de los disparadores deshabilitados: `aria-busy` en la barra o "Cargando…" en los disparadores.

### DT-60 — Chevron y badge repetidos en grupos duplicados
`ConsolidadoTable.tsx`: un grupo con 3 planogramas pinta 3 chevrons (mismo `aria-controls` y misma acción) y 3 badges
`3 planogramas`. Dibujarlos solo en la primera fila principal del grupo.

### DT-61 — Limpieza del consolidado
- `useConRetardo` es un hook genérico definido en `pages/ConsolidadoTiendas/ConsolidadoTiendas.tsx`: moverlo a
  `front/src/hooks/`.
- `CadenaJerarquia.tsx` exporta `NIVELES_JERARQUIA` junto al componente (aviso `react(only-export-components)`):
  moverlo a `front/src/constants/productos.ts`.
- `normalizarTexto` (`back/src/domain/consolidado/consolidado.entity.js`) usa un rango de diacríticos con caracteres
  combinantes literales, invisibles en el editor: escribirlo con escapes `\u0300-\u036f`.

### DT-62 — Filas antiguas sin autor atribuible
`EvidenciaImplementacion.subido_por` y `Adjunto.subido_por` tienen filas heredadas con valores no numéricos
(nombre completo, `sistema`, fixtures de pruebas). No se pueden atribuir a un empleado y, en evidencias, como
`puedeEliminar` compara por número, nadie puede quitarlas. La UI las muestra tal cual. Decidir con el negocio si
se limpian o se asignan a un responsable.

### DT-63 — `mapAdjunto` expone datos del blob
`back/src/infrastructure/repositories/adjunto.repository.js`: las respuestas incluyen `blobContainer`, `blobPath` y
`blobUrl` (sin SAS, sin uso en el front). Quitarlos de las respuestas y de los contratos de `13_adjuntos`.

### DT-64 — Blob huérfano si falla la BD en adjuntos
`agregarAdjunto` y `reemplazarAdjunto` (`adjunto.usecases.js`) no borran el blob nuevo si falla `crear` o
`actualizarArchivo`. Evidencias sí lo hace. Aplicar el mismo patrón.

### DT-65 — Respaldo innecesario de `usuarioActual`
`usuarioActual(req)` cae a `usuario`, `id` o `'sistema'` aunque el middleware `validar_token` garantiza
`numeroEmpleado`. Quitar los respaldos (el autor de cargas ya no los usa: `normalizarAutor` rechaza `'sistema'`).

### DT-66 — Casos de uso del módulo 17 sin documentar
`CASOS_DE_USO.md` no tiene los casos de uso de evidencias; los contratos de `17_evidencias` citan CU-07-03 (que no
existe). Redactarlos (listar, subir, descargar, eliminar) y alinear los contratos.

### DT-67 — Nombre del autor desde claims del JWT
Si CAO no manda `username`, `usuarioAuditoria` toma el nombre de los claims del JWT o cae al número (en ese caso
`normalizarAutor` guarda `NULL`). Confirmar con IT CAO qué campo es el nombre oficial y fijar un solo origen.

### DT-68 — Menores de la revisión de calidad (autor de la carga)
Referencias a `05_revision_calidad.md` del plan `2026-10-16-evidencia-usuario-carga`:
- **M-01**: `adjunto.test.js` no prueba `nombre: null` en `agregar` ni C-01 (autor de `datos` ignorado) en `reemplazar`.
- **M-02**: `MontajeTiendaModal` calcula `formatearAutor` dos veces por foto; guardar `autor` en `FotoMontaje`.
- **M-03**: en `UsarAdjuntos` el `title` del detalle tapa el aviso "Supera el máximo": `title={excede ? undefined : detalle}`.
- **M-05**: `tipoTitulo` no capitaliza tras guion ni apóstrofo (`María-josé`, `O'neill`).
- **M-06**: `VersionResumenModal.tsx` (líneas 205-215) con la indentación anterior al cambio.

### DT-69 — Retirar el script de migración DEV → PROD
`back/scripts/migracion-dev-prod/` se escribió para la carga inicial de PROD (2026-10-16). Vive en `back/`, así que el
workflow lo despliega al App Service PROD aunque nunca se ejecute ahí. Cuando PROD esté estable, borrar la carpeta, sus
pruebas, el script `migrar:dev-a-prod` de `package.json` y el apartado de `DESPLIEGUE_AZURE.md`.

### DT-70 — Menores de la revisión del script de migración
Detalle en `05_revision_calidad.md` (M-1 a M-4 y M-7) y `05_revision_seguridad.md` (M-02 y siguientes) del plan
`2026-10-16-migracion-datos-dev-prod`. Ninguno afecta los datos copiados; se resuelven juntos con DT-69 al retirar el script.

### DT-71 — Caché de CATI sin tope
`back/src/infrastructure/cati/catiClient.js` guarda las respuestas en un `Map` sin tamaño máximo ni limpieza de entradas
vencidas. Con el filtro de jerarquía de Productos por planograma el riesgo es bajo (solo se consultan códigos que existen
en los catálogos), pero conviene un LRU con tope.

### DT-72 — `ganchosPorPosicion` en serie
El listado Por versión (`GET /implementacion/productos`) carga cada versión con `skuRepo.cargarVersion` en serie (hasta 50).
Migrar a `cargarBaseVersiones` + `recorrerVersion`, que ya usa la exportación.

### DT-73 — `accesoriosDePosiciones` con muchos ids
`accesoriosDePosiciones(posicionIds)` envía ids de posición como parámetros; con muchas versiones puede acercarse al límite
de 2 100 parámetros de SQL Server. Filtrar por versión (subconsulta o `whereIn` de versiones) como hace `baseVersiones.js`.

### DT-74 — Área y Departamento por SKU desde el dato registrado
La hoja `Lista` toma Área y Departamento de `Producto.categoria_nivel1/2` (copiados de CATI al registrar el SKU, decisión D6)
para no consultar CATI por SKU. Si CATI reclasifica un producto, el archivo puede diferir del filtro en vivo. Resolver con
una sincronización periódica de categorías o consultando CATI por lote.

### DT-75 — Importador de categorías con SKU repetido de estados distintos
El Pivote de Productos por planograma puede traer un SKU en varias filas (publicado y piloto del mismo planograma). Al
reimportarlo gana la primera fila y las demás se reportan como repetidas, pero el importador no avisa que son estados
distintos. Agregar el aviso.

### DT-76 — Código del 413
El error de `express.json` (cuerpo mayor a 512 kb en la exportación) no trae `code`, así que `errorHandler` responde
`{ error: { code: 'ERROR' } }`. Definir `PAYLOAD_TOO_LARGE` para todo el API.

### DT-77 — Literal de encabezados del Pivote duplicado
Los encabezados del Pivote viven en `back/src/domain/implementacion/columnasExportacion.js` y en
`front/src/domain/implementacion/descargaPorVersion.ts`; cada lado se prueba por separado y nada falla si uno cambia. Agregar
una prueba cruzada o un fixture compartido.

### DT-78 — Postman sin 422 `PIVOTE_NO_APLICABLE`
El Setup de la carpeta `16 - Implementación` solo tiene una versión GRANDE y una MEDIANA del mismo planograma. Falta crear dos
versiones del mismo planograma, tipo y estado para cubrir el 422 (hoy cubierto por pruebas de dominio y HTTP).

### DT-79 — Filtro de jerarquía CATI oculto
Por pedido del usuario (ronda 3), `front/src/pages/ProductosPorVersion/ProductosPorVersion.tsx` define
`MOSTRAR_FILTRO_JERARQUIA = false` y no renderiza `CadenaJerarquia`; el listado y la descarga no envían `area`/`departamento`.
El soporte sigue completo en back (validación, CATI, 503) y front (servicio, hooks, `CadenaJerarquia.niveles`). Decidir:
reactivar (cambiar la constante) o eliminar el código muerto (constante, estado y textos de jerarquía en la página,
`area`/`departamento` del listado y de la exportación; las columnas Área/Departamento de la Lista se mantienen).

### DT-80 — Vista extendida sin resumen compacto de filtros
En Productos por planograma la barra de filtros se oculta en vista extendida; el Consolidado muestra `ResumenFiltrosCompacto`
con chips. Replicarlo en `ProductosVersiones` cuando se use `filtrosExtra`.

### DT-81 a DT-86 — Extractor visual (SIP-09)
- **DT-81**: `rateLimit.js` guarda los contadores en memoria; con escalado a varias instancias el cupo es por instancia.
- **DT-82**: los modales deshabilitan el botón mientras analizan y el limitador de 10 cada 5 min acota el costo; no hay tope de simultáneas por usuario.
- **DT-83**: al cerrar el modal no se cancela la llamada a n8n; el análisis ya pagado se pierde.
- **DT-84**: `caoAuthClient` y `catiClient` no aplican un timeout uniforme (parte restante de H5). Resuelta (2026-12-03, plan `2026-12-02-hardening-back`): `AbortSignal.timeout` en CAO (5 s), exchange (5 s) y `solicitar` de CATI (10 s por defecto).
- **DT-85**: documentar en `ENDPOINTS.md` y `Contratos/22_agente_extractor/` los otros endpoints del agente extractor.
- **DT-86**: decisión de David (2026-12-01): las variables de n8n se cargaron como App Settings en DEV; luego se pasarán a Key Vault (referencias desde App Settings, identidad administrada del App Service). Lo coordina infraestructura.

### DT-105, DT-111 a DT-115 y DT-121 a DT-125 — Hardening back (H4/H5/H7) y backlog de la auditoría
Origen: plan `2026-12-02-hardening-back`. H3b y H9–H13 vienen de `DECISIONES-FASE9.md` §«Hardening aprobado (2026-11-30)» (auditoría en `00-SEGURIDAD`). DT-116 a DT-120 están reservadas para `seg/hardening-front-ci`.
- **DT-105**: deduplicar el exchange en vuelo por token CAO en `tokenManager.obtenerAccessToken`.
- **DT-111**: limitador por IP (normalizando `ip:puerto`) antes de `autenticacion`; distinto de DT-122.
- **DT-112**: `stream.pipeline(stream, res, cb)` en `evidencias.controller.js` y registrar el error del stream.
- **DT-113**: `retryOptions.tryTimeoutInMs` en `BlobServiceClient`.
- **DT-114**: exigir `user` en la respuesta de CAO (un JSON válido sin `user` aún toma la identidad del token).
- **DT-115 (H3b)**: cookie `HttpOnly` para el token; depende de dominio propio o backend enlazado de la SWA. Implementado el 2026-12-21 con backend enlazado (ver `CAO.md` §Sesión en cookie y `DESPLIEGUE_AZURE.md` §Sesión en cookie); queda la puesta en marcha en Azure.
- **DT-121 (H9)**: endurecer el CI/CD (OIDC por ambiente, aprobación de PROD, acciones fijadas a SHA, `--omit=dev` en PROD). Absorbe DT-09.
- **DT-122 (H10)**: autenticar antes de parsear cuerpos grandes. Absorbe DT-16.
- **DT-123 (H11)**: SAS de subida con solo `c`, vigencia corta y revisión de los primeros bytes.
- **DT-124 (H12)**: transacción/revalidación en cambios de estado de versión y reasignar tiendas al archivar un piloto (ver DT-20 y DT-98).
- **DT-125 (H13)**: tope de SKUs en `importar-layout` y rechazo de `..` en valores enviados a CATI.

### DT-106 a DT-110, DT-116 a DT-119 y DT-126 — Hardening front y CI (H2, H3a, H8)

Origen: plan `2026-12-02-hardening-front-ci`. **DT-109 no se asignó**: el `window.opener = null` de
`abrirAdjunto` (C-09) se resolvió en el mismo plan.

- **DT-106**: agregar `report-to`/colector a la CSP y, tras recorrer DEV sin violaciones, renombrar la clave a `Content-Security-Policy` (paso documentado en `DESPLIEGUE_AZURE.md`).
- **DT-107**: el hook solo vive si cada clon corre `git config core.hooksPath .githooks`; el CI (`ci.yml`, y `publicar.yml` en `develop`/`main`) es la red de seguridad.
- **DT-108**: `VITE_CAO_PORTAL_URL` no se configura; decidir si el enlace al portal de CAO hace falta.
- **DT-110**: autohospedar las fuentes de Google; el resto de hosts (Stibo vía CATI, OpenAI) depende de terceros.
- **DT-116**: `Permissions-Policy: microphone=(self)` y `camera`, `geolocation`, `payment`, `usb` en `()`, tras probar la captura en móvil.
- **DT-117**: la configuración de gitleaks viaja en el mismo commit que se escanea; resolverlo con CODEOWNERS/rama protegida en el repo de organización (H9).
- **DT-118**: el historial anterior a `GITLEAKS_BASE_SHA` (URL de n8n) no se escanea; documentarlo si se rota el webhook.
- **DT-119**: encadenar el paso a CSP bloqueante (DT-106) con la cookie `HttpOnly` (DT-115).
- **DT-126**: `gitleaks git` y el rechazo del marcador no ven el diff propio de los merges; evaluar `--log-opts="-m ..."` en la calibración (el rechazo del marcador ya usa `--diff-merges=first-parent`).

### DT-121 (parcial), DT-127 y DT-128 — CI/CD con el esquema de Scraping (H9)

Origen: decisión de David del 2026-12-14 (H9 pasa del backlog a la remediación). Detalle en `DESPLIEGUE_AZURE.md`, "CI/CD (H9)".

- **Hecho (rama `seg/h9-cicd`)**: `ci.yml` bloqueante (gitleaks, back, front) y `publicar.yml` por ambiente
  (develop → DEV, main → PROD con aprobación), paquete del API sin devDependencies, pruebas ni scripts, bundle del
  front verificado, acciones fijadas por SHA, runner y Node fijos. Reemplaza los cuatro workflows anteriores y
  `secretos-gitleaks.yml`. Para que `npm audit` pase: `joi` 18.3.2 y transitivas del back (`npm audit fix`),
  `react-router-dom` 7.18.7 en el front.
- **DT-127**: corregir los 29 errores de stylelint con revisión de UX y quitar `continue-on-error` del paso.
- **DT-128**: pedir a IT las identidades por ambiente (mesa de ayuda); al tenerlas, mover `azure/login` al job con
  `environment:` y quitar `aprobacion-prod`.

### DT-129 — Logout del lado de SIP por instancia

Origen: sección 6 del ARRANQUE de remediación (2026-12-14). `POST /auth/salir` revoca el token en memoria. Si el App
Service escala a varias instancias, mover la lista a un almacén compartido (tabla en SQL con vencimiento o Redis) o
usar el logout de CAO si Nova lo publica (P9).


### DT-130 — Timeout de CAO y salida del usuario al cargar

Origen: verificación en DEV del 2026-12-15 (log de `planogramas-api-dev`: `TimeoutError` en `validarToken` para
`POST /auth/keepalive` a las 16:48 y `GET /auth/sesion` a las 17:04 UTC; en reposo CAO responde en 65–670 ms). Antes
de H5 no había timeout y una respuesta lenta solo demoraba. Opciones a evaluar por `/desarrollo`: subir
`TIMEOUT_CAO_MS`, un reintento corto en `validarToken`, y que `AuthContext` distinga 503 (pantalla "No se pudo validar
la sesión con CAO" con reintento, conservando el token) de 401.

**Mitigación (2026-12-15, decisión de David):** solo se sube `TIMEOUT_CAO_MS` de 5 s a 15 s (`validar_token` y
keepalive). Los 5 s de H5 eran un valor fijado sin medir a CAO en picos. Queda abierto, con severidad baja, que el front
distinga 503 de 401 al cargar; se reevalúa si en PROD siguen apareciendo `TimeoutError` de CAO en el log.

### DT-131 — CORS abierto en DEV

Origen: verificación en DEV del 2026-12-15 (`Access-Control-Allow-Origin: *` en preflight y en `/health`). Ya estaba
así antes de la publicación. Corregir en App Settings con la URL de la Static Web App de DEV; confirmar que PROD tiene
su Static Web App y no `*`.
