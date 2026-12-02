# Contrato: Eliminar foto de evidencia

**Método:** `DELETE`  
**Ruta:** `/api/v1/evidencias/{id}`  
**Actor:** Implementador  
**Caso de uso:** CU-07-03  

---

## Descripción

Borra una foto de evidencia (fila + blob). Solo la puede borrar quien la subió: la evidencia ya
reportada por otra persona no se borra desde la tienda.

---

## Reglas de negocio

1. Si `subido_por` no coincide con el usuario del JWT → `403 FORBIDDEN`.
2. Se borra primero la fila y luego el blob; si el borrado del blob falla, se registra en el log y
   se responde igual `204` (el blob huérfano no afecta a la vista).

---

## Response — 204 No Content

---

## Códigos de error

| Código | `error.code` | Condición |
|--------|--------------|-----------|
| `400` | `VALIDATION_ERROR` | `id` no es un entero positivo. |
| `401` | — | JWT ausente o inválido. |
| `403` | `FORBIDDEN` | La foto la subió otro usuario. |
| `404` | `NOT_FOUND` | No existe la evidencia. |

> **Filtro por tienda del usuario (SIP-05/06/07).** Con `FILTRO_TIENDA=bloquear`, un usuario sin la regla A solo opera sobre las tiendas que CAO le asigna (`usuario.tiendas[].cod_tienda`); una tienda o evidencia ajena responde el **mismo 404** que un recurso inexistente (indistinguible). Con `observar` responde como siempre y registra el intento en `AccesoFueraDeTienda`. El analista (regla A completa) no se ve afectado. Ver `Arquitectura/SEGURIDAD_PERMISOS.md` §3.
> En `DELETE /evidencias/:id` el 404 por tienda ajena va **antes** del 403 de autor: una evidencia ajena no se puede borrar ni siendo su autor.
