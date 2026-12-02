# Contrato: Listar evidencia de una versión en una tienda

**Método:** `GET`  
**Ruta:** `/api/v1/tiendas/{tiendaId}/versiones/{versionId}/evidencias`  
**Actor:** Implementador  
**Caso de uso:** CU-07-03 (nuevo: reportar evidencia de implementación)  

---

## Descripción

Lista las fotos de evidencia que la tienda subió para la versión, agrupadas por góndola. Incluye
todas las góndolas de la versión (también las que aún no tienen fotos), para que el modal pueda
mostrar "Sin fotos" y el avance.

---

## Reglas de negocio

1. Reglas comunes del módulo (ver `README.md`): versión publicada o piloto asignada a la tienda.
2. Góndolas ordenadas por `Gondola.orden`; fotos por `created_at` ascendente.
3. `puedeEliminar` es `true` solo si `subido_por` coincide con el número de empleado del JWT (el nombre no interviene).
4. `subido_por_nombre` es `string | null`: `null` en filas anteriores a la migración 018 o si CAO no mandó nombre. El cliente muestra `Nombre (#código)` o solo `#código`.

---

## Response — 200 OK

```json
{
  "versionId": 10,
  "tiendaId": 1,
  "gondolas": [
    {
      "id": 101,
      "nombre": "Góndola 1",
      "orden": 1,
      "evidencias": [
        {
          "id": 7,
          "nombre_original": "gondola1.jpg",
          "tipo_mime": "image/jpeg",
          "tamano_bytes": 482133,
          "subido_por": "10234",
          "subido_por_nombre": "JUAN LÓPEZ",
          "created_at": "2026-09-18T16:42:00.000Z",
          "puedeEliminar": true
        }
      ]
    },
    { "id": 102, "nombre": "Góndola 2", "orden": 2, "evidencias": [] }
  ]
}
```

---

## Códigos de error

| Código | `error.code` | Condición |
|--------|--------------|-----------|
| `400` | `VALIDATION_ERROR` | `tiendaId` o `versionId` no es un entero positivo. |
| `401` | — | JWT ausente o inválido. |
| `404` | `NOT_FOUND` | La tienda no existe o está inactiva. |
| `404` | `NOT_FOUND` | La versión no es publicada/piloto o no está asignada a la tienda. |

> **Filtro por tienda del usuario (SIP-05/06/07).** Con `FILTRO_TIENDA=bloquear`, un usuario sin la regla A solo opera sobre las tiendas que CAO le asigna (`usuario.tiendas[].cod_tienda`); una tienda o evidencia ajena responde el **mismo 404** que un recurso inexistente (indistinguible). Con `observar` responde como siempre y registra el intento en `AccesoFueraDeTienda`. El analista (regla A completa) no se ve afectado. Ver `Arquitectura/SEGURIDAD_PERMISOS.md` §3.
