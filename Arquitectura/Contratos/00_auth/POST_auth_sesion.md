# Contrato: Iniciar sesión (cookie HttpOnly)

**Método:** `POST`  
**Ruta:** `/api/v1/auth/sesion`  
**Actor:** Usuario que llega desde CAO a `/auth?token=<jwt>`  
**Permiso:** solo autenticado (excepción explícita de `auth.routes.js`; no aplica A/I/C)  
**Origen:** H3b / DT-115

---

## Descripción

El front entrega **una sola vez** el JWT de CAO recibido en `/auth?token=`. El backend lo valida con CAO (igual que
cualquier otra ruta), abre una sesión del navegador y responde con la cookie. La cookie solo lleva un id aleatorio de
32 bytes; en `SesionNavegador` se guarda el SHA-256 del id y el JWT cifrado (AES-256-GCM). Desde ahí el front no
guarda ni envía el token: el navegador manda la cookie en cada petición a la misma origen.

Es la **única** ruta que acepta `Authorization: Bearer` con `SESION_TRANSPORTE=cookie`. Aquí el Bearer manda aunque el
navegador traiga una cookie: la sesión de esa cookie se cierra (se borra su fila) y, si tenía otro token, ese token se
revoca en SIP (lista de revocados y caché de CATI, como `POST /auth/salir`).

**Encabezados de entrada:** `Authorization: Bearer <jwt de CAO>`. Sin cuerpo.

## Respuesta exitosa `200`

Mismo cuerpo que `GET /auth/sesion` (lista blanca + `capacidades`), con:

- `Cache-Control: no-store`
- `Set-Cookie: __Host-sip_sesion=<id aleatorio>; Path=/; HttpOnly; Secure; SameSite=Strict`

Notas de la cookie:

- `__Host-`: el navegador la rechaza si no es `Secure`, si trae `Domain` o si `Path` no es `/`.
- Cookie de sesión del navegador (sin `Max-Age`). La sesión vence por inactividad (`SESION_INACTIVIDAD_MIN`, 30) o
  por tope (`SESION_MAXIMA_HORAS`, 10), y antes si CAO deja de aceptar el token (tope de 2 h de CAO).
- Con la cookie, toda petición debe llevar `X-SIP-Solicitud: 1` y, si `SESION_ORIGENES` está configurada, un `Origin`
  de esa lista; si no, la API responde `403 FORBIDDEN` sin consultar a CAO ni a la BD (CSRF).

## Errores

| Código | `code` | Cuándo |
|---|---|---|
| `401` | `UNAUTHORIZED` | Sin Bearer (aunque traiga cookie), token inválido, sin número de empleado o token revocado. |
| `503` | `SERVICE_UNAVAILABLE` | CAO no responde al validar el token, o `production` sin `SESION_LLAVE` (no se abren sesiones con cookie). |
