# Contrato: Estado de un trabajo del agente extractor

**Método:** `GET`  
**Ruta:** `/api/v1/agente-extractor/trabajos/:id`  
**Actor:** Analista (regla A, igual que el resto de `/agente-extractor`)  
**Origen:** H3b — con la API detrás del backend enlazado de la Static Web App, el proxy corta a los ~45 s.

---

## Descripción

Las cinco rutas de IA del agente extractor (`mensaje`, `imagen`, `facings`, `pdf-planograma`, `vision`) responden
`202 { trabajoId, estado: "en_curso" }` y hacen el trabajo en segundo plano. Esta ruta devuelve su estado. El front
consulta cada 2 s (`front/src/services/trabajos.service.ts`) y para quien lo llama sigue siendo una promesa con el
resultado o un `ApiError`.

- Solo el usuario que creó el trabajo lo ve; cualquier otro recibe `404`.
- Máximo 3 trabajos en curso por usuario: el cuarto POST responde `429 RATE_LIMITED`.
- Un trabajo terminado se guarda 15 min; uno en curso por más de 6 min se marca `error` con `504`.
- Limitador propio de 120 consultas/min por usuario (no gasta el cupo de 30/min de los análisis).
- Estado en memoria de la instancia del App Service (DT-132).

## Respuesta `200`

```json
{ "estado": "en_curso" }
{ "estado": "listo", "resultado": { } }
{ "estado": "error", "status": 503, "error": { "code": "SERVICE_UNAVAILABLE", "message": "…" } }
```

`resultado` es el mismo cuerpo que respondía antes cada ruta. `error` tiene la forma pública de la API: los 5xx sin
código público salen como `INTERNAL_ERROR` y su causa queda solo en el log.

## Errores

| Código | `code` | Cuándo |
|---|---|---|
| `401` | `UNAUTHORIZED` | Sin sesión. |
| `403` | `FORBIDDEN` | Sin regla A. |
| `404` | `NOT_FOUND` | El trabajo no existe, venció o es de otro usuario. |
| `429` | `RATE_LIMITED` | Más de 120 consultas por minuto. |
