# 05 — Revisión de seguridad del diff · Hardening front y CI (H2, H3a, H8) · ronda 1

Diff revisado: `git diff 07d222b` + índice (`.githooks/pre-commit`) + archivos nuevos sin seguimiento, rama
`seg/hardening-front-ci`. Contra `02_seguridad.md` (C-01..C-19, A-01..A-25), `PLAN.md` y `04_implementacion.md`.
T11/C-18 fuera de alcance por decisión de David (aprobación 1); no se evalúa.

**Resultado: 0 bloqueantes · 2 importantes · 5 menores.** Los controles bloqueantes C-01, C-02, C-03, C-04,
C-10, C-11, C-12 y C-13 están implementados como se diseñaron. Queda **condicionado** a lo que no se pudo
ejecutar sin gitleaks (calibración T5, `probar-reglas.sh`, A-13..A-20): ver §3.

## 1. Verificación de controles

| Control | Estado | Evidencia |
|---|---|---|
| C-01 validación `VITE_API_URL` | Cumple | `configSwa.mjs:12-33`: regex sobre el valor crudo (sin `trim`), `new URL().origin` revalidado, rechazo de IP literal / `127.` / `localhost`. Mensajes sin el valor (`:5`, prueba "el mensaje de error no incluye el valor") |
| C-02 sustitución estructural | Cumple | `configSwa.mjs:137-156`: marcador = 1 en el texto, `JSON.parse`, reemplazo solo en la clave CSP, lint posterior con `conMarcador:false` (marcador = 0 en todo el JSON), escribe solo en `dist/` (`:166-170`). `String.replace` con `$` no es explotable: la regex no admite `$` |
| C-03 invocación en workflows | Cumple | Ambos fronts: `VITE_API_URL` por `env:` del paso, `validar` antes de `npm ci/build`, `aplicar` después y antes del deploy, sin `continue-on-error` |
| C-04 lint de la CSP | Cumple, con M-01 | `configSwa.mjs:64-134`; prueba sobre `public/` y `index.html` sin `<meta>` CSP (`configSwa.test.mjs:125-133`); mutaciones A-08 rechazadas. 36/36 pruebas en verde (`npx vitest run scripts/configSwa.test.mjs src/utils/tokenDeAcceso.test.ts`) |
| C-05 contenido | Cumple | Sin `*`; `data:` solo en `img-src`; `blob:` en `img/media/worker-src`; sin `'unsafe-inline'`; `connect-src` última; `wss://api.openai.com/v1/realtime` con ruta |
| C-06 XFO / HSTS | Cumple | `staticwebapp.config.json:9-10`, valores exactos verificados por el lint |
| C-07 token fuera de la URL | Cumple | `tokenDeAcceso.ts:7-11`: `replaceState(null,'','/auth')` si existe la clave (vacía o repetida) antes de devolver; sin `console.*` |
| C-08 `/auth` | Cumple (falta A-09b en DEV) | `staticwebapp.config.json:14-18`: `no-referrer`, `no-store`, `rewrite` a `/index.html`; el lint lo exige |
| C-09 `opener` | Cumple | `adjuntoArchivo.ts:58-59`: `ventana.opener = null` antes de navegar al SAS |
| C-10 rango determinista | Cumple | `escanear.sh:10-22`: SHAs validados con `^[0-9a-f]{40}$`, base debe existir **y** ser ancestro (falla cerrado); `rev-list --count` y error si rango vacío sin ser la base (`:44-49`); `fetch-depth: 0` en los 5. Base `0b7ce83` = punta actual de `develop` en `origin` y en el fork, ancestro de `HEAD` |
| C-11 binario fijado | Cumple | `action.yml:24-25` literales; `escanear.sh:26-35`: `curl --proto '=https' --tlsv1.2 -fsSL`, `sha256sum -c` antes de `tar`, solo el miembro `gitleaks`, ruta absoluta, versión comparada. **SHA-256 confirmado con fuente independiente**: la API de releases de GitHub (`/repos/gitleaks/gitleaks/releases/tags/v8.30.1`, campo `digest` calculado por GitHub) da para `gitleaks_8.30.1_linux_x64.tar.gz` `sha256:551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, idéntico al del YAML. Sin binario descargado |
| C-12 falla cerrado y primero | Cumple | En los 4 deploys el paso va tras `checkout` y antes de `setup-node`/`npm ci`; sin `continue-on-error` ni `|| true`; `--exit-code 1`; `set -euo pipefail` |
| C-13 sin secretos en logs | Cumple | `--redact` en CI (`escanear.sh:57`), hook (`pre-commit:44`) y `probar-reglas.sh:23`; sin `--report-path`, sin `upload-artifact` del reporte, sin `set -x`; el chequeo del marcador imprime solo nombres de archivo (`:65`) |
| C-14 permisos | Cumple | `secretos-gitleaks.yml`: `permissions: {}` + job `contents: read`, `timeout-minutes: 10`, sin `secrets.*`; `persist-credentials: false` en los 5; gitleaks nunca en un job con `id-token: write` (solo en `build`); el token de la SWA va en `with:` del paso de deploy, no en `env:` |
| C-15 bypass por configuración | Cumple, con M-02/M-03 | `--ignore-gitleaks-allow` en todas las invocaciones; rechazo del marcador en líneas agregadas (`escanear.sh:63-70`, excluye `*.md`, que igual se escanean con el flag); aviso por cambio de config (`:73-88`) |
| C-16 reglas | **Parcial** → I-01 | Allowlist anclada sobre el secreto; `password-en-json` con prefijos e insensible a mayúsculas; rutas solo lockfile y `dist/`. Falta cubrir `DB_PASSWORD=` (I-01). Calibración pendiente |
| C-17 hook | Cumple (A-20 parcial) | `100755` en el índice (`git ls-files -s`) y verificado en CI (`escanear.sh:38-41`); `.gitattributes` con `eol=lf`; sin gitleaks / versión menor / sin `.gitleaks.toml` / cualquier código ≠ 0 → `exit 1`; `cd` a la raíz; sin variable de escape |
| C-19 procedimiento | Cumple | `DESPLIEGUE_AZURE.md` §"Escaneo de secretos": rotar primero, no reescribir historia |

## 2. Hallazgos

### Importantes

**I-01 · `.gitleaks.toml:44` — `password-asignado` no detecta variables con prefijo (`DB_PASSWORD` en formato dotenv)**
La regex empieza con `\b(password|pwd)`; en `DB_PASSWORD` el carácter previo a `P` es `_` (carácter de
palabra), así que no hay límite de palabra y la regla no dispara. Es justo el nombre que usa el back
(`back/src/config/env.js:44`, `process.env.DB_PASSWORD`). Escenario: alguien copia su `back/.env` a un
`back/.env.ejemplo` (o lo pega en un `.md` de `Arquitectura/`) con la contraseña real de SQL en formato
dotenv; la regla propia no lo ve y `generic-api-key` de las reglas por defecto exige entropía ≥ 3.5, que una
contraseña humana de 8–12 caracteres no suele alcanzar → commit, CI en verde, secreto en `origin` y en el fork.
`probar-reglas.sh` no lo cubre (el caso `a22-prefijo` es solo JSON).
Corrección: permitir prefijo en el nombre, p. ej. `(?i)[a-z0-9_]*(password|passwd|pwd)\s*=\s*["']?([^;'"\s]{4,})`
(conservando `entropy = 2.5`), y agregar a `probar-reglas.sh` un caso `.env` con `DB_PASS""WORD=<valor de ~9
caracteres alfanuméricos>` → `detecta`. Revalidar el ruido en la calibración.

**I-02 · `PLAN.md:336-339` y `02_seguridad.md:245-247` — ejemplos literales de las pruebas A-21..A-23 que las
propias reglas detectan**
Los dos documentos de la carpeta del plan contienen en texto plano los valores de ejemplo de A-22/A-23
(clave tipo password en JSON con valor, `Contraseña:` con valor, cadena de conexión con `Password=`).
`password-en-json` no tiene umbral de entropía y los otros dos superan 2.5. Escenario: el coordinador
commitea la carpeta `Arquitectura/claudeplans/2026-12-02-hardening-front-ci/` → el pre-commit lo bloquea
(si está activo) o, con `--no-verify`, `secretos-gitleaks` y los 4 deploys quedan en rojo en todo push
posterior (`gitleaks dir .` ve el árbol), es decir, **no se puede desplegar** hasta arreglarlo, y la salida
tentadora sería excluir rutas, que C-16 prohíbe.
Corrección: reescribir esos ejemplos sin el valor literal (describirlos o remitir a los casos de
`probar-reglas.sh`, que ya arma los literales por concatenación). No usar huellas: en `dir` la huella
incluye la línea y se rompe con cualquier edición del documento. Verificar con la calibración (pendiente 2
de `04_implementacion.md`), que debe correr sobre el commit que ya incluya la carpeta del plan.

### Menores

**M-01 · `configSwa.mjs:64-75` — el lint compara palabras clave y esquemas con mayúsculas exactas**
Las palabras clave y esquemas de CSP no distinguen mayúsculas. Verificado: con `style-src … 'UNSAFE-INLINE'`,
`worker-src 'self' DATA: HTTPS:` o `img-src 'self' 'Unsafe-Eval'` en `public/staticwebapp.config.json`,
`lintearConfigSwa` devuelve `[]`. Escenario: una edición futura de la CSP debilita la política y la prueba
que debía impedirlo pasa. Corrección: comparar sobre `fuente.toLowerCase()` en `lintearFuente` (y en los
valores exactos), más una mutación en mayúsculas en A-08.

**M-02 · `escanear.sh:79-81` — el aviso de configuración modificada se emite siempre en ramas nuevas y en
`workflow_dispatch`**
Sin `event.before` útil (rama nueva: 40 ceros; dispatch: vacío) se compara contra `GITLEAKS_BASE_SHA`, que es
anterior a la creación de `.gitleaks.toml` y `.gitleaksignore`; el `::warning::` aparece en todo push de rama
nueva hasta adelantar la base. Escenario: el aviso se vuelve ruido, nadie lo mira cuando sí se debilita una
regla, y A-19 no distingue nada (saldría el aviso aunque el commit no tocara `.gitleaksignore`).
Corrección: en el caso sin `before`, comparar contra `git merge-base "$SHA_ACTUAL" refs/remotes/origin/develop`
(disponible con `fetch-depth: 0`) y caer en la base solo si no existe; o adelantar la base tras integrar esta rama.

**M-03 · `escanear.sh:78,80` y DT-117 — el aviso no cubre la propia acción ni los workflows**
El mismo push puede editar `.github/actions/gitleaks/escanear.sh`, `action.yml` o `secretos-gitleaks.yml`
(p. ej. quitar `--ignore-gitleaks-allow` o el `exit 1`) y la acción local corre la versión del commit escaneado,
sin aviso alguno. Corrección: agregar `.github/actions/gitleaks/` y `.github/workflows/` a las rutas del
`git diff --name-only` del aviso y ampliar el texto de DT-117 para incluirlos.

**M-04 · `escanear.sh:58,64` — los commits de merge no se escanean por su diff**
Tanto `gitleaks git --log-opts=…` como `git log -p` omiten el diff de los merges (sin `-m`/`--cc`), y el repo
integra con `merge --no-ff`. Escenario: un secreto metido al resolver un conflicto en el merge y borrado en un
commit posterior del mismo push no lo ve ni el escaneo de historia ni `gitleaks dir .`. Riesgo residual bajo;
registrarlo junto a DT-117/DT-118, o agregar `--log-opts="-m $SHA_ACTUAL --not $BASE"` si la calibración lo tolera.

**M-05 · `.gitleaks.toml:23` — la allowlist de marcadores difiere de C-16**
La regex termina en `)?$` (grupo opcional), por lo que también permite el secreto vacío. Inofensivo (un
secreto vacío no es un secreto), pero no es la regex aprobada; dejarla `^(…)$` para que coincida con el diseño.

## 3. Condiciones antes de integrar (no son hallazgos; los controles no están demostrados)

- Corregir I-01 e I-02 y luego correr, con gitleaks 8.30.1, la calibración en clon limpio (pendiente 2),
  `probar-reglas.sh` (pendiente 3) y A-20 (pendiente 4) de `04_implementacion.md`. Hasta entonces no está
  probado que `.gitleaks.toml` sea aceptado por 8.30.1 ni que el repo quede en verde.
- A-13..A-19 en ramas `prueba/gitleaks-*` de `origin` con secretos falsos, y A-09b/A-10/A-12 al publicar a DEV.
- Positivo verificado: `back/conexion.prod.json` (local, con credenciales) está en `.gitignore` y nunca se
  commiteó; si se forzara con `git add -f`, `password-en-json` lo detecta (valor no es marcador, sin umbral de entropía).

## 4. Deuda

Sin deuda nueva más allá de ampliar DT-117 (M-03) y, si no se corrige, anotar M-04 como residual.
