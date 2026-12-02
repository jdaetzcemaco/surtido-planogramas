# Contrato: Limpieza de la corrida de pruebas

**Método:** `POST`
**Ruta:** `/api/v1/pruebas/limpieza`
**Actor:** Analista dueño de la corrida (colección Postman)
**Permiso:** A (`requiereAnalista`, transitoria — DT-11) y ser el usuario que creó la corrida

---

## Descripción

Borra **solo** lo que la misma corrida del mismo usuario creó y dejó registrado en `DatoPrueba` (SIP-13). Lo pedido y no registrado no se toca y vuelve en `ignorados`. Solo existe con `pruebasMontables(env)`.

## Request (estricto: una clave desconocida es 400)

| Campo | Regla |
|---|---|
| `corridaId` | UUID v1–v5, obligatorio |
| `planogramaIds`, `tiendaIds`, `accesorioIds` | enteros 1..2147483647, ≤ 500, únicos; por defecto `[]` |
| `skus` | strings (trim, 1..50), ≤ 500, únicos; por defecto `[]` |

## Respuestas

- `200`: `{ planogramas, tiendas, productos, accesorios, blobs, blobsConError: string[], ignorados: { planogramaIds, tiendaIds, skus, accesorioIds } }`.
- `400 VALIDATION_ERROR`: `corridaId` ausente o no UUID, listas inválidas, más de 500 o clave desconocida.
- `401` sin sesión; `403 FORBIDDEN` sin regla A; `403 CORRIDA_PRUEBA_SIN_USUARIO` sin número de empleado.
- `404 { error: { code: 'CORRIDA_NO_ENCONTRADA', message: 'No hay datos registrados para esa corrida.' } }`: no hay filas de `(corridaId, usuario actual)`. Es uniforme para corrida inexistente y de otro usuario (no revela corridas ajenas); no borra nada.
- `409 CORRIDA_PRUEBA_CONFLICTO`: solo al crear datos con encabezado cuando el registro ya pertenece a otra corrida.

## Reglas

- Se borra la intersección de lo pedido con lo registrado por `(corridaId, usuario)`; el repositorio vuelve a acotar las listas antes de consultar (defensa en profundidad).
- Los blobs se borran solo después del commit; un blob que falla queda en `blobsConError`.
- Las filas `DatoPrueba` de `(corrida, usuario)` cuya entidad ya no existe se eliminan; si algo queda (p. ej. un producto aún referenciado), la corrida sigue siendo limpiable.
- **Cascada de una tienda marcada**: al borrar una tienda marcada se borran sus `VersionTienda`, evidencias y filas de `AsignacionAuditoria` aunque cuelguen de planogramas no marcados; `EdicionAsignacion` solo si queda sin filas.
- Con el encabezado `X-Corrida-Prueba` las creaciones de planogramas, tiendas, accesorios y productos (alta desde CATI) quedan marcadas en la misma transacción; `PATCH`/edición nunca marca.
