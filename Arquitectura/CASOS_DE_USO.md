# Casos de uso — Sistema de Planogramas Cemaco

Actores:
- **Analista**: analista de categorías, diseña y mantiene planogramas.
- **Implementador**: personal de tienda, consulta planogramas para montaje.
- **Sistema**: agente de visión / procesos automáticos.

---

## CU-01 — Gestión de planogramas

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-01-01 | Crear planograma | Analista | Crea un nuevo planograma con nombre, departamento y lista de subcategorías de referencia. |
| CU-01-02 | Editar planograma | Analista | Modifica nombre, departamento o subcategorías de referencia de un planograma existente. |
| CU-01-03 | Archivar planograma | Analista | Marca un planograma como archivado cuando ya no está en uso. |
| CU-01-04 | Listar planogramas | Analista / Implementador | Consulta el listado de planogramas filtrando por departamento, categoría o estado. |
| CU-01-05 | Ver detalle de planograma | Analista / Implementador | Consulta el contenido completo de un planograma: versiones, góndolas, niveles y posiciones. |

---

## CU-02 — Versiones y ciclo de vida

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-02-01 | Crear versión | Analista | Crea una nueva versión (TG / TM / TE) de un planograma existente. |
| CU-02-02 | Crear versión especial por tienda | Analista | Crea una versión derivada de una versión base para una tienda específica. |
| CU-02-03 | Promover versión a piloto | Analista | Cambia el estado de una versión de `en_desarrollo` a `piloto` y asigna tiendas piloto (al menos una; se permiten tiendas de otro tipo con aviso). Se hace desde Estructura, filtrada al planograma, en una sola operación atómica. |
| CU-02-04 | Promover versión a publicado | Analista | Aprueba el piloto y publica la versión; la versión anterior pasa a `archivado`. Antes de confirmar, se simula la publicación: la versión queda montada en las tiendas del piloto más las que montaban la publicada anterior del mismo tipo. Requiere que el piloto tenga tiendas. |
| CU-02-05 | Asignar tiendas a versión | Analista | Agrega o quita tiendas de una versión desde la matriz de Estructura (`POST /asignaciones/ediciones`, módulo 15); ya no hay endpoint propio de versiones. |
| CU-02-06 | Consultar versiones de un planograma | Analista | Ve el historial de versiones con sus estados y tiendas asignadas. |
| CU-02-07 | Archivar versión manualmente | Analista | Retira una versión en `borrador`, `en_desarrollo` o `piloto` sin esperar a que otra la reemplace. |

---

## CU-03 — Góndolas y niveles

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-03-01 | Agregar góndola | Analista | Agrega una góndola a una versión de planograma ingresando nombre y medidas (ancho, alto, profundidad). |
| CU-03-02 | Editar medidas de góndola | Analista | Modifica las medidas de una góndola existente. |
| CU-03-03 | Reordenar góndolas | Analista | Cambia el orden de las góndolas dentro de una versión. |
| CU-03-04 | Eliminar góndola | Analista | Elimina una góndola; requiere confirmación si tiene niveles con posiciones asignadas. |
| CU-03-05 | Agregar nivel | Analista | Agrega un nivel a una góndola definiendo orden, altura desde el piso, tipo de accesorio y tamaño. |
| CU-03-06 | Editar nivel | Analista | Modifica altura, accesorio o ancho disponible de un nivel existente. |
| CU-03-07 | Reordenar niveles | Analista | Cambia el orden vertical de los niveles dentro de una góndola. |
| CU-03-08 | Eliminar nivel | Analista | Elimina un nivel; requiere confirmación si tiene posiciones asignadas. |
| CU-03-09 | Dividir sección de góndola | Analista | Desde el detalle de góndola, parte la góndola (o una de sus secciones) en columnas o en arriba/abajo, para que cada parte tenga sus propios niveles (ej. ganchos en columnas arriba y repisas de ancho completo abajo). |
| CU-03-10 | Cambiar medida de sección | Analista | Ajusta el ancho o alto de una sección; la sección vecina absorbe la diferencia. |
| CU-03-11 | Quitar sección | Analista | Quita una sección sin productos; su espacio pasa a la vecina. Si queda una sola, la góndola vuelve a estar sin dividir. |
| CU-03-12 | Ver detalle de góndola | Analista | Desde el lienzo, con el botón de expandir del marco de una góndola, la abre sola con su panel de estructura (secciones, medidas, niveles) y de SKU en la versión; se vuelve al lienzo con el mismo botón. Los "+" entre niveles y entre productos siguen funcionando dentro de cada sección. |

---

## CU-04 — Posiciones y productos

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-04-01 | Agregar posición | Analista | Asigna un SKU a una posición en un nivel, definiendo facings o ancho asignado. |
| CU-04-02 | Editar posición | Analista | Modifica atributos de una posición: facings, cantidad apilable, unidades por facing, accesorios de montaje, perfil de redondeo, modo, flags y observaciones. |
| CU-04-03 | Mover posición (drag & drop) | Analista | Arrastra una posición a otro nivel o columna dentro del mismo nivel. |
| CU-04-04 | Copiar posición | Analista | Copia una posición con Ctrl+C para duplicarla. |
| CU-04-05 | Pegar posición | Analista | Pega la posición copiada en el nivel superior o inferior por defecto (Ctrl+V). |
| CU-04-06 | Eliminar posición | Analista | Elimina una posición de un nivel. |
| CU-04-07 | Ver capacidad en tiempo real | Analista | El sistema muestra el espacio disponible restante en el nivel mientras se agregan o editan posiciones. |
| CU-04-08 | Aceptar alerta de desborde | Analista | El analista reconoce explícitamente que un producto cruza el límite físico de la góndola y agrega una nota de desborde. |
| CU-04-09 | Agregar accesorio de montaje a posición | Analista | Agrega uno o más accesorios con nota libre a una posición (ej. "a la derecha"). |
| CU-04-10 | Deshacer / Rehacer acción | Analista | Revierte o repite la última acción de edición con Ctrl+Z / Ctrl+Y. |
| CU-04-11 | Eliminar accesorio de montaje de posición | Analista | Quita un accesorio de montaje previamente asignado a una posición. |
| CU-04-12 | Actualizar dimensiones de producto | Analista | Corrige el ancho, alto y profundidad físicos de un producto en la tabla local; el sistema marca la fuente como `MANUAL` y las dimensiones como validadas. |
| CU-04-13 | Validar dimensiones de producto | Analista | Confirma que las dimensiones físicas ya guardadas de un producto son correctas, sin modificarlas. Requiere que las tres medidas sean mayores a 0. |
| CU-04-14 | Ver inventario de producto en ficha | Analista | Al abrir la ficha de un producto en el editor, el sistema consulta el stock SAP por centro (vía CATI) y lo muestra como bloque adicional, sin filtrar por tienda. |
| CU-04-15 | Ver ficha técnica de producto en ficha | Analista | Al abrir la ficha de un producto en el editor, el sistema consulta la ficha técnica enriquecida por CATI (descripción, características, advertencias de uso) y la muestra como bloque adicional, colapsable igual que el resto de bloques de la ficha. |
| CU-04-16 | Ver SKU en la versión | Analista | Consulta cada SKU de la versión con sus ubicaciones (góndola · sección · nivel), facings y capacidad sumados, mín./máx. y alertas; opcionalmente muestra en la góndola el número de gancho calculado de cada facing. |
| CU-04-17 | Editar mín./máx. por SKU | Analista | Define mín./máx. final una sola vez por SKU; el sistema los aplica a todas sus ubicaciones en la versión. |

---

## CU-05 — Sustitución de SKUs

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-05-01 | Iniciar sustitución de SKU | Analista | Selecciona una o más posiciones con el SKU a reemplazar y abre el flujo de sustitución. |
| CU-05-02 | Seleccionar SKU sustituto | Analista | Busca y elige el SKU sustituto del catálogo; el sistema sugiere `Producto.sku_sustituto` si existe. |
| CU-05-03 | Confirmar sustitución | Analista | Ingresa el motivo y confirma; el sistema actualiza las posiciones y registra el historial. |
| CU-05-04 | Consultar historial de sustituciones | Analista | Ve el listado de sustituciones realizadas en una versión: SKU original, sustituto, motivo, fecha y posiciones afectadas. |

---

## CU-06 — Publicación y exportación

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-06-01 | Guardar borrador | Analista | Persiste el estado actual del planograma sin cambiar su estado. |
| CU-06-02 | Publicar versión | Analista | Cambia el estado a `publicado` tras validar que no hay errores bloqueantes. |
| CU-06-03 | Exportar planograma a JSON | Analista | Descarga el planograma completo en formato JSON con estructura estable para integración. |
| CU-06-04 | Exportar planograma a CSV | Analista | Descarga el planograma como CSV con una fila por posición, compatible con el análisis en Excel. |

---

## CU-07 — Consulta para implementadores (personal de tienda)

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-07-01 | Ver planograma asignado a tienda | Implementador | Consulta el planograma activo de su tienda para una categoría específica. |
| CU-07-02 | Ver detalle de posición | Implementador | Consulta los atributos de una posición: SKU, imagen, facings, accesorios y notas de montaje. |

---

## CU-09 — Adjuntos de versión de planograma

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-09-01 | Agregar adjunto | Analista | Sube un archivo (imagen o PDF) y lo asocia a una versión de planograma. |
| CU-09-02 | Listar adjuntos | Analista / Implementador (restringido) | Consulta los adjuntos de una versión. |
| CU-09-03 | Reemplazar adjunto | Analista | Sube un archivo nuevo que reemplaza el contenido de un adjunto existente, conservando su id. |
| CU-09-04 | Eliminar adjunto | Analista | Elimina un adjunto de la versión. |
| CU-09-05 | Descargar adjunto | Analista / Implementador (restringido) | Descarga el archivo con una URL SAS directa a Azure firmada por el backend. |

---

## CU-10 — Consulta de productos

| ID | Nombre | Actor | Descripción |
|---|---|---|---|
| CU-10-01 | Listar productos con apariciones en planogramas | Analista | Consulta los productos ya usados en planogramas con cuántos planogramas los incluyen y cómo (planograma, cross o impulso); filtra por la jerarquía CATI (área, departamento, familia, categoría, subcategoría), estado y tipo de aparición, y ordena por cualquier columna. |
| CU-10-02 | Ver planogramas de un producto | Analista | Expande un producto para ver cada posición donde aparece: planograma, versión, góndola, nivel, modo y tiendas asignadas; si el producto está inactivo y sigue en una versión publicada o en piloto, el sistema lo advierte junto con su sustituto recomendado. |
| CU-10-03 | Consultar el consolidado de productos por tienda | Analista | Consulta, en solo lectura, qué monta cada tienda: una fila por SKU–tienda–versión de las versiones publicadas y en piloto asignadas, con las apariciones cross e impulso como sub-filas y en rojo los SKU que están en más de un planograma en la misma tienda (el rojo no cambia con los filtros). Filtra por tienda, planograma versión, estado de la versión, jerarquía CATI, búsqueda y "solo con más de un planograma"; cambia entre las vistas Planograma, Solo cross y Solo impulso; elige y ordena las columnas y puede trabajar en modo extendido. |
| CU-10-04 | Descargar el consolidado a Excel | Analista | Descarga lo filtrado en `.xlsx` con las columnas visibles y en su orden: Detallado (una fila por planograma, cross e impulso, con la columna Modo), Min/Max agregado (una fila por SKU–tienda con mín./máx. final sumados por versión, y mín. estético y capacidad máxima sumados) u Hojas separadas (una por tipo de aparición). El sistema avisa antes de descargar si no hay filas o si se supera el máximo permitido. |
| CU-10-05 | Consultar productos por planograma | Analista | En Productos → Por planograma elige una o varias versiones (cualquier estado) y ve una fila por posición con SKU; con la tienda opcional agrega inventario. La búsqueda, los filtros por columna y la tienda viven en una barra colapsable (botón Filtros con contador). El filtro Área › Departamento de CATI está soportado por el servidor pero oculto en pantalla por ahora (DT-79). |
| CU-10-06 | Descargar productos por planograma a Excel | Analista | Descarga en `.xlsx` los SKU de las versiones elegidas, respetando la búsqueda y los filtros por columna visibles: Lista (una fila por SKU, versión y modo) o Pivote por versión (una fila por SKU, planograma, estado y modo, con bloques TG, TM y TE reimportables como Excel de categorías; las versiones especiales de tienda no se incluyen). Ambos llevan la hoja Versiones con lo incluido y excluido. El sistema avisa si el Pivote no aplica o si se supera el máximo de filas. |

---

## Fuera de alcance del MVP — fase siguiente

| ID | Nombre | Fase |
|---|---|---|
| CU-08-01 | Iniciar sesión de captura fotográfica | Siguiente |
| CU-08-02 | Confirmar medidas de góndola en captura | Siguiente |
| CU-08-03 | Tomar foto de módulo | Siguiente |
| CU-08-04 | Validar calidad de foto | Siguiente |
| CU-08-05 | Retomar foto de módulo | Siguiente |
| CU-08-06 | Confirmar niveles propuestos por agente | Siguiente |
| CU-08-07 | Revisar propuesta de detección | Siguiente |
| CU-08-08 | Aceptar / editar / rechazar detección | Siguiente |
| CU-08-09 | Auditar planograma contra foto | Posterior |
| CU-08-10 | Ver métricas de performance por posición | Posterior (requiere Fabric/VTEX) |
| CU-08-11 | Alertas de productos sin stock en planograma | Posterior |
