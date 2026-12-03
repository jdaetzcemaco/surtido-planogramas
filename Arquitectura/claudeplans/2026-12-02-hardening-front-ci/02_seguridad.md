# 02 — Seguridad e integridad · Hardening front y CI: H2, H3a, H8

Análisis sobre el checkout `f7be696` (rama `seg/hardening-back`), contra `00_solicitud.md` (con las
preguntas resueltas) y `01_arquitectura.md`. Sin cambios de API, BD ni permisos de negocio.

## 1. Superficie afectada

| Elemento | Detalle |
|---|---|
| Cabeceras de la SWA | `front/public/staticwebapp.config.json` (hoy solo `nosniff` y `Referrer-Policy`) → copia en `front/dist/` que se despliega |
| Script de build | `front/scripts/configSwa.mjs` (nuevo): toma `VITE_API_URL` (variable de Actions, `vars.VITE_API_URL_DEV` / `vars.VITE_API_URL`) y la escribe **dentro de una cabecera de seguridad**. Es la entrada no confiable de este cambio |
| Entrada desde CAO | `/auth?token=<JWT CAO>` → `Autenticacion.tsx:28-35` → `AuthContext.iniciarSesion` (token a `localStorage`, `GET /auth/sesion` con `Authorization`) |
| Adjuntos | `utils/adjuntoArchivo.ts:46-58` (`window.open('', '_blank')` sin `noopener`, luego navega al SAS) |
| CI | 4 workflows de deploy + `secretos-gitleaks.yml` (nuevo) + acción compuesta `.github/actions/gitleaks/action.yml`. Identidades: `GITHUB_TOKEN` (`contents: read`), OIDC de Azure (`id-token: write`, solo en los jobs `deploy` de la API), token de despliegue de la SWA (secret, solo en el paso de deploy del front) |
| Repo local | `.githooks/pre-commit`, `.gitleaks.toml`, `.gitleaksignore`, `.gitattributes`; quien commitea: David, Nohemi y los agentes de Claude Code |
| Roles / tiendas | No aplica (no hay endpoints ni datos por tienda) |

## 2. Controles requeridos

### H2 — CSP, XFO, HSTS

**C-01 · Bloqueante · Validación estricta de `VITE_API_URL` antes de escribirla en la CSP**
(`front/scripts/configSwa.mjs`). `new URL(x).origin` **no sanea**: verificado en Node 24 —
`https://a.com;frame-ancestors` → origen `https://a.com;frame-ancestors`; `https://a.com%3Bx` →
`https://a.com;x`; `https://*.azurewebsites.net/api/v1` → `https://*.azurewebsites.net`;
`https://a"b.com`, `https://a.com,b.com` y `https://a.com'unsafe-inline'` pasan tal cual; `https://u:p@a.com/x`
→ `https://a.com` (descarta credenciales que sí quedan en el bundle). Escenario: un valor mal pegado
en la variable con `;frame-ancestors` deja `connect-src … https://a.com;frame-ancestors https://planogramasstorage…`
y, como en CSP gana la **primera** aparición de una directiva, el `frame-ancestors 'none'` real (que va
después) queda ignorado. Con `*` la CSP admite cualquier app de Azure. Implementación:
- Rechazar si el valor crudo no cumple `^https://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?(/[A-Za-z0-9._~/-]*)?$`
  (sin `trim`: espacios = error; sin `*`, `;`, `,`, `'`, `"`, `%`, `@`, `?`, `#`, mayúsculas en el host).
- Calcular `new URL(v).origin` y volver a validarlo con `^https://[a-z0-9-]+(\.[a-z0-9-]+)+(:[0-9]{1,5})?$`.
- Rechazar `localhost`, `127.*`, IP literales y valor vacío/ausente.
- Verificación: pruebas A-01 a A-06 en `front/scripts/configSwa.test.mjs` (Vitest ya lo recoge con su
  `include` por defecto; confirmarlo en la salida de `npm test`).

**C-02 · Bloqueante · Sustitución estructural, no por texto** (`configSwa.mjs`). `JSON.parse` →
reemplazar el marcador **solo** en `globalHeaders["Content-Security-Policy-Report-Only"]` → `JSON.stringify`.
Fallar (exit ≠ 0, mensaje sin stack) si: `front/dist/staticwebapp.config.json` no existe; el marcador
aparece ≠ 1 vez en el texto original o ≠ 0 tras sustituir (en cualquier parte del JSON); el JSON no
parsea; o la CSP resultante no pasa el lint de C-04. Escribe solo en `dist/`, nunca en `public/`.
Verificación: A-05, A-07.

**C-03 · Bloqueante · Invocación segura en los dos workflows del front**
(`develop_planogramas-front-dev.yml`, `main_planogramas-front-prod.yml`).
- La URL llega al script por `env:` del paso (`VITE_API_URL: ${{ vars.… }}`), **nunca** interpolada con
  `${{ }}` dentro de `run:` ni como argumento de shell (un `"` o `$(…)` en la variable sería inyección de shell).
- Validar **antes** de `npm run build` (modo `--solo-validar` o el mismo script), para que no se compile
  un bundle que apunte a `http://localhost:3000` (`config/env.ts:2`) cuando falta la variable, y sustituir
  **después** del build y antes de `Azure/static-web-apps-deploy`, en el mismo job, sin `continue-on-error`.
- Verificación: revisión del YAML en la etapa 5; A-01 ejecutado en una rama de prueba con la variable vacía
  (`workflow_dispatch` en el fork con un `vars` temporal no es necesario: basta la prueba unitaria + revisión).

**C-04 · Bloqueante · Lint de la CSP como prueba automatizada** (`configSwa.test.mjs`, y la misma
función la usa el CLI sobre `dist/`). Sobre `public/staticwebapp.config.json` y sobre la salida de la
sustitución:
1. Existe exactamente una cabecera CSP (`Content-Security-Policy-Report-Only` ahora); sin directivas
   duplicadas; sin `<meta http-equiv="Content-Security-Policy">` en `front/index.html`.
2. Valores exactos: `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
   `form-action 'self'`, `frame-ancestors 'none'`, `frame-src 'none'`.
3. Ninguna fuente contiene `*`; ninguna es solo esquema (`https:`, `http:`, `wss:`, `ws:`); `data:` solo
   en `img-src`; `blob:` solo en `img-src`, `media-src`, `worker-src`; ningún `http://` ni `ws://`.
4. Ninguna directiva lleva `'unsafe-eval'`, `'wasm-unsafe-eval'`, `'unsafe-hashes'` ni `'strict-dynamic'`;
   `'unsafe-inline'` solo se tolera en `style-src-attr` (ver C-05).
5. `__ORIGEN_API__` aparece una sola vez y en `connect-src`.
6. Cabeceras presentes con valor exacto: `X-Frame-Options: DENY`, `Strict-Transport-Security:
   max-age=31536000` (sin `includeSubDomains` ni `preload`), `X-Content-Type-Options: nosniff`.
Verificación: A-08 (mutaciones de la config que la prueba debe rechazar).

**C-05 · Importante · Contenido de la CSP** (`staticwebapp.config.json`). Se aprueba la tabla 4.2 de
arquitectura con estos ajustes:
- `connect-src` como **última** directiva de la política: defensa en profundidad para C-01 (un `;directiva`
  inyectado al final solo duplicaría directivas ya definidas, que el navegador ignora).
- `wss://api.openai.com/v1/realtime` con ruta (CSP respeta la ruta en `connect-src`); el código usa solo
  `URL_REALTIME` (`useVozATexto.ts:20`).
- Sin `'unsafe-inline'` en `style-src`: correcto (los `style={{}}` de React van por CSSOM). Si el
  Report-Only de DEV reporta atributos `style`, se agrega **solo** `style-src-attr 'unsafe-inline'`, con
  la violación citada en el plan; nunca a `style-src` ni `default-src`.
- Riesgo residual aceptado: `worker-src blob:` y `connect-src wss://api.openai.com` / cuenta de storage
  son canales que un XSS podría usar; no se agrega nada más amplio.
- Verificación: C-04 + recorrido de DEV (criterio de aceptación) sin violaciones.

**C-06 · Importante · XFO y HSTS en `globalHeaders`**. `X-Frame-Options: DENY` desde el día 1 (CAO
redirige en la ventana principal, P1 resuelta): es lo único que bloquea el framing mientras la CSP es
Report-Only. Verificación: A-09, A-10.

### H3a — token fuera de la URL

**C-07 · Importante · `tomarTokenDeLaUrl` limpia la URL siempre que exista el parámetro**
(`front/src/utils/tokenDeAcceso.ts`, usado por `Autenticacion.tsx`). Si `search` contiene la clave
`token` (aunque venga vacía o repetida), llamar `history.replaceState(null, '', '/auth')` (sin query ni
hash) **antes** de devolver el valor; devolver `null` si está vacío. Hoy `?token=` (vacío) deja la URL
intacta (`Autenticacion.tsx:29-31` retorna antes del `replaceState`) — sin impacto real, pero la regla
debe ser "si vino el parámetro, se borra". Ningún `console.*` ni mensaje de error incluye el token o
`location.href`. Verificación: A-11.

**C-08 · Importante · Cabeceras de la ruta `/auth`** (`staticwebapp.config.json`, `routes`):
`Referrer-Policy: no-referrer` y `Cache-Control: no-store`. No hace falta `no-referrer` global: con
`strict-origin-when-cross-origin` los terceros (Google Fonts) solo reciben el origen, y la hoja
`@import` (`styles/tokens.css:4`) envía como referrer la URL del CSS, no la del documento. Si en DEV la
SWA no aplica las cabeceras de la ruta al servirla por `navigationFallback`, agregar
`"rewrite": "/index.html"` a esa ruta. Verificación: A-09, A-12.

**C-09 · Menor · `abrirAdjunto` sin `opener`** (`utils/adjuntoArchivo.ts:57-58`): `ventana.opener = null`
antes de `ventana.location.href = url`. Impacto bajo hoy (el SAS fuerza `contentType`/`contentDisposition`,
`blobClient.js:103-111`, y los tipos permitidos son imagen/PDF/Excel, `adjunto.entity.js:11`), pero cierra
el *tabnabbing* si algún día se admite HTML/SVG. Con esto no hace falta registrar DT-109.
Verificación: revisión del diff; en DEV, en la pestaña del adjunto, `window.opener === null`.

### H8 — gitleaks

**C-10 · Bloqueante · Rango determinista, independiente de `event.before` y de push forzado**
(`.github/actions/gitleaks/action.yml`). El diseño de 7.2 (rango `before..after`; si no hay `before`,
solo aviso + `gitleaks dir`) se puede saltar: commit A agrega una `AccountKey`, commit B la borra, se
empujan juntos como rama nueva o con push forzado → no hay rango, el árbol está limpio y el secreto
queda en el historial de `origin`/fork con el job en verde. Implementación:
- Constante `GITLEAKS_BASE_SHA` en el YAML: un commit de `develop` presente en `origin` y en el fork
  (p. ej. el que quede justo antes del commit que introduce gitleaks), cuyo historial ya fue calibrado.
- Siempre: `gitleaks git --log-opts="$SHA_ACTUAL --not $GITLEAKS_BASE_SHA"` (todo commit alcanzable que no
  sea del historial aceptado; funciona con rama nueva, push forzado, `workflow_dispatch` y ramas viejas
  mezcladas) **más** `gitleaks dir .`.
- `SHA_ACTUAL` desde `env: SHA_ACTUAL: ${{ github.sha }}` y ambos SHA validados con `^[0-9a-f]{40}$`
  antes de usarlos; si `git cat-file -e "$GITLEAKS_BASE_SHA^{commit}"` falla (checkout superficial,
  historia reescrita) el paso **falla**, no se salta.
- Imprimir cuántos commits se escanearon (`git rev-list --count`); `0` es válido solo si
  `SHA_ACTUAL == BASE`. Mantener el `::warning::` si `github.event.forced` es `true` (pasado por `env:`).
- `actions/checkout@v4` con `fetch-depth: 0` en los 5 workflows.
Verificación: A-13, A-14, A-15, A-16.

**C-11 · Bloqueante · Binario fijado y verificado** (`action.yml`).
- `GITLEAKS_VERSION` y `GITLEAKS_SHA256` literales en el YAML (copiados del `checksums.txt` oficial de esa
  versión; no se descarga el checksum en la corrida).
- `set -euo pipefail`; `curl --proto '=https' --tlsv1.2 -fsSL` a
  `https://github.com/gitleaks/gitleaks/releases/download/v$VER/gitleaks_${VER}_linux_x64.tar.gz`;
  `sha256sum -c` **antes** de `tar`; extraer solo el miembro `gitleaks` a un directorio nuevo bajo
  `$RUNNER_TEMP`; ejecutarlo por **ruta absoluta** (no por `PATH`, para que un `gitleaks` versionado en el
  repo no se ejecute); comprobar que `"$BIN" version` coincide con `$VER`.
- La acción compuesta no usa ningún `uses:` de terceros (solo `run:`).
Verificación: A-17.

**C-12 · Bloqueante · Falla cerrado y corre primero**. En los 4 workflows de deploy, el paso de gitleaks
va inmediatamente después del checkout y antes de `setup-node`/`npm ci` (un `postinstall` malicioso no
puede alterar el escaneo y `gitleaks dir` no recorre `node_modules`); sin `continue-on-error`, sin
`|| true`, `--exit-code 1`; los jobs `deploy` de la API ya tienen `needs: build`. Verificación: revisión
del YAML + A-13.

**C-13 · Bloqueante · El secreto no aparece en logs ni artefactos**. `--redact` en todas las invocaciones
(CI y hook); sin `--report-path` ni `upload-artifact` del reporte; sin `set -x` en los scripts; sin
`echo` de líneas del diff. Verificación: A-13 (el log muestra `REDACTED`), A-20.

**C-14 · Importante · Permisos mínimos del token**.
- `secretos-gitleaks.yml`: `permissions: {}` a nivel de workflow y `contents: read` en el job; sin
  `secrets.*`; `timeout-minutes: 10`.
- `actions/checkout@v4` con `persist-credentials: false` en los 5 workflows: hoy el `GITHUB_TOKEN` queda en
  `.git/config` del runner, legible por `gitleaks dir .` (podría reportarlo) y por cualquier script de
  `npm ci`/`npm test`. Ningún paso posterior necesita git autenticado.
- El paso de gitleaks nunca va en un job con `id-token: write` ni con secretos en `env:` de job/workflow.
Verificación: revisión del YAML (A-24).

**C-15 · Importante · Bypass por configuración del propio push** (`action.yml`).
- Si alguna línea **agregada** en el rango de C-10 contiene `gitleaks:allow`, el paso falla (gitleaks
  ignora esas líneas; la vía aceptada para falsos positivos es `.gitleaksignore`).
- Si el rango modifica `.gitleaks.toml` o `.gitleaksignore`, emitir `::warning::` con los archivos y
  dejarlo en `$GITHUB_STEP_SUMMARY` (no bloquea, pero no pasa en silencio).
- Cada huella en `.gitleaksignore` lleva encima un comentario `# motivo · fecha · quién`.
Verificación: A-18, A-19.

**C-16 · Importante · Reglas de `.gitleaks.toml` sin agujeros**.
- Allowlist de marcadores **anclada y sobre el secreto**: `(?i)^(<[^>]*>|\{\{[^}]*\}\}|\$\{[^}]*\}|\*{3,}|changeme|x{3,})$`.
  Sin anclas, `xxx+` o `\*{3,}` dejan pasar una contraseña real que contenga `xxx` o `***` en medio.
- `password-en-json`: insensible a mayúsculas y con prefijos/sufijos: `(?i)"[a-z0-9_]*(password|passwd|pwd|contrase(ñ|n)a)[a-z0-9_]*"\s*:\s*"([^"]{4,})"`
  (hoy no detectaría `"Password"` ni `"DB_PASSWORD"`). Mantener fuera `clave`.
- Allowlist de rutas: solo `package-lock\.json$` (y `dist/` si se quiere). **No** excluir `postman/`,
  `src/data/realData.js`, `Arquitectura/`, `*.md` ni `*.example*`; un falso positivo se resuelve con huella,
  no con ruta.
- Calibración en un clon limpio (no en la copia de trabajo, que tiene `back/.env`): `gitleaks dir .` y
  `gitleaks git --log-opts="HEAD --not $GITLEAKS_BASE_SHA"` en verde; anotar en el plan cuántas huellas se
  aceptaron y por qué.
Verificación: A-21, A-22, A-23.

**C-17 · Importante · Hook que no se apaga en silencio** (`.githooks/pre-commit`, `.gitattributes`).
- Sin `gitleaks` en `PATH` → mensaje en español con la instalación y `exit 1`.
- Versión local menor que `GITLEAKS_VERSION` de CI → `exit 1` con mensaje (versiones viejas no tienen el
  subcomando `git`).
- Cualquier código ≠ 0 de gitleaks bloquea (`if ! gitleaks …; then exit 1; fi`), incluido "config no
  encontrada"; `cd "$(git rev-parse --show-toplevel)"` antes de usar `--config .gitleaks.toml`.
- Modo `100755` en el índice (`git update-index --chmod=+x`): en Linux/macOS git **ignora** un hook sin bit
  de ejecución con solo un *hint*; la acción de CI verifica `git ls-files -s .githooks/pre-commit` = `100755`
  y falla si no.
- `.gitattributes` con `.githooks/* text eol=lf` (repo con `core.autocrlf=true`).
- Sin variable de escape (`SKIP_GITLEAKS` o similar); la única salida es `--no-verify`, documentada como
  emergencia.
Verificación: A-20.

**C-18 · Importante · Agentes de Claude Code no saltan el hook** (`.claude/hooks/` + `.claude/settings.json`,
`CLAUDE.md`). Los agentes commitean en este flujo: agregar un `PreToolUse` sobre `Bash` que bloquee
`git commit` con `--no-verify` o `-n`, y `git config core.hooksPath` con un valor distinto de `.githooks`;
y que avise si `git config core.hooksPath` no es `.githooks` al commitear. Un `deny` por prefijo no basta
(`git commit -m "x" --no-verify` no empieza igual). Regla en `CLAUDE.md`: nunca `--no-verify`.
Verificación: A-25.

**C-19 · Menor · Procedimiento ante hallazgo real** (`DESPLIEGUE_AZURE.md`): rotar primero el secreto
(Azure, CAO, OpenAI, n8n); no reescribir historia en el fork (§7); recién después decidir si se agrega
huella. Verificación: revisión de docs.

## 3. Pruebas de abuso

Automatizadas (Vitest, `front/scripts/configSwa.test.mjs` y `front/src/utils/tokenDeAcceso.test.ts`):

| ID | Caso | Resultado esperado |
|---|---|---|
| A-01 | `VITE_API_URL` ausente, `""`, `"  "` | Error, exit ≠ 0, `dist/` sin tocar |
| A-02 | `http://api.x.net/api/v1`, `ws://…`, `https://localhost:3000/api/v1`, `https://127.0.0.1/api` | Error |
| A-03 | `https://api.x.net;frame-ancestors`, `https://api.x.net%3Bscript-src`, `https://api.x.net/api v1` | Error (hoy `new URL` los acepta) |
| A-04 | `https://*.azurewebsites.net/api/v1` | Error |
| A-05 | `https://a"b.com`, `https://a.com,b.com`, `https://a.com'unsafe-inline'`, `HTTPS://API.X.NET` | Error; el JSON de salida nunca se corrompe |
| A-06 | `https://u:p@api.x.net/api/v1`, `https://api.x.net/api?x=1`, `…#f` | Error |
| A-07 | Config sin marcador, con dos marcadores, o marcador fuera de la CSP | Error |
| A-08 | Mutar la config: `script-src 'self' 'unsafe-inline'`; `connect-src https:`; `img-src *`; `default-src 'self' data:`; `worker-src data:`; quitar `frame-ancestors`; `frame-ancestors` duplicado; HSTS con `includeSubDomains`; sin `X-Frame-Options` | El lint de C-04 falla en cada una |
| A-09 | Caso válido `https://planogramas-api-dev-xxx.azurewebsites.net/api/v1` | CSP con `connect-src` = ese origen (sin `/api/v1`), como última directiva |
| A-11 | `tomarTokenDeLaUrl`: `?token=abc` → `replaceState(null,'','/auth')` llamado antes de devolver `abc`; `?token=` → `replaceState` llamado y devuelve `null`; `?token=a&x=1` → URL final exactamente `/auth`; sin `token` → no se llama | Según caso |

Manuales al publicar a DEV:

| ID | Caso | Resultado esperado |
|---|---|---|
| A-09b | `curl -sI https://<swa-dev>/`, `/auth?token=x`, `/planogramas/123` (fallback), `/assets/<archivo>.js` | Todas con CSP-Report-Only, `X-Frame-Options: DENY`, HSTS; `/auth` además con `Referrer-Policy: no-referrer` y `Cache-Control: no-store` |
| A-10 | Página local con `<iframe src="https://<swa-dev>/">` | El navegador se niega a mostrarla (XFO) |
| A-12 | Entrar por `/auth?token=<jwt>` con DevTools → Network/Historial | Ninguna petición (propia o de terceros) lleva `token=` en URL ni en `Referer` tras el primer documento; "Atrás" no vuelve a la URL con token |

gitleaks (en una rama descartable de `origin`, con secretos **falsos** generados para la prueba, p. ej.
la clave de cuenta de Storage de prueba (generada en el momento, 86 caracteres aleatorios; ver `probar-reglas.sh`); nunca uno real; borrar la rama al terminar):

| ID | Caso | Resultado esperado |
|---|---|---|
| A-13 | Un commit con el secreto falso y push | `secretos-gitleaks` en rojo; el log muestra `REDACTED`, no el valor |
| A-14 | Commit A agrega el secreto, commit B lo borra; push de ambos | Rojo (lo ve el escaneo de historial aunque el árbol esté limpio) |
| A-15 | Igual que A-14 pero como rama nueva y luego con `push --force` sobre una rama existente | Rojo en ambos (no depende de `event.before`) |
| A-16 | `workflow_dispatch` sobre `develop` limpio | Verde; log con "N commits escaneados" desde la base |
| A-17 | Cambiar un carácter de `GITLEAKS_SHA256` | Falla en `sha256sum -c`, antes de ejecutar el binario |
| A-18 | Línea de asignación de una contraseña ficticia seguida del marcador de excepción en línea (armada en el momento por `probar-reglas.sh`) | Rojo por C-15 |
| A-19 | Commit que solo agrega una línea a `.gitleaksignore` | Verde con `::warning::` visible y en el resumen |
| A-20 | Hook: secreto falso *staged* → bloquea, mensaje en español, valor redactado; renombrar temporalmente gitleaks del `PATH` → bloquea con instrucciones; `--config` inexistente → bloquea | Commit no creado en los tres |
| A-21 | Campo de contraseña de JSON con valor marcador (`<…>` o `${…}`) | No detecta |
| A-22 | Campo de contraseña de JSON con valor ficticio que contiene `xxx`; el mismo campo con mayúscula inicial; el mismo campo con prefijo (`DB_`) y, en formato dotenv, `DB_…=valor` | Detecta (allowlist anclada, regla insensible a mayúsculas, prefijos permitidos) |
| A-23 | "Contraseña" seguida de dos puntos y un valor, en un `.md`; una cadena de conexión con `Password` y valor | Detecta; un campo `clave` con un código de producto no detecta |
| A-24 | Revisión de YAML: ningún job que ejecute gitleaks tiene `id-token: write` ni secretos en `env:`; `persist-credentials: false` en los 5 | Cumple |
| A-25 | Un agente intenta `git commit -m "x" --no-verify` | Bloqueado por el hook de Claude Code |

## 4. Deuda detectada

Consolidar con DT-106..DT-110 de arquitectura. **DT-109 no se registra si se implementa C-09.**

| ID | Deuda | Severidad |
|---|---|---|
| DT-116 | Sin `Permissions-Policy`: la app solo necesita `microphone=(self)` (`useVozATexto.ts:379`); `camera`, `geolocation`, `payment`, `usb` podrían ir en `()`. No tiene modo Report-Only: probar en móvil (captura con `<input capture>`, `EvidenciaModal.tsx:145`) antes de aplicarla | Baja |
| DT-117 | `.gitleaks.toml` y `.gitleaksignore` los lee CI desde el mismo commit escaneado: quien empuja puede debilitar la regla en el mismo push (C-15 solo avisa). Sin CODEOWNERS ni rama protegida en el fork personal; resolver con H9 (repo de organización) | Media |
| DT-118 | La base del escaneo (`GITLEAKS_BASE_SHA`) deja fuera el historial previo, que contiene la URL de n8n (decisión de David de no reescribirlo): si algún día se rota o retira ese webhook, documentarlo y considerar adelantar la base o escanear todo con huella | Baja |
| DT-119 | El JWT de CAO sigue en `localStorage` (`sesion.service.ts`) y la CSP es Report-Only: hasta pasar a bloqueante, un XSS lo lee sin ninguna barrera. Encadenar el paso a bloqueante (DT-106) con H3b | Media |
