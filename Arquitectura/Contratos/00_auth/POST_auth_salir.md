# Contrato: Cerrar sesión (logout del lado de SIP)

**Método:** `POST`  
**Ruta:** `/api/v1/auth/salir`  
**Actor:** Cualquier usuario autenticado  
**Permiso:** solo autenticado (excepción explícita de `auth.routes.js`; no aplica A/I/C)  

---

## Descripción

Cierra la sesión **en SIP**. CAO no tiene un endpoint de logout conocido (ver `Arquitectura/CAO.md`), así que el
backend:

1. agrega el token a una lista de revocados en memoria hasta su vencimiento máximo en CAO (2 h);
2. borra la validación de CAO cacheada y el control de keepalive de ese token;
3. olvida el `accessToken` de CATI asociado;
4. con la cookie (H3b), borra la fila de `SesionNavegador` (la cookie deja de servir en todas las instancias) y la
   cookie `__Host-sip_sesion` del navegador (`Set-Cookie` vencida).

Desde ese momento cualquier petición con ese token responde `401`, aunque CAO lo siga aceptando. El front llama a
esta ruta al pulsar **Salir** y después invalida la sesión local; si la llamada falla o tarda más de 3 s, la sesión local se
cierra igual.

Sin cuerpo de entrada.

## Respuesta exitosa `204`

Sin cuerpo.

## Errores

| Código | `code` | Cuándo |
|---|---|---|
| `401` | `UNAUTHORIZED` | Sin token, token inválido, sin número de empleado o token ya revocado. |
| `503` | `SERVICE_UNAVAILABLE` | CAO no responde al validar el token. |
