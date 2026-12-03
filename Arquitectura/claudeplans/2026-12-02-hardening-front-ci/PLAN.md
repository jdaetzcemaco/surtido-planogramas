# PLAN — Hardening front y CI: H2 (CSP, XFO, HSTS), H3a (token fuera de la URL), H8 (gitleaks)

> Plan listo para codificar. El desarrollador solo lee este archivo y los archivos que aquí se citan.
> Rama `seg/hardening-front-ci`, creada desde `seg/hardening-back`. Fuentes: `00_solicitud.md`,
> `01_arquitectura.md`, `02_seguridad.md` (IDs `C-NN` y `A-NN` de este plan remiten a ese archivo).

## Objetivo

Que la Static Web App mande cabeceras de seguridad (CSP en modo Report-Only, `X-Frame-Options`, HSTS),
que el JWT de CAO que llega por `/auth?token=` no se filtre (URL, referrer, caché) y que ningún secreto
nuevo llegue al repo: gitleaks bloqueante en pre-commit y en los workflows, antes de construir o desplegar.
No cambia ninguna pantalla, endpoint ni tabla.

## Decisiones

| Decisión | Razón |
|---|---|
| Un solo `front/public/staticwebapp.config.json` con el marcador `__ORIGEN_API__` en `connect-src`; el workflow de cada front lo sustituye en `front/dist/` con `front/scripts/configSwa.mjs`, usando el mismo `VITE_API_URL` con el que compiló | El único valor que cambia entre DEV y PROD es el origen de la API (P3: misma cuenta de storage). CSP y bundle salen de la misma variable y no pueden divergir. Se descartan comodines de Azure y listar ambos orígenes (01 §7) |
| `VITE_API_URL` se valida con regex estricta antes del build y antes de sustituir (C-01); la sustitución se hace sobre el JSON parseado, solo dentro del valor de la cabecera CSP (C-02) | `new URL(x).origin` no sanea (`;`, `%3B`, `*`, `"`, `,` pasan); un `;frame-ancestors` inyectado anularía el `frame-ancestors 'none'` real |
| `connect-src` es la **última** directiva de la CSP (C-05) | Defensa en profundidad para C-01: lo que se inyectara al final solo duplicaría directivas ya definidas, que el navegador ignora |
| `connect-src` con `wss://api.openai.com/v1/realtime` (con ruta) | CSP respeta la ruta en `connect-src`; el código solo usa `URL_REALTIME` (`useVozATexto.ts:20`); la query no cuenta para el match |
| Sin `'unsafe-inline'` en `style-src` | Los `style={{…}}` de React se aplican por CSSOM y Vite extrae el CSS a archivo (verificado en 01). Si el Report-Only de DEV reporta atributos `style`, se agrega solo `style-src-attr 'unsafe-inline'` en un cambio posterior citando la violación |
| Sin `report-uri`/`report-to` ni `upgrade-insecure-requests` | No hay colector (DT-106); `upgrade-insecure-requests` en Report-Only solo ensucia la consola |
| La ruta `/auth` lleva `rewrite: "/index.html"` desde el inicio, más `Referrer-Policy: no-referrer` y `Cache-Control: no-store` (C-08) | Con `rewrite` explícito las cabeceras de la ruta se aplican sin depender de cómo la SWA combina `navigationFallback` con `routes`; evita una segunda ronda de despliegue. `no-referrer` global no hace falta (01 §7.1) |
| `X-Frame-Options: DENY` desde el día 1 (C-06) | P1 resuelta: CAO redirige en la ventana principal, no embebe. Es lo único que bloquea el framing mientras la CSP es Report-Only |
| `abrirAdjunto` anula `window.opener` (C-09). **DT-109 no se registra** | Cierra el tabnabbing con un cambio de una línea |
| El lint de la CSP acepta exactamente una de `Content-Security-Policy` o `Content-Security-Policy-Report-Only`, y `configSwa.mjs` sustituye en la que exista | Pasar a bloqueante (fuera de alcance) queda como renombrar la clave en un solo archivo, sin tocar script ni pruebas |
| gitleaks: acción compuesta local `.github/actions/gitleaks/` con binario oficial fijado (`GITLEAKS_VERSION` + `GITLEAKS_SHA256` literales) y verificado con `sha256sum -c` antes de extraer (C-11) | `gitleaks-action` pide licencia en organizaciones; fijar el hash fija el artefacto |
| Rango de escaneo determinista: `gitleaks git` sobre `$SHA_ACTUAL --not $GITLEAKS_BASE_SHA` + `gitleaks dir .`; la base es `0b7ce83d4287972c28ddc11be03db3599120be06` (punta actual de `develop`, publicada en `origin` y en el fork; ancestro de esta rama). Si la base no existe o no es ancestro del commit escaneado, el paso **falla** (C-10) | No depende de `github.event.before`: rama nueva, `workflow_dispatch` y ramas mezcladas se escanean igual. Todo lo no publicado (SIP-05..13, `seg/hardening-back`, esta rama) queda dentro del rango. El historial previo (URL de n8n) queda fuera por decisión de David (DT-118) |
| Marcador de excepción en línea de gitleaks: todas las invocaciones (CI, hook, prueba de reglas) usan `--ignore-gitleaks-allow`; además, el CI **rechaza** líneas agregadas en el rango que contengan el marcador, salvo en archivos `*.md` (C-15) | `--ignore-gitleaks-allow` vuelve inerte el marcador en cualquier archivo (una línea con secreto + marcador sale en rojo, A-18). La exclusión de `*.md` en el rechazo es necesaria porque la propia documentación del control (este plan, `02_seguridad.md`, `DESPLIEGUE_AZURE.md`) contiene el literal; no abre hueco porque `--ignore-gitleaks-allow` sigue aplicando a los `.md` |
| La vía aceptada para falsos positivos es `.gitleaksignore` con comentario `# motivo · fecha · quién`; un cambio a `.gitleaks.toml`/`.gitleaksignore` emite `::warning::` y queda en el resumen (C-15) | No bloquea, pero no pasa en silencio. El aviso se calcula sobre `before..sha` cuando `before` es válido y ancestro; si no, sobre el rango desde la base |
| Allowlist de rutas en `.gitleaks.toml`: solo `package-lock\.json$` y `^(front/)?dist/`; allowlist de marcadores **anclada** sobre el secreto (C-16) | `postman/`, `src/data/realData.js`, `Arquitectura/`, `*.md` y `*.example*` se escanean; los falsos positivos se resuelven por huella, no por ruta |
| Reglas `contrasena-texto` y `password-asignado` con `entropy = 2.5` | La documentación en español usa "contraseña:" en prosa; la entropía filtra palabras comunes sin perder `Hola1234`/`Abcd1234` (entropía 3.0) de A-23. La calibración confirma el valor |
| Paso de gitleaks: primero tras el checkout, antes de `setup-node`/`npm ci`, sin `continue-on-error` (C-12); `actions/checkout@v4` con `fetch-depth: 0` y `persist-credentials: false` en los 5 workflows (C-14) | Un `postinstall` no puede alterar el escaneo, `gitleaks dir` no recorre `node_modules`, y el `GITHUB_TOKEN` no queda en `.git/config` |
| Workflow nuevo `secretos-gitleaks.yml` en todo push y `workflow_dispatch`, sin filtro de rutas ni candado de repo; corre en `origin` y en el fork (P4) | Es el único que ve los push solo-docs; no usa secretos. Además ejecuta la prueba de reglas (`probar-reglas.sh`) |
| Pre-commit en `.githooks/pre-commit` (sh POSIX), activado con `git config core.hooksPath .githooks`; **bloquea** si gitleaks no está o es más viejo que la versión de CI, y ante cualquier código ≠ 0 (C-17). Sin variable de escape | Falla cerrado. `--no-verify` queda solo como emergencia documentada, y el CI lo detecta después |
| La versión mínima del hook se lee de `GITLEAKS_VERSION` en `.github/actions/gitleaks/action.yml` | Una sola fuente de verdad para la versión |
| Las pruebas manuales de gitleaks (A-13..A-19) se hacen en una rama descartable de `origin` con secretos falsos; la variante "push forzado" de A-15 **no se ejecuta** | `DESPLIEGUE_AZURE.md` §7 prohíbe `git push --force` a `origin`. El escaneo no usa `event.before`, así que el camino de código es el mismo que el de rama nueva (verificado por revisión) |
| El guard contra `--no-verify` para agentes (C-18) es la tarea **T11, separada**, y requiere aprobación explícita de David | Toca `.claude/settings.json` y `.claude/hooks/`: configuración del harness |
| Sin paquetes npm nuevos | Todo con módulos de Node (`node:fs`, `node:url`, `node:child_process`) y Vitest ya instalado |

## Fuera de alcance

- Pasar la CSP a bloqueante (cambio posterior tras validar en DEV; DT-106). `Permissions-Policy` (DT-116).
- H3b (cookie `HttpOnly`), H9 (OIDC, environments, acciones fijadas a SHA), H10–H13: backlog que registra
  la rama `seg/hardening-back`.
- Configurar `VITE_CAO_PORTAL_URL` (P5: no se configura; DT-108).
- Colector de reportes CSP. Autohospedar Google Fonts (DT-110).
- Reescribir historial o adelantar la base del escaneo más allá de `0b7ce83`.
- Integrar a `develop` o publicar.

## Contratos

Sin endpoints nuevos ni modificados. Postman no aplica. Sin cambios de tipos TS de dominio.

Funciones nuevas (firmas exactas):

```js
// front/scripts/configSwa.mjs (ESM, solo módulos node:)
export const MARCADOR_ORIGEN_API = '__ORIGEN_API__';
/** Valida el valor crudo de VITE_API_URL y devuelve su origen. Lanza Error con mensaje en español (sin el valor). */
export function validarUrlApi(valor) /* : string */;
/** Parsea una política CSP a lista ordenada [[directiva, [fuentes...]], ...] (directivas en minúsculas, sin perder duplicados). */
export function parsearCsp(politica) /* : Array<[string, string[]]> */;
/** Lint de C-04 sobre el objeto ya parseado. Devuelve la lista de errores (vacía = válido). */
export function lintearConfigSwa(config, { conMarcador }) /* : string[] */;
/** C-02: JSON.parse → sustituye el marcador solo en el valor de la cabecera CSP → lint → JSON.stringify(obj, null, 2) + '\n'. Lanza Error si algo falla. */
export function aplicarOrigenApi(textoConfig, urlApi) /* : string */;
```

```ts
// front/src/utils/tokenDeAcceso.ts
/** Si la query trae la clave `token` (aunque vacía o repetida), reemplaza la URL por `/auth` ANTES de
 *  devolver; devuelve el primer valor no vacío o null. Sin la clave, no toca el historial. */
export function tomarTokenDeLaUrl(params: URLSearchParams, historial: Pick<History, 'replaceState'>): string | null;
```

## Datos

Sin cambios de BD. Sin migraciones. La tabla de migraciones de `CLAUDE.md` no cambia.

## Seguridad (controles obligatorios)

| # | Control | Dónde | Cómo se prueba |
|---|---|---|---|
| C-01 (bloq.) | Regex estricta del valor crudo y del origen; rechazar vacío, espacios, `localhost`, `127.*`, IP literal, `*`, `;`, `,`, `'`, `"`, `%`, `@`, `?`, `#`, mayúsculas en host, `http`/`ws` | `configSwa.mjs` → `validarUrlApi` | A-01..A-06 en `configSwa.test.mjs` |
| C-02 (bloq.) | Sustitución sobre JSON parseado, solo en la cabecera CSP; marcador exactamente 1 vez antes y 0 después; escribe solo en `dist/` | `aplicarOrigenApi` + CLI | A-05, A-07 |
| C-03 (bloq.) | URL por `env:` del paso, nunca `${{ }}` dentro de `run:`; validar antes de `npm ci`/build y sustituir después del build, antes del deploy, en el mismo job | 2 workflows del front | Revisión del YAML (etapa 5) + A-01 por CLI |
| C-04 (bloq.) | Lint de la CSP y cabeceras sobre `public/` y sobre la salida | `lintearConfigSwa` | A-08 (mutaciones) + caso positivo sobre el archivo real |
| C-05 | Contenido de la CSP; `connect-src` al final; `wss://…/v1/realtime` | `staticwebapp.config.json` | C-04 + recorrido en DEV sin violaciones |
| C-06 | `X-Frame-Options: DENY`, HSTS `max-age=31536000` exacto | `staticwebapp.config.json` | C-04, A-09b, A-10 |
| C-07 | `tomarTokenDeLaUrl` limpia la URL siempre que exista la clave; sin `console.*` del token ni de `location.href` | `tokenDeAcceso.ts`, `Autenticacion.tsx` | A-11 en `tokenDeAcceso.test.ts` |
| C-08 | Ruta `/auth` con `no-referrer` y `no-store` | `staticwebapp.config.json` | Lint (T2) + A-09b, A-12 |
| C-09 | `ventana.opener = null` antes de navegar al SAS | `adjuntoArchivo.ts` | Revisión + en DEV `window.opener === null` en la pestaña |
| C-10 (bloq.) | Rango `SHA_ACTUAL --not GITLEAKS_BASE_SHA`; SHAs validados `^[0-9a-f]{40}$`; falla si la base no existe o no es ancestro; imprime commits escaneados | `escanear.sh` | A-13, A-14, A-15 (rama nueva), A-16 |
| C-11 (bloq.) | Binario fijado, `sha256sum -c` antes de `tar`, solo el miembro `gitleaks`, ruta absoluta, versión comprobada; sin `uses:` de terceros en la acción | `action.yml`, `escanear.sh` | A-17 |
| C-12 (bloq.) | Primer paso tras checkout; sin `continue-on-error` ni `|| true`; `--exit-code 1` | 4 workflows de deploy | Revisión + A-13 |
| C-13 (bloq.) | `--redact` en todas las invocaciones; sin `--report-path`, sin `upload-artifact` del reporte, sin `set -x`, sin imprimir líneas del diff | acción, hook, `probar-reglas.sh` | A-13 (log con `REDACTED`), A-20 |
| C-14 | `permissions: {}` + `contents: read` en `secretos-gitleaks.yml`; `persist-credentials: false` en los 5; gitleaks nunca en un job con `id-token: write` ni secretos en `env:` | workflows | A-24 (revisión) |
| C-15 | `--ignore-gitleaks-allow` en todo; rechazo del marcador en líneas nuevas no-`.md`; aviso si cambian `.gitleaks.toml`/`.gitleaksignore`; huellas comentadas | `escanear.sh`, `.gitleaksignore` | A-18, A-19 |
| C-16 | Allowlist anclada; `password-en-json` insensible a mayúsculas con prefijos/sufijos; sin `clave`; rutas solo lockfile/dist; calibración en clon limpio | `.gitleaks.toml` | A-21..A-23 en `probar-reglas.sh` + calibración (T5) |
| C-17 | Hook falla cerrado (sin gitleaks, versión vieja, config ausente, código ≠ 0); `cd` a la raíz; modo `100755` verificado en CI; `.gitattributes` LF; sin variable de escape | `.githooks/pre-commit`, `.gitattributes`, `escanear.sh` | A-20 (manual) + chequeo de modo en CI |
| C-18 | Agentes no pueden saltar el hook | `.claude/hooks/proteger-git.js`, `.claude/settings.json` | A-25 — **T11, requiere aprobación de David** |
| C-19 | Procedimiento ante hallazgo real (rotar primero; no reescribir historia) | `DESPLIEGUE_AZURE.md` | Revisión de docs |

## UX (resumen para implementar)

Sin cambios de UI.

## Tareas

Orden de commits: T1–T9 en commits de código (uno o varios, `feat:`/`fix:`/`ci:`), T10 en un commit de
docs aparte, T11 en un commit propio solo si David la aprueba.

### T1 — Cabeceras de la Static Web App
- **Archivos**: modificar `front/public/staticwebapp.config.json`
- **Qué hacer**: dejar el archivo exactamente con esta estructura (la CSP es una sola cadena; aquí se
  muestra completa):
  ```json
  {
    "navigationFallback": { …sin cambios… },
    "globalHeaders": {
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Strict-Transport-Security": "max-age=31536000",
      "Content-Security-Policy-Report-Only": "default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob: https://stiboprd.blob.core.windows.net; media-src 'self' blob:; worker-src 'self' blob:; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; connect-src 'self' __ORIGEN_API__ https://planogramasstorage.blob.core.windows.net wss://api.openai.com/v1/realtime"
    },
    "routes": [
      {
        "route": "/auth",
        "rewrite": "/index.html",
        "headers": { "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" }
      },
      { "route": "/assets/*", "headers": { "Cache-Control": "public, max-age=31536000, immutable" } },
      { "route": "/index.html", "headers": { "Cache-Control": "no-cache" } }
    ]
  }
  ```
  `/auth` va primero en `routes`. No agregar `<meta http-equiv="Content-Security-Policy">` a `front/index.html`.
- **Criterios de aceptación**:
  - [ ] JSON válido; `connect-src` es la última directiva; `__ORIGEN_API__` aparece una sola vez.
  - [ ] Pasa `lintearConfigSwa(config, { conMarcador: true })` sin errores (prueba de T2).
- **Pruebas**: cubiertas en T2 (caso positivo sobre el archivo real).
- **Depende de**: —

### T2 — Script `configSwa.mjs`: validación, lint y sustitución
- **Archivos**: crear `front/scripts/configSwa.mjs` · crear `front/scripts/configSwa.test.mjs`
- **Qué hacer**:
  1. `validarUrlApi(valor)` (C-01):
     - Si `typeof valor !== 'string'` o `valor === ''` → error "VITE_API_URL no está definida". Sin `trim`.
     - Valor crudo contra `/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?(\/[A-Za-z0-9._~\/-]*)?$/`.
     - `const origen = new URL(valor).origin` (si lanza, error) y validar `origen` contra
       `/^https:\/\/[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$/`.
     - Rechazar host IPv4 literal (`/^\d+(\.\d+){3}$/` sobre `new URL(valor).hostname`), `127.*` y
       cualquier host que sea o termine en `localhost`.
     - Los mensajes de error **no** incluyen el valor recibido. Devuelve `origen`.
  2. `parsearCsp(politica)`: `split(';')`, `trim`, descartar vacíos, separar por espacios; directiva en
     minúsculas; conserva el orden y los duplicados.
  3. `lintearConfigSwa(config, { conMarcador })` (C-04) devuelve `string[]` de errores; verifica:
     - `globalHeaders` tiene **exactamente una** de `Content-Security-Policy` / `Content-Security-Policy-Report-Only`.
     - Sin directivas duplicadas.
     - Valores exactos: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
       `form-action 'self'`, `frame-ancestors 'none'`, `frame-src 'none'`.
     - Ninguna fuente contiene `*`; ninguna fuente es `https:`, `http:`, `wss:` o `ws:`; ninguna empieza
       por `http://` o `ws://`; `data:` solo en `img-src`; `blob:` solo en `img-src`, `media-src`, `worker-src`.
     - Ninguna directiva contiene `'unsafe-eval'`, `'wasm-unsafe-eval'`, `'unsafe-hashes'`, `'strict-dynamic'`;
       `'unsafe-inline'` solo en `style-src-attr`.
     - `connect-src` existe y es la **última** directiva.
     - Con `conMarcador: true`: el marcador aparece exactamente una vez en toda la política y está en
       `connect-src`. Con `conMarcador: false`: el marcador no aparece en ninguna parte de
       `JSON.stringify(config)` y `connect-src` contiene al menos una fuente que cumple la regex de origen
       de C-01 distinta de las fijas.
     - Cabeceras exactas: `X-Frame-Options: DENY`, `Strict-Transport-Security: max-age=31536000`,
       `X-Content-Type-Options: nosniff`.
     - La ruta `/auth` existe con `Referrer-Policy: no-referrer` y `Cache-Control: no-store`.
  4. `aplicarOrigenApi(textoConfig, urlApi)` (C-02): `const origen = validarUrlApi(urlApi)`; contar el
     marcador en `textoConfig` (≠ 1 → error); `JSON.parse` (falla → error); localizar la clave CSP
     presente; si el marcador no está en ese valor → error; reemplazarlo **solo en ese valor**;
     `lintearConfigSwa(obj, { conMarcador: false })` (errores → Error con la lista); devolver
     `JSON.stringify(obj, null, 2) + '\n'`.
  5. CLI, solo si `import.meta.url === pathToFileURL(process.argv[1]).href`:
     - `node scripts/configSwa.mjs validar` → `validarUrlApi(process.env.VITE_API_URL)`; imprime
       `configSwa: VITE_API_URL válida (origen <origen>)`.
     - `node scripts/configSwa.mjs aplicar [ruta]` → ruta por defecto
       `fileURLToPath(new URL('../dist/staticwebapp.config.json', import.meta.url))`; si no existe →
       error; calcula el texto nuevo **antes** de escribir; escribe solo si todo pasó; imprime el origen.
     - Rechaza cualquier ruta que no termine en `dist/staticwebapp.config.json` (normalizando `\`), para
       no escribir nunca sobre `public/`.
     - Todo error: `console.error('configSwa: ' + err.message)` y `process.exit(1)`; sin stack, sin `set -x`.
- **Criterios de aceptación**:
  - [ ] `cd front && npm test` ejecuta `scripts/configSwa.test.mjs` (aparece en la salida de Vitest).
  - [ ] `npm run lint` pasa (oxlint también revisa `scripts/`).
  - [ ] Sin dependencias nuevas.
- **Pruebas** (`front/scripts/configSwa.test.mjs`, Vitest):
  - A-01: `validarUrlApi(undefined)`, `''`, `'  '` lanzan. CLI `validar` con `VITE_API_URL=''` vía
    `spawnSync(process.execPath, [ruta, 'validar'], { env: { PATH: process.env.PATH, VITE_API_URL: '' } })` → `status !== 0`.
  - A-02: `http://api.x.net/api/v1`, `ws://api.x.net`, `https://localhost:3000/api/v1`, `https://127.0.0.1/api` lanzan.
  - A-03: `https://api.x.net;frame-ancestors`, `https://api.x.net%3Bscript-src`, `https://api.x.net/api v1` lanzan.
  - A-04: `https://*.azurewebsites.net/api/v1` lanza.
  - A-05: `https://a"b.com`, `https://a.com,b.com`, `https://a.com'unsafe-inline'`, `HTTPS://API.X.NET` lanzan;
    `aplicarOrigenApi` con cada uno lanza y nunca devuelve texto.
  - A-06: `https://u:p@api.x.net/api/v1`, `https://api.x.net/api?x=1`, `https://api.x.net/api#f` lanzan.
  - A-07: `aplicarOrigenApi` sobre una config sin marcador, con dos marcadores, y con el marcador fuera
    de la CSP (p. ej. en `Referrer-Policy`) lanza.
  - A-08: partiendo del archivo real (`../public/staticwebapp.config.json`), cada mutación produce al
    menos un error de `lintearConfigSwa`: `script-src 'self' 'unsafe-inline'`; `connect-src https:` (reemplazando
    la directiva); `img-src *`; `default-src 'self' data:`; `worker-src data:`; quitar `frame-ancestors`;
    `frame-ancestors` duplicado; HSTS `max-age=31536000; includeSubDomains`; sin `X-Frame-Options`;
    `connect-src` movido antes de `frame-ancestors`; ambas cabeceras CSP presentes; sin la ruta `/auth`.
  - A-09: `aplicarOrigenApi(textoReal, 'https://planogramas-api-dev-xxx.azurewebsites.net/api/v1')` →
    `connect-src 'self' https://planogramas-api-dev-xxx.azurewebsites.net https://planogramasstorage…` como
    última directiva, sin `/api/v1`, y el resultado pasa el lint sin marcador.
  - Positivo: el archivo real pasa `lintearConfigSwa(…, { conMarcador: true })`; `front/index.html` no
    contiene `http-equiv="Content-Security-Policy"` (insensible a mayúsculas).
  - CLI `aplicar` sobre un archivo temporal `…/dist/staticwebapp.config.json` en `os.tmpdir()`: con URL
    inválida, `status !== 0` y el archivo queda byte a byte igual; con URL válida, el archivo queda sustituido.
    `aplicar` con una ruta que no termina en `dist/staticwebapp.config.json` → `status !== 0`.
- **Depende de**: T1

### T3 — Token de acceso fuera de la URL (H3a)
- **Archivos**: crear `front/src/utils/tokenDeAcceso.ts` · crear `front/src/utils/tokenDeAcceso.test.ts` ·
  modificar `front/src/pages/Autenticacion/Autenticacion.tsx`
- **Qué hacer**:
  - `tomarTokenDeLaUrl(params, historial)` (firma en Contratos): si `!params.has('token')` → `return null`
    sin tocar el historial. Si la tiene → `historial.replaceState(null, '', '/auth')` y luego devolver el
    primer valor no vacío de `params.getAll('token')` o `null`. Sin `console.*`.
  - En `Autenticacion.tsx`, reemplazar las líneas 28-35 por
    `const token = tomarTokenDeLaUrl(params, window.history);` seguido del `if (!token) { setError(...); return; }`
    actual. Se elimina el `window.history.replaceState` suelto (ahora está dentro de la función); se
    conserva el comentario de por qué.
- **Criterios de aceptación**:
  - [ ] `?token=` (vacío) deja la URL en `/auth` y muestra "No se recibió un token de acceso.".
  - [ ] Ningún mensaje de error ni log incluye el token o `location.href`.
- **Pruebas** (`tokenDeAcceso.test.ts`, A-11), con un `historial` falso que registra llamadas y un arreglo
  de eventos para el orden:
  - `?token=abc` → `replaceState(null, '', '/auth')` llamado una vez antes de devolver `'abc'`.
  - `?token=` → `replaceState` llamado; devuelve `null`.
  - `?token=a&x=1` → la URL pasada a `replaceState` es exactamente `'/auth'`; devuelve `'a'`.
  - `?token=&token=b` → devuelve `'b'`; `replaceState` llamado.
  - `?x=1` y `''` → `replaceState` no llamado; devuelve `null`.
- **Depende de**: —

### T4 — `abrirAdjunto` sin `opener` (C-09)
- **Archivos**: modificar `front/src/utils/adjuntoArchivo.ts` (rama `else if (ventana)`, ~línea 57)
- **Qué hacer**: `ventana.opener = null;` inmediatamente antes de `ventana.location.href = url;`, con un
  comentario de una línea (evita que la pestaña del SAS controle a la app).
- **Criterios de aceptación**:
  - [ ] `npx tsc -b` y `npm run lint` pasan.
  - [ ] En DEV, en la pestaña del adjunto abierto, `window.opener === null` (verificación manual).
- **Pruebas**: revisión del diff (es manipulación de DOM; no hay jsdom).
- **Depende de**: —

### T5 — Configuración de gitleaks y calibración
- **Archivos**: crear `.gitleaks.toml` · crear `.gitleaksignore`
- **Qué hacer**:
  1. Instalar localmente la versión elegida para CI (la última 8.x estable en
     `https://github.com/gitleaks/gitleaks/releases`; anotarla en T6). Confirmar con `gitleaks --help`
     que existen el subcomando `git` (con `--pre-commit`, `--staged`, `--log-opts`), `dir`,
     `--ignore-gitleaks-allow`, `--redact`, `--no-banner`, `--exit-code`. Usar la sintaxis de
     allowlist de esa versión (`[[allowlists]]` o `[allowlist]`).
  2. `.gitleaks.toml`:
     - `[extend] useDefault = true`.
     - Allowlist global: rutas `package-lock\.json$` y `^(front/)?dist/`; expresiones sobre el **secreto**
       (`regexTarget = "secret"` o equivalente): `(?i)^(<[^>]*>|\{\{[^}]*\}\}|\$\{[^}]*\}|\*{3,}|changeme|x{3,})?$`
       (el `?` final cubre la cadena vacía).
     - Reglas propias (cada una con `keywords`):
       1. `password-en-json`: `(?i)"[a-z0-9_]*(password|passwd|pwd|contrase(ñ|n)a)[a-z0-9_]*"\s*:\s*"([^"]{4,})"`, `secretGroup = 3`
          (ajustar al grupo del valor), keywords `password`, `passwd`, `pwd`, `contrase`. **No** incluir `clave`.
       2. `contrasena-texto`: `(?i)contrase(ñ|n)a\s*[:=]\s*["']?([^\s"'<>{}]{4,})`, grupo del valor, keyword `contrase`, `entropy = 2.5`.
       3. `password-asignado`: `(?i)\b(password|pwd)\s*=\s*([^;'"\s]{4,})`, grupo 2, keywords `password`, `pwd`, `entropy = 2.5`.
       4. `azure-storage-account-key`: `AccountKey=([A-Za-z0-9+/]{86}==)`, keyword `accountkey`.
       5. `azure-sas-firma`: `[?&]sig=([A-Za-z0-9%+/]{30,}(=|%3D){0,2})`, keyword `sig=`.
       6. `n8n-webhook`: `https://[a-z0-9-]+\.app\.n8n\.cloud/webhook/[^\s"'<>]+`, keyword `n8n.cloud`.
     - Ningún comentario del archivo contiene el literal del marcador de excepción en línea de gitleaks.
  3. Calibración en un **clon limpio** (`git clone` a una carpeta temporal fuera del repo; nunca sobre la
     copia de trabajo, que tiene `back/.env`):
     - `gitleaks dir . --config .gitleaks.toml --redact --no-banner --ignore-gitleaks-allow -v`
     - `gitleaks git . --log-opts="HEAD --not 0b7ce83d4287972c28ddc11be03db3599120be06" --config .gitleaks.toml --redact --no-banner --ignore-gitleaks-allow -v`
     - Ambos en verde. Cada hallazgo se corrige o se acepta en `.gitleaksignore` con la línea anterior
       `# motivo · AAAA-MM-DD · quién`. Falsos positivos esperables (01 §7.4): `back/conexion.prod.example.json`
       (cubierto por la allowlist), `postman/postman/environments/LOCAL.environment.yaml`,
       `n8n/planograma-vision-workflow.json`, nombres de secrets `AZUREAPPSERVICE_*` en workflows, prosa con "contraseña".
     - Solo para conocer el ruido (no se corrige): `gitleaks git` del historial completo; anotar el conteo.
- **Criterios de aceptación**:
  - [ ] Ambos escaneos de calibración en verde sobre el clon limpio.
  - [ ] En `04_desarrollo.md` (o la nota de entrega): versión elegida, número de huellas aceptadas y motivo
    de cada una, conteo de hallazgos del historial completo.
  - [ ] Sin exclusiones por ruta distintas de las dos de arriba.
- **Pruebas**: A-21..A-23 se automatizan en T6 (`probar-reglas.sh`); ejecutarlo localmente aquí.
- **Depende de**: —

### T6 — Acción compuesta de gitleaks
- **Archivos**: crear `.github/actions/gitleaks/action.yml` · crear `.github/actions/gitleaks/escanear.sh` ·
  crear `.github/actions/gitleaks/probar-reglas.sh`
- **Qué hacer**:
  1. `action.yml` (`runs.using: composite`, **sin ningún `uses:`**):
     - `inputs.probar-reglas` (default `'false'`).
     - Un paso `shell: bash`, `run: bash "$GITHUB_ACTION_PATH/escanear.sh"`, con `env:` literales
       `GITLEAKS_VERSION: "<ver>"`, `GITLEAKS_SHA256: "<sha256 de gitleaks_<ver>_linux_x64.tar.gz copiado del checksums.txt oficial>"`,
       `GITLEAKS_BASE_SHA: "0b7ce83d4287972c28ddc11be03db3599120be06"`, y por expresión:
       `SHA_ACTUAL: ${{ github.sha }}`, `SHA_ANTERIOR: ${{ github.event.before }}`,
       `PUSH_FORZADO: ${{ github.event.forced }}`, `PROBAR_REGLAS: ${{ inputs.probar-reglas }}`.
       La línea `GITLEAKS_VERSION:` va sola en su línea con el formato `GITLEAKS_VERSION: "8.x.y"` (el hook la lee).
     - Comentario en el YAML: cómo actualizar versión+hash y la base (remite a `DESPLIEGUE_AZURE.md`).
  2. `escanear.sh` (`#!/usr/bin/env bash`, `set -euo pipefail`, sin `set -x`):
     1. Validar `SHA_ACTUAL` y `GITLEAKS_BASE_SHA` con `^[0-9a-f]{40}$`; si no → `::error::` y `exit 1`.
     2. `git cat-file -e "$GITLEAKS_BASE_SHA^{commit}"` y `git merge-base --is-ancestor "$GITLEAKS_BASE_SHA" "$SHA_ACTUAL"`;
        si cualquiera falla → `::error::` (checkout superficial, historia reescrita o base mal puesta) y `exit 1`.
     3. Descarga en un directorio nuevo `DIR=$(mktemp -d "$RUNNER_TEMP/gitleaks.XXXXXX")`:
        `curl --proto '=https' --tlsv1.2 -fsSL -o "$DIR/gitleaks.tar.gz" "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"`;
        `echo "${GITLEAKS_SHA256}  $DIR/gitleaks.tar.gz" | sha256sum -c -` **antes** de extraer;
        `tar -xzf "$DIR/gitleaks.tar.gz" -C "$DIR" gitleaks`; `BIN="$DIR/gitleaks"`; comprobar que la salida
        de `"$BIN" version` (sin `v` inicial) es igual a `$GITLEAKS_VERSION`, si no `exit 1`. Siempre por ruta absoluta.
     4. Modo del hook (C-17): `git ls-files -s .githooks/pre-commit` debe empezar por `100755`; si no → `::error::` y `exit 1`.
     5. `COMMITS=$(git rev-list --count "$SHA_ACTUAL" --not "$GITLEAKS_BASE_SHA")`; imprimir
        `gitleaks: $COMMITS commits escaneados desde la base`; si `COMMITS = 0` y `SHA_ACTUAL != GITLEAKS_BASE_SHA` → `exit 1`.
     6. Si `PUSH_FORZADO = true` → `::warning::` citando la prohibición de `DESPLIEGUE_AZURE.md` §7 (el escaneo sigue igual).
     7. Flags comunes `FLAGS=(--config .gitleaks.toml --redact --no-banner --exit-code 1 --ignore-gitleaks-allow -v)`:
        `"$BIN" git . --log-opts="$SHA_ACTUAL --not $GITLEAKS_BASE_SHA" "${FLAGS[@]}"` y luego `"$BIN" dir . "${FLAGS[@]}"`.
        Sin `--report-path`.
     8. Rechazo del marcador (C-15): construir el literal sin escribirlo en el fuente
        (`MARCA="gitleaks"':allow'`); recorrer `git log -p --no-color --format= "$SHA_ACTUAL" --not "$GITLEAKS_BASE_SHA" -- . ':(exclude)*.md'`
        con `awk` que recuerde el archivo de la última línea `+++ b/…` y, para líneas que empiecen por `+`
        (no `+++`) y contengan `MARCA`, imprima **solo el nombre del archivo**. Si hay alguno → `::error::`
        con los archivos (sin contenido de líneas) y `exit 1`.
     9. Aviso de configuración (C-15): rango del aviso = `SHA_ANTERIOR..SHA_ACTUAL` si `SHA_ANTERIOR` cumple
        la regex de 40 hex, no es todo ceros, existe y es ancestro de `SHA_ACTUAL`; si no, el rango desde la base.
        `git diff --name-only <rango> -- .gitleaks.toml .gitleaksignore`; si hay archivos → `::warning::` y una
        línea en `$GITHUB_STEP_SUMMARY`.
     10. Si `PROBAR_REGLAS = true` → `bash "$GITHUB_ACTION_PATH/probar-reglas.sh" "$BIN"`.
  3. `probar-reglas.sh "$BIN"` (A-18, A-21..A-23): crea `T=$(mktemp -d)` fuera del repo, escribe un archivo por
     caso **construyendo los valores por concatenación** (para que el propio script no dispare gitleaks en
     `gitleaks dir .`), corre `"$BIN" dir "$T/<caso>" --config "$RAIZ/.gitleaks.toml" --redact --no-banner --ignore-gitleaks-allow --exit-code 1`
     y compara con lo esperado. Casos:
     - No detecta: campo de contraseña de JSON con valor marcador (`<…>`, `${…}`) y un campo `clave` con un código de producto.
     - Detecta: campo de contraseña de JSON con valor ficticio que contiene `xxx`, con mayúscula inicial y con prefijo `DB_`;
       "Contraseña" con dos puntos y un valor (en un `.md`); una cadena de conexión con `Password` y valor; una línea dotenv
       `DB_…=valor`; una clave de cuenta de Storage aleatoria; y una asignación de contraseña seguida del marcador de excepción
       (debe detectar por `--ignore-gitleaks-allow`). Los valores concretos viven en `probar-reglas.sh`, armados por concatenación.
     - Imprime solo `OK <caso>` / `FALLA <caso>`; termina con `exit 1` si algún caso no coincide.
- **Criterios de aceptación**:
  - [ ] `bash .github/actions/gitleaks/probar-reglas.sh "$(command -v gitleaks)"` pasa localmente (Git Bash).
  - [ ] `gitleaks dir .` sobre el clon limpio sigue en verde con los dos `.sh` nuevos.
  - [ ] Ningún archivo de `.github/` contiene el literal del marcador de excepción.
- **Pruebas**: `probar-reglas.sh` (automatizada en CI vía T7); A-13..A-17 manuales (Verificación final).
- **Depende de**: T5

### T7 — Workflow `secretos-gitleaks.yml`
- **Archivos**: crear `.github/workflows/secretos-gitleaks.yml`
- **Qué hacer**:
  ```yaml
  name: Escaneo de secretos (gitleaks)
  on:
    push:
    workflow_dispatch:
  permissions: {}
  jobs:
    gitleaks:
      runs-on: ubuntu-latest
      timeout-minutes: 10
      permissions:
        contents: read
      steps:
        - uses: actions/checkout@v4
          with:
            fetch-depth: 0
            persist-credentials: false
        - uses: ./.github/actions/gitleaks
          with:
            probar-reglas: 'true'
  ```
  Sin `if: github.repository` (corre en `origin` y en el fork), sin `secrets.*`, sin `env:` de job.
  Comentario de cabecera en español: qué hace y por qué no tiene filtro de rutas.
- **Criterios de aceptación**:
  - [ ] En `origin`, al empujar la rama, el job queda en verde con el conteo de commits en el log.
- **Pruebas**: A-13..A-19, A-24 (Verificación final).
- **Depende de**: T6

### T8 — Los 4 workflows de despliegue
- **Archivos**: modificar `.github/workflows/develop_planogramas-front-dev.yml`,
  `.github/workflows/main_planogramas-front-prod.yml`, `.github/workflows/develop_planogramas-api-dev.yml`,
  `.github/workflows/main_planogramas-api-prod.yml`
- **Qué hacer**:
  - En los 4: `actions/checkout@v4` con `with: { fetch-depth: 0, persist-credentials: false }`; inmediatamente
    después, `- name: Escaneo de secretos (gitleaks)` con `uses: ./.github/actions/gitleaks` (sin `with:`),
    antes de `setup-node`. Sin `continue-on-error`. No tocar los jobs `deploy` de la API (ya tienen `needs: build`).
  - En los 2 del front, entre `setup-node` y el paso de `npm ci`:
    ```yaml
    - name: Validar VITE_API_URL
      working-directory: front
      env:
        VITE_API_URL: ${{ vars.VITE_API_URL_DEV }}   # en PROD: vars.VITE_API_URL
      run: node scripts/configSwa.mjs validar
    ```
    y entre el paso de build y `Azure/static-web-apps-deploy`:
    ```yaml
    - name: Origen de la API en la CSP de la Static Web App
      working-directory: front
      env:
        VITE_API_URL: ${{ vars.VITE_API_URL_DEV }}   # en PROD: vars.VITE_API_URL
      run: node scripts/configSwa.mjs aplicar
    ```
    Nunca `${{ vars.… }}` dentro de `run:`. Actualizar el comentario de cabecera ("Requiere") mencionando que
    `VITE_API_URL*` también alimenta la CSP y debe ser `https://<host>/…` sin comodines.
  - No cambiar nada más (p. ej. `setup-node@v3` de PROD es DT-09, fuera de alcance).
- **Criterios de aceptación**:
  - [ ] En ningún job que ejecuta gitleaks hay `id-token: write` ni secretos en `env:` (A-24).
  - [ ] Los 5 workflows tienen `persist-credentials: false` y `fetch-depth: 0`.
  - [ ] Los dos fronts quedan idénticos salvo nombres de secret/variable/rama (comparar con `diff`).
- **Pruebas**: revisión de YAML (etapa 5); ejecución real al publicar a DEV.
- **Depende de**: T2, T6

### T9 — Hook de pre-commit
- **Archivos**: crear `.githooks/pre-commit` · crear `.gitattributes`
- **Qué hacer**:
  - `.gitattributes`: `.githooks/* text eol=lf` y `*.sh text eol=lf`.
  - `.githooks/pre-commit` (`#!/bin/sh`, POSIX, sin bashismos, sin `set -x`):
    1. `RAIZ=$(git rev-parse --show-toplevel) || exit 1; cd "$RAIZ" || exit 1`.
    2. Si `! command -v gitleaks >/dev/null 2>&1` → mensaje en español a stderr: que el commit se bloqueó,
       cómo instalar (`winget install Gitleaks.Gitleaks` o el zip oficial de releases), versión mínima, y
       `exit 1`.
    3. Versión mínima: `sed` sobre `.github/actions/gitleaks/action.yml` para extraer el valor de
       `GITLEAKS_VERSION:`; si sale vacío → `exit 1` con mensaje. Versión local: `gitleaks version`, quitando
       una `v` inicial. Comparar por componentes numéricos con `awk` (no `sort -V`); si local < mínima → `exit 1` con mensaje.
    4. Si no existe `.gitleaks.toml` → `exit 1` con mensaje.
    5. `if ! gitleaks git --pre-commit --staged --redact --no-banner --ignore-gitleaks-allow --config .gitleaks.toml .; then`
       mensaje en español (quitar el secreto del archivo y del stage; si salió del equipo, rotarlo; si es falso
       positivo, agregar la huella a `.gitleaksignore` con `# motivo · fecha · quién`; `--no-verify` solo en
       emergencia y el CI lo detectará) y `exit 1`; `fi`.
    6. Sin variable de entorno para saltarlo.
  - Bit ejecutable en el índice: `git update-index --chmod=+x .githooks/pre-commit`.
- **Criterios de aceptación**:
  - [ ] `git ls-files -s .githooks/pre-commit` muestra `100755`; `git ls-files --eol .githooks/pre-commit` muestra `i/lf`.
  - [ ] Con `git config core.hooksPath .githooks`, un commit normal pasa.
- **Pruebas** (A-20, manual en Git Bash, con secretos **falsos** y sin dejar commits):
  - Archivo con una clave de cuenta de Storage falsa (generada al momento) en stage → commit bloqueado, mensaje en español, valor `REDACTED`.
  - `PATH` sin gitleaks (p. ej. `PATH=/usr/bin git commit …`) → bloqueado con instrucciones.
  - Renombrar temporalmente `.gitleaks.toml` → bloqueado.
- **Depende de**: T5, T6 (lee la versión de `action.yml`)

### T10 — Documentación (commit de docs aparte)
- **Archivos**: modificar `Arquitectura/DESPLIEGUE_AZURE.md`, `CLAUDE.md`, `Arquitectura/ESTRUCTURA_FRONTEND.md`,
  `Arquitectura/DEUDA_TECNICA.md`
- **Qué hacer**:
  - `DESPLIEGUE_AZURE.md`:
    - §2 (Preparación, una vez por clon): instalar gitleaks (versión ≥ la de `action.yml`) y
      `git config core.hooksPath .githooks`; el hook bloquea si gitleaks falta.
    - §5: agregar `secretos-gitleaks.yml` (todo push, ambos repos) y que los 4 de deploy escanean primero;
      un rojo de gitleaks no despliega.
    - §6 Frontend: `VITE_API_URL*` también se escribe en la CSP; formato exigido (`https://host[:puerto]/ruta`,
      sin comodines ni query); el deploy falla si la variable falta o no cumple.
    - Sección nueva "Cabeceras de seguridad (CSP)": la política vive en `front/public/staticwebapp.config.json`
      con `__ORIGEN_API__`; `configSwa.mjs` la completa en `dist/`; cómo agregar un origen (editar el JSON y
      correr `npm test`); **paso Report-Only → bloqueante**: tras recorrer en DEV login CAO, lienzo, captura,
      adjuntos (subir, abrir, descargar), voz y excel sin violaciones en consola, renombrar la clave a
      `Content-Security-Policy` (el lint y el script ya la aceptan) y publicar; verificación con `curl -sI`
      de `/`, `/auth?token=x`, una ruta de fallback y un asset.
    - Sección nueva "Escaneo de secretos (gitleaks)": qué escanea (rango desde `GITLEAKS_BASE_SHA` + árbol),
      cómo **actualizar versión y hash** (tomar `checksums.txt` oficial, commit propio), cómo **adelantar
      `GITLEAKS_BASE_SHA`** (solo a un commit de `develop` publicado en `origin` y en el fork, ancestro de
      todas las ramas vivas, tras correr la calibración en clon limpio; commit propio, visible en el diff),
      cómo aceptar un falso positivo (huella en `.gitleaksignore` con comentario), que el marcador de excepción
      en línea no sirve (`--ignore-gitleaks-allow`) y **procedimiento ante hallazgo real** (C-19): rotar primero
      (Azure, CAO, OpenAI, n8n), no reescribir historia en el fork (§7), después decidir si se acepta huella.
    - §7: agregar "`git commit --no-verify` salvo emergencia documentada".
  - `CLAUDE.md`, sección Comandos: línea `git config core.hooksPath .githooks   # una vez por clon: pre-commit con gitleaks (requiere gitleaks instalado)`
    y una frase: "Nunca usar `git commit --no-verify`; si el hook bloquea, resolver el hallazgo."
  - `ESTRUCTURA_FRONTEND.md`: en el árbol, `scripts/configSwa.mjs  # CSP de la SWA: valida VITE_API_URL y completa el origen en dist/`;
    en Testing, que las pruebas de `scripts/*.test.mjs` también corren con Vitest.
  - `DEUDA_TECNICA.md`: filas en la tabla (en orden numérico; Detectada `2026-12-02 · plan 2026-12-02-hardening-front-ci`, Estado `Abierta`) y una sección de detalle "### DT-106 a DT-110 y DT-116 a DT-119 — Hardening front y CI" que diga que **DT-109 no se asignó** (C-09 lo resolvió en el mismo plan):

    | ID | Título | Severidad | Área |
    |---|---|---|---|
    | DT-106 | CSP en Report-Only sin colector (`report-to`): las violaciones solo se ven en consola; pasar a bloqueante es un paso manual pendiente | Media | front · despliegue |
    | DT-107 | El pre-commit es opcional por clon (`core.hooksPath`); un clon sin activarlo empuja secretos a `origin` y el CI los ve tarde | Media | repo · CI |
    | DT-108 | `VITE_CAO_PORTAL_URL` no se configura en los workflows (decisión 2026-12-02): el botón para volver a CAO no aparece en DEV/PROD; revisar si el enlace al portal se necesita y, si sí, configurarla | Baja | front · despliegue |
    | DT-110 | La CSP depende de hosts de terceros (Stibo vía CATI, OpenAI, Google Fonts): un cambio de CDN rompe imágenes/voz con la CSP bloqueante; autohospedar las fuentes | Baja | front |
    | DT-116 | Sin `Permissions-Policy` (solo se necesita `microphone=(self)`); no tiene modo Report-Only: probar en móvil con `<input capture>` antes de aplicarla | Baja | front |
    | DT-117 | `.gitleaks.toml`/`.gitleaksignore` se leen del mismo commit escaneado: quien empuja puede debilitarlos en el mismo push (solo hay aviso); sin CODEOWNERS ni rama protegida en el fork personal; resolver con H9 | Media | CI |
    | DT-118 | La base del escaneo (`GITLEAKS_BASE_SHA`) deja fuera el historial previo con la URL de n8n (no reescrito por decisión de David); si se rota o retira el webhook, documentarlo y considerar adelantar la base o escanear todo con huella | Baja | CI |
    | DT-119 | El JWT de CAO sigue en `localStorage` y la CSP es Report-Only: hasta pasar a bloqueante, un XSS lo lee sin barrera; encadenar DT-106 con H3b | Media | front |
- **Criterios de aceptación**:
  - [ ] Ningún doc contiene secretos, URLs reales de n8n ni hosts de la SWA que no estén ya documentados.
  - [ ] Los IDs no chocan con los de `seg/hardening-back` (DT-105, DT-111..DT-115 y los que asigne a H3b/H9–H13; ver Riesgos).
- **Pruebas**: revisión.
- **Depende de**: T1–T9

### T11 — Guard para agentes contra `--no-verify` (C-18) · **REQUIERE APROBACIÓN EXPLÍCITA DE DAVID**
> Cambia la configuración del harness de Claude Code (`.claude/settings.json`, `.claude/hooks/`). No se
> implementa hasta que David lo apruebe por escrito en la conversación; va en un commit propio, separado de T1–T10.
- **Archivos**: crear `.claude/hooks/proteger-git.js` · crear `.claude/hooks/proteger-git.test.js` ·
  modificar `.claude/settings.json` (agregar en `hooks.PreToolUse` una entrada `matcher: "Bash"` con
  `node "$CLAUDE_PROJECT_DIR/.claude/hooks/proteger-git.js"`, `timeout: 10`, sin tocar las existentes)
- **Qué hacer**:
  - CommonJS, mismo estilo que `proteger-archivos.js` (lee `tool_input.command` del stdin; motivo por stderr y `exit 2`).
  - Función pura exportada `evaluarComando(comando: string, hooksPathActual: string | null): string | null`
    (motivo de bloqueo o `null`). Bloquea si en cualquier segmento del comando (separar por `&&`, `||`, `;`, `|`, saltos de línea):
    - es `git … commit …` con `--no-verify` o una opción corta agrupada que contenga `n` (`-n`, `-nm`, `-anm`);
    - usa `git -c core.hooksPath=…` o `git config [--local|--global|…] core.hooksPath <valor>` con valor ≠ `.githooks`,
      o `git config --unset core.hooksPath`;
    - es `git commit` y `hooksPathActual !== '.githooks'` (motivo: correr `git config core.hooksPath .githooks`).
  - El script principal obtiene `hooksPathActual` con `execFileSync('git', ['config', '--get', 'core.hooksPath'])`
    (vacío → `null`) solo si el comando contiene `commit`.
  - Si el JSON de entrada no parsea → `exit 0` (igual que el hook existente).
- **Criterios de aceptación**:
  - [ ] `node --test .claude/hooks/proteger-git.test.js` pasa.
  - [ ] Las entradas existentes de `settings.json` quedan intactas.
- **Pruebas** (`proteger-git.test.js`, `node:test`): bloquea `git commit -m "x" --no-verify`, `git commit -nm "x"`,
  `git add . && git commit --no-verify -m x`, `git -c core.hooksPath=/dev/null commit -m x`,
  `git config core.hooksPath .git/hooks`, `git config --unset core.hooksPath`, y `git commit -m x` con
  `hooksPathActual = null`; permite `git commit -m "x"` con `.githooks`, `git commit -m "-n no es flag"`
  (el texto del mensaje entre comillas no cuenta), `git config core.hooksPath .githooks`, `git log -n 5`. (A-25)
- **Depende de**: T9

## Verificación final

- `cd front && npm test && npx tsc -b && npm run lint` (incluye `scripts/configSwa.test.mjs` y `tokenDeAcceso.test.ts`).
- `cd back && npm test` (sin cambios esperados).
- `bash .github/actions/gitleaks/probar-reglas.sh "$(command -v gitleaks)"` y calibración de T5 en clon limpio.
- Postman: no aplica.
- gitleaks en CI (rama descartable `prueba/gitleaks-<fecha>` en `origin`, secretos **falsos**, push con
  confirmación de David, borrar la rama al terminar):
  - A-13 commit con una clave de cuenta de Storage falsa (generada al momento) → rojo, log con `REDACTED`.
  - A-14 commit A agrega, commit B borra, push de ambos → rojo.
  - A-15 lo mismo como rama nueva → rojo (sin variante de push forzado; ver Decisiones).
  - A-16 `workflow_dispatch` sobre `develop` limpio → verde con "N commits escaneados".
  - A-17 un carácter cambiado en `GITLEAKS_SHA256` → falla en `sha256sum -c`.
  - A-18 línea con secreto falso + marcador de excepción → rojo.
  - A-19 commit que solo agrega una línea a `.gitleaksignore` → verde con `::warning::` en el resumen.
- Al publicar a DEV (fuera de este plan, con confirmación de David): A-09b (`curl -sI` de `/`, `/auth?token=x`,
  `/planogramas/123`, `/assets/<archivo>.js`), A-10 (iframe local bloqueado), A-12 (sin `token=` en URLs ni
  `Referer` tras el primer documento; "Atrás" no vuelve a la URL con token) y recorrido sin violaciones de CSP:
  login CAO, lienzo, captura con foto, adjuntos (subir, abrir, descargar), dictado y lectura en voz, importar Excel.

## Riesgos

- **Numeración de deuda con `seg/hardening-back`** (su `PLAN.md` aún no existe): esta rama usa DT-106..DT-108,
  DT-110 y DT-116..DT-119 (DT-109 queda sin asignar). La rama back tiene DT-105 y DT-111..DT-115; su backlog
  H3b/H9–H13 debe numerarse desde **DT-120** para no chocar. Ambas ramas agregan filas al final de la tabla →
  conflicto de merge trivial: resolver dejando las filas en orden numérico.
- **Base del escaneo**: si esta rama se rebasa sobre algo que no contiene `0b7ce83…`, el CI falla con mensaje claro
  (fail closed); no debería ocurrir porque `develop` ya la contiene.
- **Falsos positivos en prosa en español** ("contraseña: …") → `entropy = 2.5` + huellas; si la calibración da
  muchos, ajustar el umbral y reportarlo, sin excluir rutas.
- **CSP Report-Only llega a PROD** cuando la rama pase a `main`: no rompe nada (solo reporta) y XFO/HSTS se aplican.
  HSTS de un año: el dominio de la SWA ya es solo HTTPS; sin `includeSubDomains` no afecta otros hosts.
- **Nohemi o David sin gitleaks instalado**: el hook bloquea sus commits hasta instalarlo; avisarles antes de integrar.
- **Ruta `/auth` y la SWA**: si en DEV las cabeceras de la ruta no aparecen en A-09b, el ajuste se hace en el
  JSON y se verifica de nuevo (el lint ya exige la ruta).
