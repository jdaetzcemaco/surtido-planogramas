# Despliegue a Azure (dev y prod)

Guía operativa para publicar cambios. Está escrita para que cualquier agente o persona pueda
llevar un cambio a **dev** o a **prod** siguiendo solo este archivo.

## 1. Modelo: dos repos, un solo flujo

| Remoto git | Repo en GitHub | Rol |
|---|---|---|
| `origin` | `jdaetzcemaco/surtido-planogramas` | **Desarrollo.** Aquí se hacen todos los commits y merges. |
| `fork` | `DavidAVentura/Planogramas` | **Publicación.** Es el repo oficial mientras no exista un repo de organización. Solo recibe copias exactas de las ramas de `origin`, y sus GitHub Actions despliegan a Azure. |

**Regla de oro: el fork nunca tiene commits propios.** `fork/develop` y `fork/main` son siempre
copias de `origin/develop` y `origin/main`. Publicar = empujar la rama de `origin` al fork, sin
merge, sin ramas intermedias y **nunca con `--force`**.

```
origin (desarrollo)                             fork (publicación)
feature/xxx ─merge─▶ develop ── push ──▶ develop ──(GitHub Actions)──▶ Azure DEV
                        │
                        └─ff─▶ main ──── push ──▶ main ─────(GitHub Actions)──▶ Azure PROD
```

| Rama | Ambiente | Workflow (`.github/workflows/`) | Recursos de Azure |
|---|---|---|---|
| `develop` | DEV | `publicar.yml` | App Service `planogramas-api-dev` (carpeta `back/`) y Static Web App de DEV (carpeta `front/`) |
| `main` | PROD | `publicar.yml` (con aprobación) | App Service `planogramas-api-prod` y Static Web App de prod (`agreeable-forest-0c6b1160f.6.azurestaticapps.net`) |
| cualquier otra / PR | — | `ci.yml` (solo verifica) | — |

Los dos workflows viven en **todas** las ramas. `publicar.yml` solo despliega desde `develop` y `main` y tiene el
candado `if: github.repository == 'DavidAVentura/Planogramas'` en el job que elige el ambiente, así que en
`origin` solo corre su CI. Para agregar o editar un workflow se hace en `develop` de `origin` y se promueve como
cualquier otro cambio, nunca editándolo solo en el fork o solo en una rama. Detalle en la sección 6, "CI/CD (H9)".

## 2. Preparación (una vez por clon)

```bash
git remote -v
# Debe listar origin y fork. Si falta fork:
git remote add fork https://github.com/DavidAVentura/Planogramas.git
```

Las ramas locales `develop` y `main` siguen a `origin` (`git branch -vv`). No se crea ninguna
rama local que siga al fork. La antigua rama `deploy-fork` ya se eliminó y no se debe recrear.

Además, cada clon (David, Nohemi) instala **gitleaks** (versión igual o mayor a `GITLEAKS_VERSION` de
`.github/actions/gitleaks/action.yml`; `winget install Gitleaks.Gitleaks` o el zip oficial de
<https://github.com/gitleaks/gitleaks/releases>) y activa el hook de pre-commit versionado:

```bash
git config core.hooksPath .githooks
```

El hook **bloquea** el commit si gitleaks falta, es más viejo que el de CI o encuentra un secreto.

## 3. Publicar a DEV

Solo cuando el usuario lo pida.

**Paso 0 (obligatorio, SIP-05/06/07):** antes del push al fork, cargar `FILTRO_TIENDA=observar` en App
Settings de `planogramas-api-dev`, confirmar que `NODE_ENV` está en App Settings con el valor exacto
`development` (minúsculas, sin espacios; ausente o distinta → 503) y aplicar las migraciones 019 **y 020**
en DEV (con confirmación de David). Sin la 020 el alta de SKU desde CATI responde 500 aunque no se use el
encabezado `X-Corrida-Prueba` (el repositorio limpia la tabla `DatoPrueba`, que no existe). Sin la
variable toda `/api/v1/*` responde 503; si el *Health check* de App Service apunta a `/api/v1/health`,
revisarlo (o desactivarlo) porque en modo degradado reciclaría la instancia en bucle.

```bash
# 1. El cambio ya está commiteado en develop (directo o por merge de una rama feature/...).
git checkout develop
git pull --ff-only origin develop
git push origin develop

# 2. Publicar: copia exacta de origin/develop en fork/develop.
git fetch origin
git push fork origin/develop:refs/heads/develop

# 3. Verificar que quedaron iguales (mismo SHA).
git fetch fork
git rev-parse --short origin/develop fork/develop
```

## 4. Publicar a PROD

Solo cuando el usuario lo pida **explícitamente para prod**. Prod siempre sale de lo que ya está en
`develop`; lo normal es haberlo publicado y probado en DEV antes.

**Paso 0 (obligatorio, SIP-05/06/07):** antes del push al fork, cargar `FILTRO_TIENDA` (`observar` al
inicio) en App Settings de `planogramas-api-prod`, confirmar `NODE_ENV` con el valor exacto `production`
(minúsculas, sin espacios; ausente o distinta → 503), aplicar las migraciones 019 **y 020** en PROD
(`npm run migrate:prod`, con confirmación de David; sin la 020 el alta de SKU desde CATI responde 500
aunque no se use el encabezado `X-Corrida-Prueba`) y revisar el *Health check* de App Service (ver §6).

```bash
# 1. Promover develop → main en origin (fast-forward: main queda idéntica a develop).
git checkout main
git pull --ff-only origin main
git merge --ff-only develop
git push origin main

# 2. Publicar: copia exacta de origin/main en fork/main.
git fetch origin
git push fork origin/main:refs/heads/main

# 3. Verificar y regresar a develop.
git fetch fork
git rev-parse --short origin/main fork/main
git checkout develop
```

Si `git merge --ff-only develop` falla, `main` tiene commits que `develop` no tiene (alguien
commiteó directo en `main`). Hay que hacer merge de `main` en `develop`, publicar `develop` y
repetir el paso 1. No se resuelve con un merge en sentido contrario ni con `--force`.

Si en el futuro se instala la CLI `gh`, el paso 1 puede hacerse como PR `develop` → `main` en
`origin`. El paso 2 es igual.

### Migraciones en PROD

Los workflows no migran. Las migraciones de PROD se aplican a mano desde `back/`, con la conexión
en `back/conexion.prod.json`. Ese archivo está en `.gitignore` y no se versiona: se crea copiando
`back/conexion.prod.example.json` y lo llena quien migra. El `.env` local sigue apuntando a DEV.

```bash
cd back
npm run migrate:prod:status   # imprime el destino (host / BD) y el estado; revisar las pendientes
npm run migrate:prod          # aplica las pendientes en PROD
```

Antes de aplicar, confirmar que el destino impreso es `db-planogramas` y que las pendientes son las
esperadas. Después, actualizar la fila de PROD en la tabla de migraciones de `CLAUDE.md`.

### Migración de datos DEV → PROD (2026-10-16)

Deja `db-planogramas` idéntica a `OTB` en las 17 tablas de la app (mismos IDs) y copia los blobs
referenciados de `adjuntos-dev` a `adjuntos` (misma cuenta `planogramasstorage`). Es un script de un
solo uso en `back/scripts/migracion-dev-prod/` (retirarlo cuando PROD esté estable, DT-69). Corre desde
`back/` con `conexion.prod.json` (login de administración) y el `.env` local (DEV y Storage). Lee DEV
completo, cierra su conexión y escribe en PROD en **una sola transacción**: commit solo si conteos,
hashes por tabla, `IDENT_CURRENT`, FKs y URLs de blobs cuadran. Nunca imprime credenciales.

| Modo | Comando (desde `back/`) | Efecto |
|---|---|---|
| Simulacro (default) | `npm run migrar:dev-a-prod` | Todo el proceso y **ROLLBACK** siempre. |
| Solo blobs | `npm run migrar:dev-a-prod -- --solo-blobs --ejecutar --confirmar=db-planogramas` | Copia blobs (idempotente) y verifica destino; no abre transacción. |
| Ejecución real | `npm run migrar:dev-a-prod -- --ejecutar --confirmar=db-planogramas [--forzar-vaciado]` | Blobs, luego carga y **COMMIT** si todo cuadra. |
| Verificar | `npm run migrar:dev-a-prod -- --verificar` | Solo lectura: compara DEV y PROD. |

Salida `0` si terminó y cuadra; `1` en cualquier otro caso. Sin `--forzar-vaciado` el script aborta si
PROD tiene algo más que los fixtures (Tienda id 1 `T004`, Accesorio id 1 `G-12-FIXTURE`). Los
valores de identity no son transaccionales: tras el simulacro, PROD puede quedar con el identity en
los valores de DEV; el informe muestra `IDENT PROD antes/después`. Ctrl+C solo marca la interrupción:
el script se detiene en el siguiente punto seguro y revierte; si cayó durante el COMMIT, ejecutar
`--verificar`.

Checklist (solo tras aprobación del usuario):

0. **FILTRO_TIENDA** cargada en App Settings de prod y migraciones 019 y 020 aplicadas (ver paso 0 de §4).
1. **O1** Portal: `planogramas-api-prod` con `NODE_ENV=production` (exacto, en minúsculas; si falta o es inválido la API responde 503), sin `PRUEBAS_HABILITADAS=true`,
   `AZURE_STORAGE_CONTAINER_ADJUNTOS=adjuntos` en `planogramasstorage`. `conexion.prod.json` con el
   login de administración. Confirmar que nadie edita DEV durante la ventana.
2. **O2** `npm run migrate:prod` (aplica `018`) y `npm run migrate:prod:status`: sin pendientes.
3. **O3** Confirmar en el portal el punto de restauración (PITR) de `db-planogramas` **y de `OTB`**,
   anotar la hora UTC y detener el App Service `planogramas-api-prod`.
4. **O4** `--solo-blobs --ejecutar --confirmar=db-planogramas`: 91 blobs copiados o ya idénticos, 0 faltantes.
5. **O5** Simulacro: esquema idéntico, solo se borran fixtures, hashes iguales, FKs confiables, `ROLLBACK`.
6. **O6** Ejecución real: `COMMIT` y salida 0. Si falla, no reintentar a ciegas; si el commit es dudoso, O7.
7. **O7** `--verificar` ("Todas las tablas cuadran"), iniciar el App Service y probar en PROD un
   planograma, un adjunto y una evidencia. Actualizar la tabla de migraciones de `CLAUDE.md` (PROD → `018`).

Vuelta atrás: restaurar `db-planogramas` con PITR a la hora anotada (crea una BD nueva: renombrarla o
cambiar la cadena de conexión del App Service), o volver a correr con `--forzar-vaciado`. Los blobs
de `adjuntos-dev` no se tocan.

Puntos de restauración (UTC): `db-planogramas` ____ · `OTB` ____

## 5. Verificar el despliegue

- Ejecuciones: https://github.com/DavidAVentura/Planogramas/actions
- Qué dispara cada workflow:
  - `ci.yml`: todo PR y todo push a ramas que no son `develop` ni `main`, en `origin` y en el fork. Solo verifica
    (gitleaks, back y front); no usa secrets ni despliega.
  - `publicar.yml`: todo push a `develop` o `main` (sin filtro de rutas) y `workflow_dispatch`. Primero corre el CI
    completo (lo llama como `workflow_call`); después publica solo la parte que cambió (`back/` → API,
    `front/` → Static Web App; un cambio en `.github/` publica las dos). Un push solo de documentación corre el CI
    y no despliega nada.
- Un rojo del CI (incluido gitleaks) no despliega.
- PROD queda en espera de aprobación en el job "Aprobación de PROD" (environment `produccion`): un revisor
  distinto de quien hizo el push lo aprueba en la pestaña Actions del fork.
- Relanzar sin commit nuevo: "Run workflow" de `publicar.yml` en la rama (`develop` o `main`), con
  `que` = `cambios`, `todo`, `api` o `front`. Desde otra rama falla a propósito.

## 6. Configuración por ambiente

### Backend (App Service → Configuración → Variables de entorno)

Se leen en `back/src/config/env.js` (único punto de acceso a `process.env`). Cambiar una variable
reinicia la app y no requiere redeploy.

| Variable | Notas |
|---|---|
| `NODE_ENV` | **Obligatoria**, sin valor por defecto, valor exacto en minúsculas: `production` en prod, `development` en dev (`test` solo para las pruebas automáticas). Ausente o inválida (`prod`, `Production`, con espacios) la API entra en modo degradado: toda `/api/v1/*` responde 503 y `/pruebas` no se monta (prerrequisito: confirmar el valor en App Settings de DEV y PROD antes de publicar). Ya no cambia las respuestas de error: ningún 5xx devuelve `details` en ningún ambiente (H4, plan `2026-12-02-hardening-back`); `development` solo habilita `/pruebas` junto con `PRUEBAS_HABILITADAS`, por eso nunca se usa en prod. El `.env` local necesita `NODE_ENV=development`. |
| `PORT` | La asigna Azure; no configurarla. |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_SCHEMA`, `DB_ENCRYPT`, `DB_TRUST_SERVER_CERTIFICATE` | SQL Server del ambiente. |
| `CORS_ORIGIN` | URL del Static Web App del mismo ambiente. |
| `JWT_TENANT_ID`, `JWT_AUDIENCE` | Entra ID. |
| `CAO_BASE_URL`, `CAO_COD_MODULO` | Validación del token de usuario (CAO, `/auth/validar_token`) y renovación de su sesión (`/auth/keepalive`). `CAO_COD_MODULO` debe ser `PLANOGRAMA` (de él salen los permisos PLA001–PLA010); ver el orden obligatorio abajo. |
| `FILTRO_TIENDA` | **Obligatoria**, sin valor por defecto: `observar` (registra accesos a tiendas ajenas sin bloquear) o `bloquear` (404). **Cargarla en App Settings de DEV y PROD ANTES del push al fork**: sin ella toda `/api/v1/*` responde 503. Aviso: si el *Health check* de App Service apunta a `/api/v1/health`, en modo degradado reciclará la instancia en bucle. Pasar a `bloquear` solo tras revisar `AccesoFueraDeTienda`. Aplicar la migración 019 (tabla `AccesoFueraDeTienda`) al publicar a cada ambiente, con confirmación de David. |
| `CATI_BASE_URL`, `CATI_API_KEY` | Catálogo y jerarquía. Debe apuntar al **CATI nuevo** (respuesta `{ success, message, data }` en `/Auth/exchange`). **DEV cambiado el 2026-12-15**: el host anterior (IP privada) respondía 503 en el exchange y toda consulta a CATI fallaba. **PROD: confirmar el host antes de promover `main`.** |
| `OPENIA_TOKEN`, `OPENAI_MODEL` | Agentes de `back/src/agents/`. |
| `N8N_VISION_WEBHOOK_URL`, `N8N_API_KEY`, `N8N_AUTH_HEADER_NAME` | Extractor visual (`POST /agente-extractor/vision`): URL https del webhook de n8n (sensible), secreto del Header Auth y nombre del header (`SIP`). **Desplegar el back con estas variables antes o junto con el front**: sin ellas el extractor responde 503. Estado: **DEV configurado (2026-12-01)**; PROD pendiente. Futuro: Key Vault (DT-86). |
| `AZURE_STORAGE_CONNECTION_STRING`, `AZURE_STORAGE_CONTAINER_ADJUNTOS` | Adjuntos en Azure Blob. La connection string debe incluir `AccountKey`: con ella el backend firma las URLs SAS de subida y descarga de adjuntos. |
| `SESION_LLAVE` | **Sensible.** 32 bytes en base64 para cifrar el JWT de CAO en `SesionNavegador` (H3b). Generarla en la máquina de quien la configura (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`), una distinta por ambiente, y no copiarla a chats ni documentos. Sin ella: `production` no abre sesiones con cookie (503 en `POST /auth/sesion`); otros ambientes usan una llave en memoria (cada reinicio cierra las sesiones). Con otro largo, la API entra en 503. Cambiarla cierra todas las sesiones. Futuro: Key Vault. |
| `SESION_INACTIVIDAD_MIN`, `SESION_MAXIMA_HORAS` | Opcionales, defecto `30` y `10` (topes 240 y 24). Vencimiento propio de la sesión del navegador; CAO corta antes con su tope de 2 h. |
| `SESION_ORIGENES` | Opcional. Origen de la SWA del ambiente (`https://<host>`, sin `/` final; varios separados por coma). Con la cookie, un `Origin` distinto responde 403. Vacía = no se revisa `Origin` (siguen `X-SIP-Solicitud` y `SameSite=Strict`). Recomendado en DEV y PROD. |
| `SESION_TRANSPORTE` | Opcional, defecto `mixto`. Cómo llega el JWT de CAO (H3b): `mixto` = cookie HttpOnly o `Authorization: Bearer` (transición y Postman); `cookie` = solo la cookie, el Bearer solo vale en `POST /auth/sesion`. DEV: `mixto`. PROD: `cookie` una vez verificado el backend enlazado. Un valor escrito e inválido deja la API en 503. Ver "Sesión en cookie (H3b)". |
| `TRUST_PROXY_SALTOS` | Opcional, defecto `1`, tope `3`. Proxies de confianza delante de la API (H7). Con el backend enlazado de la SWA puede requerir `2`: medirlo en DEV (ver "Sesión en cookie (H3b)"). |
| `PRUEBAS_HABILITADAS` | `true` solo en DEV: monta `/pruebas/fixtures` y `/pruebas/limpieza` y habilita el encabezado `X-Corrida-Prueba` para la colección Postman. Se monta solo con `PRUEBAS_HABILITADAS=true` y `NODE_ENV` `development` o `test` (lista permitida) y sin variables obligatorias inválidas. En prod no se define. Si aparece el log `[pruebas] rutas de soporte montadas` en PROD, es una alarma: quitar la variable. Requiere la migración 020 (tabla `DatoPrueba`), que se aplica al publicar junto con la 019. |

### `trust proxy` (H7)

El API usa `app.set('trust proxy', TRUST_PROXY_SALTOS)` (defecto `1`: solo el front end de App Service). Si se pone Front Door, Application Gateway, APIM o el backend enlazado de la SWA delante, puede hacer falta subir el número con la variable: con un valor menor la IP del cliente sería la del proxy y con `true` se confiaría en un `X-Forwarded-For` falsificado. Hoy ningún limitador usa la IP (todos van por usuario), así que un valor bajo solo afecta los logs.

### `CAO_COD_MODULO=PLANOGRAMA`: orden obligatorio (S-06)

**Primero el código, después el setting; nunca al revés.** Con el código viejo y `PLANOGRAMA`, un
usuario de tienda tendría escritura total; con el código nuevo y el valor anterior (`SCRAPING`)
todos reciben 403 (falla cerrado, es seguro). Pasos por ambiente (DEV primero; PROD solo si el
usuario lo pide):

1. Publicar el código (sección 3 o 4) y esperar que los workflows del API y del Static Web App
   terminen en verde.
2. **Recién entonces**: App Service (`planogramas-api-dev` o `planogramas-api-prod`) → Variables de
   entorno → `CAO_COD_MODULO=PLANOGRAMA` → guardar (reinicia la app).
3. Checklist en el ambiente:
   - [ ] Usuario PCOMER-EST o CATEGORIA-EST: `GET /auth/sesion` con PLA001–PLA010,
     `capacidades.analista: true`, sin `cao`; ningún código `SCP*` en `permisos`.
   - [ ] La app abre en Planogramas con el switch de modo; crear y editar funciona.
   - [ ] Usuario sin perfil en PLANOGRAMA: anotar si CAO responde `200` con `perfiles: []`
     (se ve `SinAcceso`) o `401` (se ve `SesionRequerida`, sin bucle) en `SEGURIDAD_PERMISOS.md`.
   - [ ] Si hay usuario de tienda: navbar Mi tienda/Productos, sin switch; `/planogramas` por URL redirige con toast.
   - [ ] Corrida Postman completa en verde.
   - [ ] En el log stream, los `[autorizacion] 403` no muestran tokens.

Matrices y reglas en `Arquitectura/SEGURIDAD_PERMISOS.md`.

### Azure Blob Storage: CORS para adjuntos

Los adjuntos se suben con un `PUT` directo del navegador a Azure Blob, usando una URL SAS que firma
el backend. Sin CORS en la cuenta de storage, el navegador bloquea la subida (el front muestra "No
se pudo subir el archivo"). Abrir o descargar un adjunto es navegación normal y no necesita CORS,
pero **"Utilizar adjuntos"** (modales de Excel de productos y PDF Planograma) baja el archivo con un
`GET` vía `fetch` para reusarlo como entrada, y ese sí lo necesita (sin él, el front muestra "No se
pudo descargar el adjunto").

Configurarlo una vez en la cuenta (Portal → cuenta de storage → Configuración → Uso compartido de
recursos (CORS) → Blob service), con una regla que incluya los orígenes de los dos Static Web Apps
y el de desarrollo local:

| Campo | Valor |
|---|---|
| Orígenes permitidos | URL del Static Web App de DEV, URL del de PROD, `http://localhost:5173` |
| Métodos permitidos | `GET`, `PUT`, `OPTIONS` |
| Encabezados permitidos | `*` |
| Encabezados expuestos | `*` |
| Antigüedad máxima | `3600` |

Equivalente con Azure CLI:

```bash
az storage cors add --services b --methods GET PUT OPTIONS \
  --origins "https://<swa-dev>" "https://<swa-prod>" "http://localhost:5173" \
  --allowed-headers "*" --exposed-headers "*" --max-age 3600 \
  --account-name <cuenta-storage>
```

### Frontend (GitHub del fork → Settings → Secrets and variables → Actions)

Las variables `VITE_*` se incrustan al compilar, así que un cambio **requiere volver a ejecutar el
workflow** del front (`workflow_dispatch`).

| Ambiente | Secret | Variables |
|---|---|---|
| DEV | `AZURE_STATIC_WEB_APPS_API_TOKEN_DEV` | `VITE_API_URL_DEV` |
| PROD | `AZURE_STATIC_WEB_APPS_API_TOKEN` | `VITE_API_URL` |

`VITE_API_URL*` también se escribe en la CSP de la Static Web App (ver "Cabeceras de seguridad (CSP)"):
debe tener el formato `https://host[:puerto]/ruta`, sin comodines, espacios ni query. El workflow la valida
antes del build y vuelve a validarla al escribir la CSP: si falta o no cumple, **el despliegue falla**.

El despliegue del backend se autentica en Azure con OIDC (secrets `AZUREAPPSERVICE_*`). La
identidad necesita una credencial federada por rama (`refs/heads/develop` y `refs/heads/main`). Ver "CI/CD (H9)".

### Sesión en cookie (H3b, DT-115)

Desde la rama `seg/h3b-cookie-sesion` la sesión del navegador sigue el patrón de la opción B de Scraping: la cookie
HttpOnly `__Host-sip_sesion` lleva un id aleatorio y el JWT de CAO queda cifrado en la tabla `SesionNavegador`
(migración 021). Ver `CAO.md` §Sesión en cookie. La cookie solo funciona si front y API comparten origen, así que la API
se sirve a través de la Static Web App con un **backend enlazado**, y las rutas de IA del extractor pasan a trabajos
asíncronos (el proxy corta a los ~45 s).

**Puesta en marcha por ambiente (DEV primero):**

1. Migración 021 (`npm run migrate` en DEV; `migrate:prod` con confirmación en PROD).
2. App Service: `SESION_LLAVE` (nueva, por ambiente), `SESION_ORIGENES=https://<host de la SWA>`,
   `SESION_TRANSPORTE=mixto` (DEV) y `CORS_ORIGIN=https://<host de la SWA>` (cierra DT-131).
3. Publicar el back (acepta cookie y Bearer; las rutas de IA ya responden 202).
4. Static Web App del ambiente en plan **Standard** → APIs → *Link* → tipo **Web App** → `planogramas-api-dev`
   (o `-prod`). Al enlazar, Azure agrega al App Service un proveedor de autenticación "Azure Static Web Apps (Linked)":
   el navegador y Postman ya no llegan directo a `*.azurewebsites.net`. Todo pasa por `https://<swa>/api/v1`.
5. Variable de GitHub `VITE_API_URL_DEV` (o `VITE_API_URL`) = `https://<host de la SWA>/api/v1` y publicar el front en
   seguida (entre el paso 4 y este, el front anterior llama directo al App Service y falla). La CSP queda con la SWA en
   `connect-src`.
6. Verificar (lista de abajo). PROD: `SESION_TRANSPORTE=cookie` al terminar la verificación.

**Desenlazar (vuelta atrás):** SWA → APIs → desenlazar; en el App Service → Autenticación → quitar el proveedor
"Azure Static Web Apps (Linked)" ("Quitar autenticación") y reiniciar (sin esto todo responde 401, lección de Scraping);
volver `VITE_API_URL*` a la URL del App Service y publicar el front anterior.

**Restricción por IP (H14a, P13):** al enlazar, el App Service solo acepta a la SWA, así que la restricción por IP de
los usuarios se pone en la SWA: `networking.allowedIpRanges` en `staticwebapp.config.json` (plan Standard; aplica al
sitio y a `/api`). Ese archivo es el mismo para DEV y PROD; si los rangos difieren, completarlos en el workflow como
`__ORIGEN_API__`. Pendiente hasta tener los rangos de infraestructura.

**Verificación en DEV (reemplaza la prueba de diseño `PRUEBA-DISENO-H3b.md`):**

- [ ] `GET https://<swa>/api/v1/health` → 200; llamada directa a `https://planogramas-api-dev.azurewebsites.net/api/v1/health` → rechazada (anotar el código).
- [ ] Entrar desde NOVA: `POST /api/v1/auth/sesion` devuelve `Set-Cookie: __Host-sip_sesion=…; HttpOnly; Secure; SameSite=Strict` a través de la SWA; `document.cookie` no la muestra; `localStorage` no tiene `planogramas.tokenCao`; la URL queda en `/auth` sin token.
- [ ] Recargar mantiene la sesión (Chrome, Edge y Safari de iOS).
- [ ] Una petición con la cookie y sin `X-SIP-Solicitud` → 403; con `Origin` ajeno → 403.
- [ ] *Salir* → 204, la cookie se borra y la siguiente petición → 401 (la fila de `SesionNavegador` desaparece).
- [ ] Extractor: visión, imagen y chat responden 202 y el resultado llega por la consulta; el importador de PDF con un archivo real (hasta 15 MB: el cuerpo en base64 pesa ~20 MB) pasa por la SWA. Si el proxy rechaza el cuerpo, el PDF se sube a Blob con SAS (cambio aparte).
- [ ] Log del App Service: `X-Forwarded-For` y `req.ip` → fijar `TRUST_PROXY_SALTOS` (1 o 2).
- [ ] Corrida Postman contra `https://<swa-dev>/api/v1` con Bearer (`SESION_TRANSPORTE=mixto`) en verde; las del extractor esperan 202.

### Cabeceras de seguridad (CSP)

La política vive en `front/public/staticwebapp.config.json` (junto con `X-Frame-Options: DENY`, HSTS
`max-age=31536000` y las cabeceras de la ruta `/auth`). Es un solo archivo para DEV y PROD: el origen de la
API se deja como el marcador `__ORIGEN_API__` en `connect-src`, y `front/scripts/configSwa.mjs` lo completa
en `front/dist/staticwebapp.config.json` con el mismo `VITE_API_URL*` con el que se compiló el bundle.

- **Agregar un origen** (un host nuevo de imágenes, API, etc.): editar el JSON en la directiva que
  corresponda y correr `cd front && npm test` (el lint de `configSwa.test.mjs` rechaza comodines, esquemas
  sin host, `'unsafe-inline'` fuera de `style-src-attr`, etc.). `connect-src` debe seguir siendo la última directiva.
- **Hoy la CSP es `Content-Security-Policy-Report-Only`**: no bloquea, solo reporta en la consola del navegador.
- **Paso Report-Only → bloqueante** (cambio posterior, con DEV ya publicado): recorrer en DEV login con CAO,
  lienzo, captura con foto, adjuntos (subir, abrir, descargar), dictado y lectura en voz e importar Excel, con
  la consola abierta y **sin violaciones de CSP**. Entonces renombrar la clave a `Content-Security-Policy` en el
  JSON (el lint y el script ya aceptan una u otra) y publicar. Si aparecen atributos `style` bloqueados, agregar
  solo `style-src-attr 'unsafe-inline'` citando la violación.
- **Verificar las cabeceras** tras publicar (cada una debe traer CSP, `X-Frame-Options: DENY` y HSTS; `/auth`
  además `Referrer-Policy: no-referrer` y `Cache-Control: no-store`):

```bash
curl -sI https://<swa>/
curl -sI "https://<swa>/auth?token=x"
curl -sI https://<swa>/planogramas/123          # ruta de fallback
curl -sI https://<swa>/assets/<archivo>.js
```

### CI/CD (H9)

Esquema común con Scraping (decisión del 2026-12-14): nada llega a DEV o PROD sin pasar el CI, y nada se publica
desde un equipo.

**`ci.yml` (bloqueante).** Tres jobs en paralelo, runner `ubuntu-24.04`, Node `24.22.3`:

| Job | Pasos |
|---|---|
| Secretos | gitleaks (acción local `.github/actions/gitleaks`, con prueba de reglas) |
| Back | `npm ci` · `node --check` de `index.js`, `src/` y `scripts/` · `npm test` (`NODE_ENV=test`) · `npm audit --omit=dev --audit-level=high` |
| Front | `npm ci` · `oxlint` · stylelint (**informativo** hasta cerrar DT-127) · `npm test` · `npm audit --omit=dev --audit-level=high` · `tsc -b && vite build` con una URL ficticia |

`npm audit` falla en vulnerabilidades altas o críticas de dependencias de producción: se corrige actualizando la
dependencia (versión exacta, `.npmrc`), no desactivando el paso.

**`publicar.yml`.** `ambiente` (rama → DEV/PROD y qué cambió) → `ci` → `aprobacion-prod` (solo PROD) →
paquete/build → despliegue.

- **API:** el paquete se arma con `package.json`, `package-lock.json`, `index.js`, `src/` y `npm ci --omit=dev`.
  No viajan `test/`, `scripts/` (incluye `migracion-dev-prod`, DT-69), `knexfile.prod.js`, `conexion.prod.json`
  ni `.env`; el job falla si alguno aparece.
- **Front:** build con `VITE_API_URL` (PROD) o `VITE_API_URL_DEV` (DEV) y verificación del bundle antes de
  publicar: contiene la API de su ambiente, no la del otro, no serializa variables `VITE_` y no tiene la URL de
  n8n. Se publica ese mismo `dist` (sin Oryx).
- **Aprobación de PROD:** environment `produccion` del fork (Settings → Environments) con **revisores requeridos**
  (David y Nohemi, mínimo 1, *Prevent self-review*) y **Deployment branches** = solo `main`. Sin esa
  configuración el environment se crea solo y no pide aprobación: configurarlo **antes** del primer push a `main`
  con este workflow.
- **Versiones fijas:** runner, Node y acciones por SHA con la versión en comentario. Subirlas en un commit propio.
  La acción `Azure/static-web-apps-deploy` se fijó al SHA del tag `v1`: verificar en el primer run.

**Identidad de despliegue (temporal).** Se sigue usando la identidad OIDC actual (`AZUREAPPSERVICE_*`), con
credenciales federadas por rama. Por eso la aprobación va en un job aparte sin OIDC: si el job que hace
`azure/login` declarara `environment:`, el subject del token pasaría a `environment:produccion` y la identidad
actual lo rechazaría. **Pendiente (DT-128):** una identidad por ambiente (DEV y PROD), con rol mínimo solo sobre
su App Service y su Static Web App (hoy la identidad tiene permiso sobre todo `RG-scraping`) y credencial federada
`environment:<ambiente>`; al tenerla, el login pasa al job con `environment:` y se borra `aprobacion-prod`.

### Escaneo de secretos (gitleaks)

- **Qué escanea**: los commits del push que no están en el historial aceptado (`SHA --not GITLEAKS_BASE_SHA`)
  más el árbol de trabajo (`gitleaks dir .`), con `.gitleaks.toml` (reglas por defecto + contraseñas en JSON y
  texto, claves de Storage, firmas SAS y webhooks de n8n). El historial anterior a la base queda fuera a propósito.
  Si la base no existe o no es ancestro del commit, el paso falla.
- **Actualizar la versión de gitleaks**: tomar el `checksums.txt` oficial del release, copiar la versión a
  `GITLEAKS_VERSION` y el SHA-256 de `gitleaks_<ver>_linux_x64.tar.gz` a `GITLEAKS_SHA256` en
  `.github/actions/gitleaks/action.yml`, en un commit propio.
- **Adelantar `GITLEAKS_BASE_SHA`**: solo a un commit de `develop` publicado en `origin` y en el fork y ancestro
  de todas las ramas vivas, después de correr la calibración (clon limpio: `gitleaks dir .` y
  `gitleaks git --log-opts="HEAD --not <base nueva>"` en verde). Commit propio, visible en el diff.
- **Falsos positivos**: se aceptan con su huella en `.gitleaksignore`, con la línea anterior
  `# motivo · AAAA-MM-DD · quién`. No se excluyen rutas. Copiar la huella **exacta** que imprime cada escaneo:
  `gitleaks git` (commits) la da como `commit:archivo:regla:línea` y `gitleaks dir` (árbol) y el pre-commit como
  `archivo:regla:línea`, así que un falso positivo en un archivo modificado dentro del rango puede pedir **dos**
  líneas. La huella de `dir` incluye el número de línea: si se insertan líneas arriba en ese archivo hay que
  regenerarla. Siempre que sea razonable, es mejor corregir el archivo (p. ej. un marcador `<…>`) que aceptar la huella.
  Un cambio a `.gitleaks.toml`, `.gitleaksignore`, la acción `.github/actions/gitleaks/` o los workflows emite
  un `::warning::` en el CI.
- **Limitación conocida**: el escaneo de commits (`gitleaks git`) no ve el diff de los commits de merge (solo el
  de sus padres); un secreto metido al resolver un conflicto y borrado después lo cubre únicamente
  `gitleaks dir .` mientras siga en el árbol (DT-126).
- **El marcador de excepción en línea (`gitleaks:allow`) no sirve**: todas las invocaciones usan
  `--ignore-gitleaks-allow` y el CI rechaza líneas nuevas que lo contengan (fuera de `*.md`).
- **Si el hallazgo es real**: 1) **rotar el secreto primero** (Azure, CAO, OpenAI, n8n según el caso);
  2) no reescribir la historia en el fork (sección 7); 3) solo después decidir si se acepta una huella.

## 7. Lo que nunca se hace

- `git push --force` al fork o a `origin`.
- Commits, merges o ediciones directas en el fork (incluida la edición de workflows desde la web
  de GitHub).
- `git commit --no-verify`, salvo emergencia documentada (el CI de gitleaks lo detecta después).
- Ramas puente tipo `deploy-fork`.
- Un workflow presente solo en `develop` o solo en `main`.
- Publicar a prod sin que el usuario lo pida explícitamente.
- Poner Front Door, Application Gateway, APIM o un backend enlazado de la SWA delante del API sin subir antes el número de `trust proxy` (ver la sección de configuración).

## 8. Retirado

- **DigitalOcean App Platform** y la publicación manual en `jcddash.com/surtido`
  (`DEPLOY_SURTIDO.md`) eran del prototipo conceptual y ya no se usan. Las menciones en otros
  documentos (`INSTRUCTIONS.md`, `DEPLOY_SURTIDO.md`) son históricas.

## 9. Futuro

Cuando exista el repo de la organización de Cemaco en GitHub, ese repo reemplaza a `origin` y al
fork: se desarrolla y se publica en el mismo repo, los workflows migran tal cual cambiando el
nombre del candado `github.repository`, y se reconfiguran secrets, variables y credenciales
federadas.
