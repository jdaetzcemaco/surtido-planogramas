# Contrato: Descargar foto de evidencia

**Método:** `GET`  
**Ruta:** `/api/v1/evidencias/{id}/descargar`  
**Actor:** Implementador / Analista  
**Caso de uso:** CU-07-03  

---

## Descripción

Devuelve el binario de la foto en streaming desde Azure Blob, igual que
`GET /adjuntos/{id}/descargar`: `Content-Type` = `tipo_mime`, `Content-Disposition: inline`. El
front la pide con `httpClient.getBinario` (el contenedor es privado y hace falta el Bearer) y la
muestra como miniatura con un object URL.

---

## Códigos de error

| Código | `error.code` | Condición |
|--------|--------------|-----------|
| `400` | `VALIDATION_ERROR` | `id` no es un entero positivo. |
| `401` | — | JWT ausente o inválido. |
| `404` | `NOT_FOUND` | No existe la evidencia. |
| `503` | `SERVICE_UNAVAILABLE` | Azure Blob no disponible. |

> **Filtro por tienda del usuario (SIP-05/06/07).** Con `FILTRO_TIENDA=bloquear`, un usuario sin la regla A solo opera sobre las tiendas que CAO le asigna (`usuario.tiendas[].cod_tienda`); una tienda o evidencia ajena responde el **mismo 404** que un recurso inexistente (indistinguible). Con `observar` responde como siempre y registra el intento en `AccesoFueraDeTienda`. El analista (regla A completa) no se ve afectado. Ver `Arquitectura/SEGURIDAD_PERMISOS.md` §3.
