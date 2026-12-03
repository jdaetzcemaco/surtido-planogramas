# 01 — Arquitectura (impacto) · Hardening front y CI: H2, H3a, H8

Análisis sobre el checkout en `f7be696` (rama `seg/hardening-back`). Sin cambios de BD ni de API.

## 1. Entendimiento

Tres controles de la auditoría (`DECISIONES-FASE9.md`): **H2** cabeceras de seguridad en la Static Web
App (CSP en modo Report-Only, `frame-ancestors`, `X-Frame-Options`, HSTS); **H3a** confirmar que el JWT
de CAO que llega en `/auth?token=` no se filtra (referrer, logs) y blindarlo con una prueba; **H8**
gitleaks bloqueante en CI (binario oficial fijado + checksum) y en pre-commit (`.githooks/`).
No toca casos de uso de negocio; afecta transversalmente al acceso (entrada desde CAO, CU de sesión) y
a las pantallas que cargan recursos externos (lienzo, captura, adjuntos, voz).

## 2. Flujo de proceso

No cambia el proceso de negocio ni estados. Cambian dos procesos operativos:

- **Publicación a DEV/PROD** (fork → Actions): cada workflow escanea secretos antes de `npm ci`; si
  gitleaks encuentra algo nuevo, el job falla y no hay build ni deploy. El workflow del front, además,
  inyecta el origen de la API del ambiente en `staticwebapp.config.json` del `dist/` antes del deploy.
- **Commit local** (David, Nohemi, agentes de Claude Code): `git commit` ejecuta
  `.githooks/pre-commit` → gitleaks sobre lo *staged*; con hallazgo, el commit no se crea.
- **CSP en dos pasos**: (1) este cambio publica `Content-Security-Policy-Report-Only` (DEV y, cuando se
  promueva, PROD); (2) tras una ronda de pruebas en DEV sin violaciones en consola, un cambio posterior
  (fuera de alcance) renombra la cabecera a `Content-Security-Policy`.

## 3. Impacto por capa

| Capa | Archivo / módulo | Tipo de cambio |
|---|---|---|
| Front · config SWA | `front/public/staticwebapp.config.json` | `globalHeaders`: + CSP-Report-Only (con marcador `__ORIGEN_API__`), `X-Frame-Options: DENY`, `Strict-Transport-Security: max-age=31536000`; ruta `/auth` con `Referrer-Policy: no-referrer` y `Cache-Control: no-store` |
| Front · build | `front/scripts/configSwa.mjs` (nuevo) + `configSwa.test.mjs` | Función pura `aplicarOrigenApi(textoConfig, urlApi)` + CLI: valida `VITE_API_URL` (https, URL válida), sustituye el marcador por `new URL(urlApi).origin` en `front/dist/staticwebapp.config.json`, valida JSON y falla si queda el marcador |
| Front · auth | `front/src/pages/Autenticacion/Autenticacion.tsx` | Extraer la toma del token a `front/src/utils/tokenDeAcceso.ts` (`tomarTokenDeLaUrl(search, history)`) para poder probarla en Vitest (entorno node, sin jsdom) |
| Front · pruebas | `front/src/utils/tokenDeAcceso.test.ts` (nuevo) | `replaceState('/auth')` se llama antes de devolver el token; sin token no se llama |
| CI | `.github/actions/gitleaks/action.yml` (nuevo, acción compuesta local) | Descarga binario fijado, verifica SHA-256, ejecuta escaneo por rango + árbol |
| CI | Los 4 `.github/workflows/*.yml` | `checkout` con `fetch-depth: 0`; paso `uses: ./.github/actions/gitleaks` como primer paso del job de build (antes de `setup-node`/`npm ci`) |
| CI | `.github/workflows/front-*.yml` (2) | Paso `node front/scripts/configSwa.mjs` después de `npm run build` y antes del deploy, con `VITE_API_URL` del ambiente |
| CI | `.github/workflows/secretos-gitleaks.yml` (nuevo) | Push a cualquier rama, **sin filtro de rutas**: cierra el hueco de los push solo-docs que no disparan ningún deploy |
| Repo | `.gitleaks.toml`, `.gitleaksignore` (vacío o con huellas aceptadas), `.githooks/pre-commit`, `.gitattributes` (nuevo: `.githooks/* text eol=lf`) | Nuevos |
| Docs | `Arquitectura/DESPLIEGUE_AZURE.md`, `CLAUDE.md` (Comandos: activación del hook), `Arquitectura/DEUDA_TECNICA.md` | Actualización |
| Dominio · aplicación · BD · back | — | Sin cambios |

## 4. Contratos

No hay endpoints nuevos ni modificados. Postman no aplica.

### 4.1 Inventario de orígenes externos del front (evidencia en el código)

| Uso | Dónde | Origen / esquema | Directiva |
|---|---|---|---|
| Bundle JS/CSS, chunk dinámico `read-excel-file/browser`, `favicon.png`, isotipo | `index.html`, `utils/excelProductosPlanograma.ts:627` | `'self'` | `script-src`, `style-src`, `img-src` |
| Google Fonts (`@import` queda al inicio del CSS del build) | `styles/tokens.css:4` | `https://fonts.googleapis.com` (CSS) → `https://fonts.gstatic.com` (woff2) | `style-src`, `font-src` |
| API (`fetch` de `httpClient`, binarios, evidencias) | `services/httpClient.ts:37`, `config/env.ts` | `VITE_API_URL` (origen distinto DEV/PROD) | `connect-src` |
| Subida de adjuntos (XHR `PUT` con SAS) y "Utilizar adjuntos" (`fetch` GET con SAS) | `utils/adjuntoArchivo.ts:17,77` | `https://planogramasstorage.blob.core.windows.net` (misma cuenta en DEV y PROD; contenedores `adjuntos-dev`/`adjuntos`) | `connect-src` |
| Abrir/descargar adjunto con SAS (`window.open`, `<a>` con `Content-Disposition`) | `utils/adjuntoArchivo.ts:46-61` | navegación a blob storage | ninguna (la navegación no la controla CSP) |
| Imágenes de producto (`imagen_url`, `imagenes` = `azurePath_XL` de CATI) | `FacingTile`, `PosicionLienzo`, `GondolaEscalaLienzo`, `AsignarSkuModal`, `PosicionDrawer`, `FichaProductoModal` | `https://stiboprd.blob.core.windows.net` (ejemplo en Contratos; `catiClient.js:233-246`) | `img-src` |
| Fotos de evidencia y montaje (descarga por API → object URL) | `hooks/useEvidencias.ts:97`, `utils/cacheImagenes.ts:46` | `blob:` | `img-src` |
| Vista previa de fotos a analizar, lienzo a delimitar | `Extractor*Modal`, `EditorPuntosLienzo` | `blob:` | `img-src` |
| Lienzo corregido (`canvas.toDataURL`) mostrado en `<img>` y descargado | `ExtractorLienzoModal.tsx:84,100`, `VistaPreviaLienzo` | `data:` | `img-src` |
| Audio del TTS (`new Audio(objectURL)`) | `hooks/useTextoAVoz.ts:103-104` | `blob:` | `media-src` |
| Dictado en streaming (WebSocket Realtime con secreto efímero) | `hooks/useVozATexto.ts:20,325` | `wss://api.openai.com` | `connect-src` |
| Worker de `fflate` (descompresión async de `.xlsx` grandes): `new Worker(URL.createObjectURL(new Blob(...)))` | `dist/assets/browser-*.js` (verificado en el build) | `blob:` | `worker-src` |
| Exportar JSON del lienzo, Excel de consolidado/por versión | `ModalExportarLienzo`, `ConsolidadoTiendas`, `ProductosPorVersion` | `blob:` en `<a download>` | ninguna |
| Portal CAO (`<a href={CAO_PORTAL_URL}>`) | `SesionRequerida.tsx:16`, `SinAcceso.tsx:19` | navegación de nivel superior | ninguna. **Nota**: `VITE_CAO_PORTAL_URL` no está en ningún workflow, así que en DEV/PROD el botón no se muestra hoy |
| Enlaces del chat (markdown, `target=_blank`) | `AgenteExtractorChat.tsx:21` | navegación | ninguna; imágenes markdown de la respuesta del LLM quedarían bloqueadas por `img-src` (deseable) |

**No hay**: iframes, `<embed>/<object>`, WebAssembly, service worker, `eval`/`new Function` (0
ocurrencias en `dist/assets/*.js`), `<script>` inline en `dist/index.html`, `<style>` inyectado,
`dangerouslySetInnerHTML`, analytics ni telemetría, AudioWorklet (usa `ScriptProcessorNode`).

### 4.2 CSP propuesta (una sola línea en el JSON; aquí por directiva)

| Directiva | Valor | Por qué |
|---|---|---|
| `default-src` | `'self'` | Base restrictiva |
| `script-src` | `'self'` | Build sin inline ni eval: **no requiere `'unsafe-inline'` ni `'unsafe-eval'`** |
| `style-src` | `'self' https://fonts.googleapis.com` | **Sin `'unsafe-inline'`**: los 42 `style={{…}}` de React se aplican por CSSOM (`element.style`), que CSP no bloquea; Vite extrae todo el CSS a archivo. Si Report-Only reporta atributos `style` (p. ej. de una librería), se agrega solo `style-src-attr 'unsafe-inline'`, nunca a `style-src` |
| `font-src` | `https://fonts.gstatic.com` | Google Fonts |
| `img-src` | `'self' data: blob: https://stiboprd.blob.core.windows.net` | Ver inventario; confirmar hosts de `Producto.imagen_url` (pregunta 2) |
| `media-src` | `'self' blob:` | TTS |
| `connect-src` | `'self' __ORIGEN_API__ https://planogramasstorage.blob.core.windows.net wss://api.openai.com` | API del ambiente, SAS, Realtime |
| `worker-src` | `'self' blob:` | Worker de fflate |
| `frame-src` | `'none'` | No hay iframes |
| `object-src` | `'none'` | Acordado |
| `base-uri` | `'self'` | Acordado |
| `form-action` | `'self'` | Acordado (no hay `<form>` que publique fuera) |
| `frame-ancestors` | `'none'` | Acordado (en Report-Only solo reporta; lo hace cumplir `X-Frame-Options: DENY` desde el día 1) |
| `manifest-src` | `'self'` | No hay manifest; cierra el hueco |

No se incluye `upgrade-insecure-requests` (en Report-Only el navegador la ignora y deja un aviso en
consola que ensucia el criterio "sin violaciones") ni `report-uri`/`report-to` (no hay colector; la
validación es por consola en DEV, ver deuda).

Cabeceras finales en `globalHeaders`: `X-Content-Type-Options: nosniff` (existe),
`Referrer-Policy: strict-origin-when-cross-origin` (existe), `Content-Security-Policy-Report-Only`,
`X-Frame-Options: DENY`, `Strict-Transport-Security: max-age=31536000`.

### 4.3 Un solo `staticwebapp.config.json` para DEV y PROD

Lo único que varía entre ambientes es el origen de la API (el blob es la misma cuenta). Decisión: el
archivo versionado lleva el marcador `__ORIGEN_API__` y el workflow de cada front, después de
`npm run build`, ejecuta `node front/scripts/configSwa.mjs` con el mismo `VITE_API_URL` que se usó para
compilar (`vars.VITE_API_URL_DEV` / `vars.VITE_API_URL`), sobre `front/dist/staticwebapp.config.json`
(nunca sobre `public/`). El script falla si la variable falta o no es `https://`, si el JSON resultante
no parsea o si el marcador sigue presente. Así CSP y bundle salen de la misma fuente y no pueden
divergir. Beneficio colateral: hoy, si falta `VITE_API_URL`, el bundle apunta en silencio a
`http://localhost:3000` (`config/env.ts:2`); con el script el deploy falla. Mientras la CSP sea
Report-Only, cuando la rama llegue a `main` PROD también recibirá Report-Only (no peor que hoy); el paso
a bloqueante es un cambio de una línea para ambos.

## 5. Datos

Sin migraciones ni índices. Retrocompatible. Tabla de migraciones de `CLAUDE.md` sin cambios.

## 6. Rendimiento y escalabilidad

- Cabeceras: costo nulo. CSP ~600 caracteres por respuesta.
- `fetch-depth: 0`: repo pequeño (187 commits, ~1100 archivos): segundos.
- gitleaks: binario ~10 MB, escaneo de rango + árbol en segundos. Debe correr **antes** de `npm ci`
  para no escanear `node_modules` con `gitleaks dir`.

## 7. Alternativas descartadas y decisión

- Comodín `https://*.azurewebsites.net` / `*.blob.core.windows.net` en `connect-src`: permite exfiltrar a
  cualquier app/cuenta de Azure de terceros. Descartada.
- Listar en el JSON ambos orígenes de API (DEV y PROD): simple, pero diverge en silencio si cambia la
  variable y PROD acepta hablar con DEV. Descartada.
- CSP por `<meta>` con `%VITE_API_URL%` de Vite: `<meta>` no admite `frame-ancestors` ni Report-Only.
  Descartada.
- `style-src 'unsafe-inline'` preventivo: el build no lo necesita (verificado). Descartada.
- `gitleaks-action`: requiere licencia en organizaciones (acordado). Descartada.
- Escaneo del historial completo + `.gitleaksignore` con la huella de la URL de n8n: robusto, pero
  publica huellas de historial y obliga a recalibrar al subir de versión. Descartada a favor del rango.
- `--baseline-path` con reporte JSON: mantener el reporte es frágil. Descartada.
- `husky`: dependencia npm (acordado). Descartada.

**Decisión recomendada**

- **H2**: CSP de 4.2 en Report-Only + XFO + HSTS en `globalHeaders`; marcador `__ORIGEN_API__` sustituido
  en el workflow por script probado.
- **H3a** (verificado, ver 7.1): sin fuga a terceros; se agrega defensa en profundidad en la ruta `/auth`
  (`Referrer-Policy: no-referrer`, `Cache-Control: no-store`) y prueba Vitest de `tomarTokenDeLaUrl`.
- **H8**: acción compuesta local + 5.º workflow sin filtro de rutas; hook `pre-commit` que **bloquea**
  si gitleaks no está instalado.

### 7.1 Verificación H3a

1. `Autenticacion.tsx:35` llama `window.history.replaceState(null, '', '/auth')` antes de
   `iniciarSesion` (correcto); el `useRef` evita doble proceso en StrictMode.
2. Recursos pedidos **antes** de que corra ese efecto: `/assets/index-*.js`, `/assets/index-*.css`,
   `favicon.png`, isotipo (todos `'self'`) y Google Fonts, porque el `@import` está en el CSS del
   `<link>` del `<head>` (se pide antes de ejecutar JS). Para Google Fonts el referrer es la URL de la
   hoja de estilos (`/assets/index-*.css`, sin query), no la del documento; aun si fuera el documento,
   `strict-origin-when-cross-origin` envía solo el origen a terceros. **No se filtra el token**.
3. Las peticiones *same-origin* sí llevan `Referer: …/auth?token=…` hacia la propia SWA (logs de Azure
   que la app no consume). La ruta `/auth` con `Referrer-Policy: no-referrer` lo elimina. Verificar en
   DEV con `curl -I https://<swa-dev>/auth` que la SWA aplica las cabeceras de la ruta cuando la sirve
   por `navigationFallback`.
4. `AuthProvider` no llama a la API en `/auth` (`AuthContext.tsx:83`); no hay `console.*` de URL ni
   analytics; ningún código lee `location.search`/`document.referrer` fuera de `useSearchParams`.
5. Riesgo residual (fuera de alcance): el token queda en `localStorage` (`sesion.service.ts`), legible
   por un XSS → H3b (backlog). La CSP reduce ese riesgo.

### 7.2 Diseño de gitleaks en CI

Acción compuesta `.github/actions/gitleaks/action.yml` (local; no es acción de terceros):

1. Variables fijas en el archivo: `GITLEAKS_VERSION` (última 8.x estable al implementar; el
   desarrollador la toma de `github.com/gitleaks/gitleaks/releases`) y `GITLEAKS_SHA256` del
   `gitleaks_<ver>_linux_x64.tar.gz`, copiado del `gitleaks_<ver>_checksums.txt` oficial y **escrito en
   el YAML** (no descargado en cada corrida: así fija el artefacto, no solo su integridad).
2. `curl -sSfL` → `echo "$GITLEAKS_SHA256  archivo" | sha256sum -c -` → `tar -xzf` a `$RUNNER_TEMP`.
3. Rango:
   - `push` con `github.event.before` ≠ `0000000000000000000000000000000000000000` y el commit existe
     (`git cat-file -e "$BEFORE^{commit}"`): `gitleaks git --log-opts="$BEFORE..$AFTER"`. Incluye los
     commits de las ramas mezcladas con `merge --no-ff` (alcanzables desde `after` y no desde `before`).
   - Primer push de la rama, push forzado cuyo `before` ya no existe, o `workflow_dispatch`: no hay rango;
     `::warning::` explicándolo (si `github.event.forced` es `true`, el aviso cita la prohibición de
     `DESPLIEGUE_AZURE.md` §7) y se sigue con el paso 4. No se bloquea el deploy por un push forzado.
4. Siempre, además: `gitleaks dir .` sobre el checkout (antes de `npm ci`). Cubre lo que esté hoy en el
   árbol aunque su commit quede fuera del rango (p. ej. docs empujados en un push que no disparó deploy).
   El árbol actual ya no contiene la URL de n8n.
5. Flags comunes: `--config .gitleaks.toml --redact --no-banner --exit-code 1 -v`. `.gitleaksignore` en
   la raíz (lo lee solo) para huellas aceptadas.
- `actions/checkout@v4` con `fetch-depth: 0` en los 5 workflows (con profundidad 1 `before` no existe).
- En los 4 de deploy: primer paso del job `build`/`build_and_deploy` tras el checkout.
- `secretos-gitleaks.yml`: `on: push` (todas las ramas) + `workflow_dispatch`, `permissions: contents:
  read`, sin `if: github.repository`: no usa secretos, así que puede correr también en `origin` (ver
  pregunta 4). Es el único que ve los push solo-docs.
- Límite: el CI del fork detecta tarde (el secreto ya está en `origin`). La barrera real es el pre-commit.

### 7.3 `.githooks/pre-commit` (sh POSIX, Git for Windows lo ejecuta con su `sh`)

- Si `command -v gitleaks` falla: mensaje claro (cómo instalar: `winget install Gitleaks.Gitleaks` o
  zip oficial; versión mínima = la de CI) y `exit 1` (**bloquea**: falla cerrado; `--no-verify` queda solo
  como emergencia documentada, y el CI lo detecta después).
- `gitleaks git --pre-commit --staged --redact --no-banner --config .gitleaks.toml`; con hallazgo,
  mensaje en español (qué hacer: quitar el secreto, rotarlo si salió del equipo, o agregar la huella a
  `.gitleaksignore` si es falso positivo) y `exit 1`.
- `.gitattributes` con `.githooks/* text eol=lf`: el repo tiene `core.autocrlf=true` y un shebang con
  CRLF rompe el hook. Bit ejecutable con `git update-index --chmod=+x .githooks/pre-commit`.
- Activación una vez por clon: `git config core.hooksPath .githooks` (no hay hooks propios en
  `.git/hooks`, nada que migrar).

### 7.4 `.gitleaks.toml`

- `[extend] useDefault = true`.
- Reglas propias (todas con `keywords` para rendimiento y `allowlist` de marcadores: `<…>`, `{{…}}`,
  `${…}`, `\*{3,}`, `changeme`, `xxx+`, cadena vacía):
  1. `password-en-json`: `"(password|passwd|pwd|contrase(ñ|n)a)"\s*:\s*"([^"]{4,})"`, grupo 2. **No**
     incluir `clave` (choca con `"clave": "PLA001"` de permisos).
  2. `contrasena-texto`: `(?i)contrase(ñ|n)a\s*[:=]\s*["']?([^\s"'<>{}]{4,})`, keyword `contrase`.
  3. `password-asignado` (cadenas de conexión y `.env` pegados): `(?i)\b(password|pwd)\s*=\s*([^;'"\s]{4,})`.
  4. `azure-storage-account-key`: `AccountKey=([A-Za-z0-9+/]{86}==)`.
  5. `azure-sas-firma`: `[?&]sig=([A-Za-z0-9%+/]{30,}(=|%3D){0,2})` (la app emite SAS; las pruebas usan
     `sig=abc`, no choca).
  6. `n8n-webhook`: `https://[a-z0-9-]+\.app\.n8n\.cloud/webhook/[^\s"'<>]+` (los `claudeplans` solo
     dicen `n8n.cloud`, no choca; el historial sí, pero queda fuera del rango).
- Allowlist global de rutas: `package-lock\.json$`, `^front/dist/`, `^dist/`. Nada más: `postman/`
  (espejo de Postman Cloud, puede traer valores de entorno reales) y `src/data/realData.js` se escanean.

**Falsos positivos esperables en el árbol actual** (búsqueda con `git grep`; calibrar con el binario):
`back/conexion.prod.example.json:6` (`"password": "<contraseña>"`, cubierto por la allowlist `<…>`);
`postman/postman/environments/LOCAL.environment.yaml` (valores vacíos); `n8n/planograma-vision-workflow.json`
(ids sintéticos `a1000000-…`, nombres de credenciales sin valor); nombres de secrets en los workflows
(`AZUREAPPSERVICE_CLIENTID_7856…`) que podrían disparar `generic-api-key`; `package-lock.json`
(`integrity`, excluido); `data-fuente/` (Excel binarios). No se hallaron JWT (`eyJ…`), `AccountKey=`,
`sk-…`, `Bearer` largos ni `-----BEGIN` en archivos versionados. Tarea de calibración obligatoria:
`gitleaks dir .` sobre un clon limpio (no sobre la copia de trabajo, que tiene `back/.env`) y
`gitleaks git` del historial completo con `--redact`, solo para conocer el ruido; cada hallazgo del
árbol se corrige o se justifica en `.gitleaksignore`.

## 8. Preguntas abiertas (para David)

1. **¿CAO abre Planogramas en un iframe o por redirección/nueva pestaña?** El código solo muestra que
   llega a `/auth?token=`. Si lo embebe, `X-Frame-Options: DENY` (que se aplica desde el día 1, aun con
   CSP en Report-Only) rompe el login; habría que usar `frame-ancestors <origen CAO>` y quitar XFO.
2. ¿Las imágenes de producto vienen solo de `stiboprd.blob.core.windows.net`? Consulta sugerida en DEV y
   PROD: hosts distintos de `Producto.imagen_url` (`SUBSTRING(imagen_url, 1, CHARINDEX('/', imagen_url, 9))`
   agrupado). Report-Only lo confirmará igual.
3. ¿El nombre exacto del host de la cuenta de storage en PROD es `planogramasstorage` (mismo que DEV)?
   Los docs dicen que sí; si fuese otra cuenta, pasa a ser un segundo marcador.
4. ¿`secretos-gitleaks.yml` debe correr también en `origin` (`jdaetzcemaco`)? Recomendado sí (detecta
   antes de publicar; no usa secretos). Requiere Actions habilitado allí.
5. ¿Se configura `VITE_CAO_PORTAL_URL` en los workflows? Hoy no existe y el botón "volver a CAO" no se ve
   en DEV/PROD (si se agrega, es navegación: no cambia la CSP).

## 9. Para UX y para Seguridad

### Para UX

No aplica (sin cambios de pantalla).

### Para Seguridad

1. CSP de 4.2: validar `connect-src` con `wss://api.openai.com` (dictado con secreto efímero) y la
   ausencia deliberada de `'unsafe-inline'` en `style-src`.
2. Pregunta 1 (iframe de CAO) antes de fijar `X-Frame-Options: DENY`.
3. H3a: si la defensa en `/auth` (`no-referrer`, `no-store`) basta o se quiere `no-referrer` global.
4. Diseño de gitleaks: rango + árbol vs. historial completo; que un push forzado solo avise; que el hook
   bloquee sin gitleaks instalado; reglas 7.4.
5. Extra para decidir: `abrirAdjunto` abre `window.open('', '_blank')` sin `noopener` y luego navega al
   SAS (la pestaña de Azure conserva `window.opener`); propuesta mínima: `ventana.opener = null` antes de
   asignar `location`. Y si se agrega `Permissions-Policy` (`camera=(), geolocation=(), microphone=(self)`).

## 10. Deuda detectada

(IDs tentativos; `DT-105` ya está tomado por `2026-12-02-hardening-back`.)

| ID | Deuda | Severidad |
|---|---|---|
| DT-106 | CSP en Report-Only sin colector (`report-to`): las violaciones solo se ven abriendo la consola; pasar a bloqueante es un paso manual pendiente | Media |
| DT-107 | El pre-commit es opcional por clon (`core.hooksPath`); un clon sin activarlo empuja secretos a `origin` y el CI del fork los ve tarde | Media |
| DT-108 | `VITE_CAO_PORTAL_URL` no se configura en los workflows: el botón para volver a CAO nunca aparece en DEV/PROD | Baja |
| DT-109 | `abrirAdjunto` conserva `window.opener` en la pestaña del SAS (si Seguridad no lo incluye en este cambio) | Baja |
| DT-110 | La CSP depende de hosts de terceros (Stibo vía CATI, OpenAI, Google Fonts): un cambio de CDN rompe imágenes/voz cuando sea bloqueante; conviene autohospedar las fuentes | Baja |
