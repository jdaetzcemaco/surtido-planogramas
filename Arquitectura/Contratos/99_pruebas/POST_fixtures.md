# Contrato: Sembrar fixtures de la corrida de pruebas

**Método:** `POST`
**Ruta:** `/api/v1/pruebas/fixtures`
**Actor:** Analista (colección Postman)
**Permiso:** A (`requiereAnalista`, transitoria — DT-11)

---

## Descripción

Siembra los datos que la API no puede crear (productos y accesorio fixture, tres tiendas de prueba, planogramas archivado / con versión publicada / con posiciones / con errores bloqueantes y una evidencia de otro usuario). Solo existe con `pruebasMontables(env)`: `PRUEBAS_HABILITADAS=true` y `NODE_ENV` `development` o `test` (SIP-13). Fuera de eso la ruta no está montada (404).

## Encabezado `X-Corrida-Prueba`

Obligatorio aquí. Orden: `autenticacion` (401) → `corridaPrueba` (400/403) → autorización de la ruta.

- UUID v1–v5 (insensible a mayúsculas; se guarda en minúsculas).
- `400 { error: { code: 'CORRIDA_PRUEBA_INVALIDA', message: 'El encabezado X-Corrida-Prueba debe ser un UUID.' } }` — vacío, no UUID, con espacios o repetido. Sin eco del valor.
- `400 { error: { code: 'CORRIDA_PRUEBA_REQUERIDA', message: 'Falta el encabezado X-Corrida-Prueba.' } }` — sin encabezado; no inserta nada.
- `403 CORRIDA_PRUEBA_SIN_USUARIO` — la sesión no tiene número de empleado (defensivo; hoy `autenticacion` ya da 401).

## Respuesta

- `201`: mismo cuerpo de siempre (ids y valores que la colección guarda como variables, más `limpieza`).
- Lo que se **inserta** (tiendas, planogramas, y productos/accesorio solo si no existían) queda registrado en `DatoPrueba` para la corrida y el usuario. Un producto o accesorio que ya existía no se marca (nunca se marca un registro existente).
- `403 FORBIDDEN` sin regla A; `401` sin sesión.
