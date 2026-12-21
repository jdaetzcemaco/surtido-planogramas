# CAO (Cemaco All In One / Nova) — lo que SIP sabe y usa

CAO es el sistema de identidad de Cemaco: el usuario inicia sesión ahí y vuelve a SIP con un JWT. SIP **no administra
usuarios ni contraseñas** y **no puede cambiar CAO** (lo administra el equipo de Nova). Este documento reúne lo que SIP
consume y lo que falta confirmar. No hay swagger de CAO en el repo (sí lo hay de CATI: `CATI_swagger.json`).

## Flujo de entrada

1. El usuario inicia sesión en CemacoAllInOne y abre SIP.
2. CAO redirige a `/auth?token=<jwt>` de la SPA.
3. La SPA quita el token de la URL (`/auth` responde con `no-referrer` y `no-store`, H3a) y lo entrega **una sola
   vez** a `POST /api/v1/auth/sesion` con `Authorization: Bearer <jwt>`. El backend lo valida contra CAO, abre una
   sesión del navegador y responde con la cookie `__Host-sip_sesion` (HttpOnly, Secure, SameSite=Strict, Path=/, sin
   Max-Age), que solo lleva un id aleatorio. La SPA no guarda el token (H3b, DT-115).
4. Cada petición a la API viaja con esa cookie (el navegador la envía sola; misma origen) y con el header
   `X-SIP-Solicitud: 1`, que el backend exige junto con la cookie (CSRF). El backend busca la sesión, descifra el token
   y lo valida contra CAO.
5. Al recargar, la SPA pregunta `GET /api/v1/auth/sesion`: un 401 significa que no hay sesión.

### Sesión en cookie (H3b) — patrón de la opción B de Scraping

- **La cookie no lleva el JWT.** Lleva un id aleatorio de 32 bytes. En la tabla `SesionNavegador` (migración 021) se
  guarda el SHA-256 del id y el JWT de CAO cifrado con AES-256-GCM (`SESION_LLAVE`). Una cookie copiada deja de
  servir al cerrar sesión, en todas las instancias.
- **Vencimiento propio** (colchón; CAO manda con su tope de 2 h): `SESION_INACTIVIDAD_MIN` (30) y
  `SESION_MAXIMA_HORAS` (10). Decisión de David, 2026-12-17.
- **Keepalive de CAO desde el back** en cada petición autenticada (máximo uno por token por minuto). El latido del
  front cada 4 min se conserva: mantiene la sesión mientras la app está abierta aunque el usuario solo esté mirando.
- **CSRF:** header `X-SIP-Solicitud: 1` obligatorio con la cookie y, si `SESION_ORIGENES` está configurada, `Origin`
  debe ser uno de esos orígenes. `SameSite=Strict` como segunda capa.
- **Sin `SESION_LLAVE`:** en `production` no se abren sesiones con cookie (503 en `POST /auth/sesion`); en otros
  ambientes se usa una llave en memoria (cada reinicio cierra las sesiones). Cambiar la llave cierra todas las sesiones.
- Los headers que agrega la Static Web App (`X-MS-CLIENT-PRINCIPAL*`, `X-MS-AUTH-TOKEN`) nunca se usan para identidad.
- **Mismo origen obligatorio.** En Azure la API se sirve en `https://<static-web-app>/api/*` con el backend enlazado
  de la Static Web App (plan Standard); en local, con el proxy de Vite (`front/vite.config.ts`). Con front y API en
  sitios distintos la cookie sería de terceros y Safari/Chrome no la enviarían.
- **`SESION_TRANSPORTE`** (back): `mixto` (defecto) acepta cookie o Bearer — transición y Postman en DEV; `cookie`
  acepta solo la cookie, salvo `POST /auth/sesion`. PROD va en `cookie`.
- Si la sesión no existe, venció o CAO rechaza su token (401), la misma respuesta borra la cookie y la fila.
  `POST /auth/salir` borra la fila y la cookie.
- Un nuevo `POST /auth/sesion` cierra la sesión de la cookie anterior y, si era otro token, lo revoca en SIP.
- Las rutas de IA del agente extractor pasan a trabajos asíncronos (202 + `GET /agente-extractor/trabajos/:id`):
  el proxy de la SWA corta a los ~45 s y la revisión del PDF con n8n tarda hasta 2 min.
- La CSP y el resto de cabeceras de la SWA no cambian: `VITE_API_URL` pasa a ser la URL de la propia SWA
  (`https://<swa>/api/v1`), así que `connect-src` queda en el mismo origen.

## Rutas de CAO que usa SIP

| Ruta de CAO | Para qué | Dónde |
|---|---|---|
| `GET {CAO_BASE_URL}/auth/validar_token?cod_modulo={CAO_COD_MODULO}` con `Authorization: Bearer <jwt>` | Validar el token y obtener identidad, perfiles, permisos y tiendas del usuario en el módulo `PLANOGRAMA` | `back/src/infrastructure/cao/caoAuthClient.js` (`consultarCao`) |
| `POST {CAO_BASE_URL}/auth/keepalive` con `Authorization: Bearer <jwt>` | Extender la sesión mientras se usa la app (sin esperar la respuesta) | `caoAuthClient.js` (`mantenerSesionActiva`) |

Timeout de 15 s en las dos (H5, ajustado en DT-130). Ante timeout, cuerpo no JSON o vacío, SIP responde 503 sin usar claims del JWT.

## Respuesta de `validar_token` (forma usada por SIP)

```json
{
  "user": "<número de empleado>",
  "username": "<nombre completo>",
  "correo": "<correo, opcional>",
  "perfiles": [{ "cod_perfil": "TIENDA-EST", "perfil": "…", "permisos": ["PLA009", "PLA010"] }],
  "tiendas": [{ "cod_tienda": "T004", "nombre": "…", "cod_tipo": 1 }]
}
```

- Permisos efectivos = unión de los permisos de todos los perfiles del módulo (`SEGURIDAD_PERMISOS.md`).
- `tiendas` alimenta el filtro por tienda de la regla I (`FILTRO_TIENDA`, SIP-05/06/07). El formato de `cod_tienda` es
  el mismo que el código de tienda de la BD de SIP (validado por David).
- La respuesta cruda y el token nunca se guardan ni se exponen: `GET /auth/sesion` devuelve una lista blanca.

## Vigencia de la sesión (confirmada por David, 2026-12-07)

- El token vence a los **30 minutos sin uso**.
- Cada keepalive extiende la sesión **unos 15 minutos**.
- Vida máxima absoluta: **2 horas** desde el login, aun con keepalive.
- El keepalive **no emite un token nuevo ni cambia el `exp`** del JWT: por eso SIP no revisa el `exp` y depende de la
  respuesta de CAO (y los fronts, del 401 del back).
- SIP cachea una validación correcta **2 minutos** por token.

## Logout

- **CAO no tiene un endpoint de logout conocido** (pregunta P9 abierta con Nova).
- SIP hace un logout propio (`POST /api/v1/auth/salir`, sección 6 de la remediación): el backend pone el token en una
  lista de revocados en memoria hasta que CAO lo vencería de todos modos (2 h), borra la validación cacheada, el
  `accessToken` de CATI asociado, la fila de `SesionNavegador` y la cookie del navegador (H3b). Desde ese momento SIP responde 401 con ese token, aunque CAO lo siga aceptando.
- Límite: la lista de revocados es por instancia del App Service (DT-129). Con la cookie (H3b) el logout borra la fila
  de `SesionNavegador`, que es compartida, así que la cookie deja de servir en todas las instancias; la lista solo
  importa para el Bearer (Postman en DEV).

## CATI y la sesión de CAO

SIP canjea el token de CAO por un `accessToken` de CATI (`POST {CATI_BASE_URL}/Auth/exchange`, `tokenManager.js`).
Regla: **SIP no usa `POST /Auth/refresh`**; al vencer el `accessToken` (30 min) vuelve a canjear, para que el acceso a
CATI quede atado a la sesión de CAO. El `refreshToken` que llega en el canje se revoca de inmediato con
`POST /Auth/logout` (no se guarda).

## Pendiente de confirmar con Nova (P9)

- Documentación oficial de CAO (rutas, formatos de error, vigencias).
- Si existe un endpoint de logout o revocación; si existe, `POST /auth/salir` lo llamará.
