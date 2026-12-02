# Contrato: Planogramas Publicados por Tienda

**Método:** `GET`  
**Ruta:** `/api/v1/tiendas/{tiendaId}/planogramas`  
**Actor:** Implementador  
**Caso de uso:** CU-07-01  

---

## Descripción

Retorna los planogramas publicados asignados a una tienda específica. Endpoint principal para la vista del Implementador. Filtra solo versiones en estado `publicado`.

También lo usa el modal "Planogramas publicados" de la vista de tiendas (clic en el conteo `versionesPublicadas` de `GET /tiendas`), así que ambos cuentan lo mismo. `esEspecial` es `true` cuando la versión es una versión especial por tienda (tiene `version_base_id`).

---

## Parámetros de entrada

### Path Parameters

| Parámetro | Tipo | Requerido |
|-----------|------|-----------|
| `tiendaId` | `integer` | Sí |

### Query Parameters

| Parámetro | Tipo | Requerido | Descripción |
|-----------|------|-----------|-------------|
| `departamento` | `string` | No | Filtra por departamento. |

---

## Response — 200 OK (con planogramas)

```json
{
  "tienda": {
    "id": 1,
    "codigo": "GTM-PRA",
    "nombre": "Cemaco Pradera"
  },
  "planogramas": [
    {
      "versionId": 10,
      "codigo": "AUTOS 01-TG",
      "tipo": "GRANDE",
      "esEspecial": false,
      "planogramaId": 42,
      "nombre": "AUTOS 01",
      "departamento": "AUTOS",
      "subcategorias": ["Aceites y lubricantes", "Accesorios eléctricos"]
    }
  ]
}
```

## Response — 200 OK (sin planogramas)

```json
{
  "tienda": { "id": 1, "codigo": "GTM-PRA", "nombre": "Cemaco Pradera" },
  "planogramas": [],
  "mensaje": "No hay planogramas publicados asignados a esta tienda"
}
```

---

## Códigos de error

| Código | Condición |
|--------|-----------|
| `401 Unauthorized` | JWT ausente. |
| `404 Not Found` | Tienda no existe. |

---

## Anotaciones de arquitectura

> **[HEXAGONAL — Actor diferente]**  
> El Implementador tiene acceso de solo lectura. Verificar en el middleware de autorización que el rol del usuario sea compatible (Analista o Implementador). Un Implementador no puede llamar endpoints de escritura.

> **[CLEAN CODE]**  
> El campo `mensaje` en respuesta vacía ayuda al frontend a mostrar un estado informativo en lugar de una lista vacía sin contexto.

> **Filtro por tienda del usuario (SIP-05/06/07).** Con `FILTRO_TIENDA=bloquear`, un usuario sin la regla A solo opera sobre las tiendas que CAO le asigna (`usuario.tiendas[].cod_tienda`); una tienda o evidencia ajena responde el **mismo 404** que un recurso inexistente (indistinguible). Con `observar` responde como siempre y registra el intento en `AccesoFueraDeTienda`. El analista (regla A completa) no se ve afectado. Ver `Arquitectura/SEGURIDAD_PERMISOS.md` §3.
