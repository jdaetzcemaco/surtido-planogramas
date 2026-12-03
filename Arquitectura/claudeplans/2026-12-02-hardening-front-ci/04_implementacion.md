# 04 — Implementación · Hardening front y CI (H2, H3a, H8)

Rama `seg/hardening-front-ci` (base `07d222b`). Sin commits ni push. T11 fuera de alcance (no se tocó `.claude/`).

## Estado por tarea

| ID | Estado | Archivos |
|---|---|---|
| T1 | Completa | `front/public/staticwebapp.config.json` |
| T2 | Completa | `front/scripts/configSwa.mjs`, `front/scripts/configSwa.test.mjs` |
| T3 | Completa | `front/src/utils/tokenDeAcceso.ts`, `front/src/utils/tokenDeAcceso.test.ts`, `front/src/pages/Autenticacion/Autenticacion.tsx` |
| T4 | Completa | `front/src/utils/adjuntoArchivo.ts` (`ventana.opener = null` antes de navegar al SAS) |
| T5 | **Parcial**: archivos escritos; calibración pendiente (gitleaks no instalado) | `.gitleaks.toml`, `.gitleaksignore` (solo comentarios, sin huellas aún) |
| T6 | **Parcial**: archivos escritos y con `bash -n` correcto; `probar-reglas.sh` sin ejecutar | `.github/actions/gitleaks/action.yml`, `escanear.sh`, `probar-reglas.sh` |
| T7 | Completa (sin ejecutar en CI) | `.github/workflows/secretos-gitleaks.yml` |
| T8 | Completa (sin ejecutar en CI) | los 4 workflows de despliegue |
| T9 | Completa; pruebas A-20 parciales | `.githooks/pre-commit` (modo `100755`, `i/lf`), `.gitattributes` |
| T10 | Completa (en árbol de trabajo, sin commit) | `Arquitectura/DESPLIEGUE_AZURE.md`, `CLAUDE.md`, `Arquitectura/ESTRUCTURA_FRONTEND.md`, `Arquitectura/DEUDA_TECNICA.md` |

## Verificación ejecutada

- `cd front && npm test`: 17 archivos, 200 pruebas, todas en verde (incluye `scripts/configSwa.test.mjs`, 31 pruebas, y `tokenDeAcceso.test.ts`, 5).
- `npx tsc -b`: sin errores.
- `npm run lint`: `oxlint` sin errores en mis archivos (solo warnings preexistentes del resto). `stylelint` reporta 29 errores / 439 warnings en CSS preexistentes de `src/components/**`; mismos números sin mis cambios, ninguno en archivos tocados.
- `npm run build` con `VITE_API_URL=https://planogramas-api-dev-xxx.azurewebsites.net/api/v1` (valor de ejemplo): correcto. Luego `node scripts/configSwa.mjs aplicar` sobre `dist/`: `connect-src 'self' https://planogramas-api-dev-xxx.azurewebsites.net https://planogramasstorage.blob.core.windows.net wss://api.openai.com/v1/realtime` (última directiva, sin `/api/v1`). Un segundo `aplicar` falla a propósito (el marcador ya no está) y `validar` con una URL válida responde bien.
- Back: no se tocó nada; no se corrió `npm test`.
- Hook: `sh -n` correcto; con gitleaks ausente del `PATH` bloquea con mensaje en español y `exit 1` (probado aquí, porque gitleaks no está instalado). Comparación de versiones del `awk` verificada con 8.30.1 (igual), 8.29.9 (menor), 8.30.2 y 9.0 (mayor), 8.9.0 (menor). La lectura de `GITLEAKS_VERSION` desde `action.yml` da `8.30.1`.
- `.gitleaks.toml` parsea con `tomllib`. Ningún archivo de `.github/`, `.githooks/` ni `.gitleaks.toml` contiene el literal del marcador de excepción en línea.
- YAML: no hay `pyyaml` local; revisión visual del diff de los 4 workflows (mismos pasos en ambos fronts, salvo `VITE_API_URL_DEV`/`VITE_API_URL`).

## gitleaks: versión, hash y por qué no se calibró

- Versión elegida: **8.30.1** (última 8.x estable, `api.github.com/repos/gitleaks/gitleaks/releases/latest`).
- SHA-256 de `gitleaks_8.30.1_linux_x64.tar.gz`: `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb`, copiado del `gitleaks_8.30.1_checksums.txt` oficial (texto, bajado con `curl` desde el release; **no se bajó el binario**). Sin `gh` local. No hay segunda fuente independiente: el revisor o David pueden confirmarlo contra la página del release.
- gitleaks no está instalado, así que **no se corrió ninguna prueba que lo requiera** (calibración T5, `probar-reglas.sh`, A-20 con secreto *staged*, pruebas en rama descartable).

## Pendientes para David (con gitleaks 8.30.1 instalado: `winget install Gitleaks.Gitleaks`)

1. **Sintaxis TOML contra la versión real** (primero, para detectar errores de config):
   `gitleaks version` y `gitleaks dir . --config .gitleaks.toml --no-banner --redact` en cualquier carpeta de prueba. Se usó `[[allowlists]]` con `regexTarget = "secret"` y `paths`, válidos desde 8.25; confirmar que no da error.
2. **Calibración (T5) en un clon limpio**, nunca en la copia de trabajo (tiene `back/.env`). Hacerla **después** de que el coordinador commitee esta rama, para que el clon incluya los archivos nuevos:
   ```bash
   git clone --branch seg/hardening-front-ci <ruta-o-url-de-origin> "$TMP/calibracion" && cd "$TMP/calibracion"
   gitleaks dir . --config .gitleaks.toml --redact --no-banner --ignore-gitleaks-allow -v
   gitleaks git . --log-opts="HEAD --not 0b7ce83d4287972c28ddc11be03db3599120be06" --config .gitleaks.toml --redact --no-banner --ignore-gitleaks-allow -v
   ```
   Cada hallazgo: corregirlo o aceptarlo en `.gitleaksignore` (huella + línea anterior `# motivo · AAAA-MM-DD · quién`). Falsos positivos esperables: `postman/postman/environments/LOCAL.environment.yaml`, `n8n/planograma-vision-workflow.json`, `AZUREAPPSERVICE_*` en los workflows, prosa con "contraseña". Anotar aquí el número de huellas y el conteo del historial completo (`gitleaks git . --redact --no-banner` sin `--log-opts`, solo para conocer el ruido).
3. `bash .github/actions/gitleaks/probar-reglas.sh "$(command -v gitleaks)"` (Git Bash). Debe imprimir `OK` en los 10 casos. Si falla alguno, ajustar la regla correspondiente (ver desviación 1).
4. **Hook (A-20)**, con `git config core.hooksPath .githooks` y un secreto falso, sin dejar commit: a) `printf 'Account''Key=%s==' "$(head -c 66 /dev/urandom | base64 | tr -d '\n' | cut -c1-86)" > falso.txt && git add falso.txt && git commit -m x` debe bloquearse con mensaje en español y valor `REDACTED`; luego `git restore --staged falso.txt && rm falso.txt`. b) `PATH=/usr/bin git commit ...` (sin gitleaks) bloquea con instrucciones. c) Renombrar temporalmente `.gitleaks.toml` bloquea. d) Un commit normal pasa.
5. Confirmar `git ls-files -s .githooks/pre-commit` = `100755` en el commit final (ya está en el índice; el `git update-index --chmod=+x` se hizo y `.githooks/pre-commit` y los tres archivos de `.github/actions/gitleaks/` están marcados con `git add -N`/`A` para eso).

## Procedimiento para la rama descartable `prueba/gitleaks-<fecha>` (A-13..A-19) — lo ejecuta el coordinador

Requisitos: esta rama ya commiteada y empujada a `origin` (el workflow `secretos-gitleaks.yml` debe existir en la rama), `gh` o la UI de Actions, y confirmación de David. **Nunca empujar al fork, nunca `--force`.** Todos los secretos son falsos y generados al momento. Cada caso parte de la rama de la implementación (`BASE=seg/hardening-front-ci`) como ramas separadas para que cada resultado sea inequívoco; todas se borran al final.

**Paso 0 — push limpio (calibración en CI, sin secretos)**: es la calibración de T5 que no se pudo hacer local. Empujar `seg/hardening-front-ci` (ya commiteada, sin ningún secreto de prueba) a `origin` y esperar a `secretos-gitleaks`. Si queda **rojo** por falsos positivos de las reglas por defecto (`postman/`, `n8n/`, `Arquitectura/`, nombres `AZUREAPPSERVICE_*`) o por un error de sintaxis de `.gitleaks.toml`, o falla `probar-reglas.sh`, leer el log (`gh run view <id> --log`, valores redactados), copiar la huella exacta que imprime cada escaneo (`git` y `dir` pueden pedir líneas distintas; ver `DESPLIEGUE_AZURE.md`), agregarla a `.gitleaksignore` con `# motivo · fecha · quién` o corregir el archivo, y repetir hasta verde. Anotar aquí el número de huellas. **No se continúa con A-13..A-19 hasta tener este verde**, y los workflows de despliegue no deben publicarse antes. Este mismo paso confirma que el repo actual pasa en verde con el código vigente.

Los secretos falsos de los casos siguientes **se generan en el momento, en la terminal, y nunca se escriben en ningún archivo versionado de esta carpeta** (por eso aquí solo hay comandos que los arman por concatenación).

Generador de secreto falso (no usar valores reales; es 86 caracteres aleatorios):
```bash
FALSO="$(head -c 66 /dev/urandom | base64 | tr -d '\n' | cut -c1-86)"
printf 'Account''Key=%s==\n' "$FALSO"      # línea de prueba
```
Las `''` parten el literal en el comando para que el propio comando no se confunda con un secreto.

| ID | Rama | Commits | Resultado esperado |
|---|---|---|---|
| A-13 | `prueba/gitleaks-a13` | 1 commit que agrega `prueba-secreto.txt` con la línea falsa | `secretos-gitleaks` **rojo**; el log muestra `REDACTED`, no el valor |
| A-14 | `prueba/gitleaks-a14` | commit A agrega el archivo; commit B lo borra (`git rm`); un solo `git push` de ambos | **Rojo** (lo detecta el escaneo de commits aunque el árbol quede limpio) |
| A-15 | `prueba/gitleaks-a15` | igual que A-14, rama nueva (que es el caso de A-14: confirmar que no hay `event.before` útil) | **Rojo**. La variante con push forzado **no se ejecuta** (prohibido por `DESPLIEGUE_AZURE.md` §7) |
| A-16 | (sin rama) | `gh workflow run secretos-gitleaks.yml --ref develop` | **Verde**; log con `gitleaks: N commits escaneados desde la base`. Nota: `develop` no tiene aún el workflow; si no existe en `develop`, correrlo sobre `seg/hardening-front-ci` |
| A-17 | `prueba/gitleaks-a17` | cambiar un carácter de `GITLEAKS_SHA256` en `action.yml` | **Rojo** con `sha256sum: ... FAILED` antes de ejecutar el binario |
| A-18 | `prueba/gitleaks-a18` | agregar `prueba.txt` con `printf '%s = "%s"  # %s\n' 'pass''word' "$(head -c 9 /dev/urandom | base64 | tr -dc A-Za-z0-9)" 'gitleaks'':allow'` (valor aleatorio generado al momento) | **Rojo** (`--ignore-gitleaks-allow` y rechazo del marcador) |
| A-19 | `prueba/gitleaks-a19` | un commit que solo agrega una línea de comentario a `.gitleaksignore` | **Verde** con `::warning::` (configuración de gitleaks modificada) y la línea en el resumen del job |

**Declaración explícita a David antes de ejecutar**: los commits con secreto falso usan `git commit --no-verify`, excepción deliberada y solo para esta prueba (justo lo que el CI debe atrapar); no es precedente de `CLAUDE.md` ni de `DESPLIEGUE_AZURE.md` §7.

Flujo por caso: `git switch -c prueba/gitleaks-aNN seg/hardening-front-ci`, hacer el cambio, `git commit` (el hook local, si está activo y gitleaks instalado, **bloqueará los commits con secreto falso**: para estos casos de prueba usar `git commit --no-verify`, que es justamente lo que el CI debe atrapar; esto es una excepción de la prueba, no una práctica), `git push origin prueba/gitleaks-aNN`.
Ver el resultado:
```bash
gh run list --repo jdaetzcemaco/surtido-planogramas --workflow secretos-gitleaks.yml --branch prueba/gitleaks-aNN --limit 1
gh run view <id> --repo jdaetzcemaco/surtido-planogramas --log        # buscar REDACTED / "commits escaneados" / FAILED
```
Al terminar: `git push origin --delete prueba/gitleaks-a13 prueba/gitleaks-a14 ...` y `git branch -D` locales. Nota: los commits con secreto falso quedan en la caché de GitHub hasta su recolección; al ser falsos no es un riesgo, pero hay que **no** generarlos con valores reales.

Al publicar a DEV (fuera de este plan): A-09b, A-10, A-12 y el recorrido sin violaciones de CSP, según `PLAN.md` y la nueva sección de `DESPLIEGUE_AZURE.md`.

## Desviaciones respecto al plan

1. **`password-asignado` acepta comilla opcional** (y, desde la ronda 1, prefijos y sufijos con `_`): con la regex literal del plan, una asignación con el valor entre comillas no se detectaba y A-18 lo exige. Puede subir el ruido de falsos positivos; la calibración lo dirá.
2. **El lint exige además que existan** las directivas de valor exacto (`default-src`, `script-src`, `object-src`, `base-uri`, `form-action`, `frame-ancestors`, `frame-src`). El plan decía "valores exactos" y la mutación "quitar `frame-ancestors`" (A-08) no fallaba sin esa comprobación.
3. `escanear.sh` usa `${RUNNER_TEMP:-${TMPDIR:-/tmp}}` para poder ejecutarse fuera de Actions; en CI `RUNNER_TEMP` siempre existe.
4. `probar-reglas.sh` arma el carácter "ñ" con `printf '\303\261'` y los literales sensibles con variables concatenadas, para que el script no dispare `gitleaks dir .` (no verificable sin gitleaks).
5. `git add -N` sobre `.github/actions/gitleaks/*` y `git add` sobre `.githooks/pre-commit` (necesario para fijar el modo 100755 con `git update-index --chmod=+x`). El coordinador debe commitearlos; no se hizo commit.
6. Los 5 workflows: no se comparó con `diff` el par de fronts tal cual por diferencias de nombres; se revisó el diff de cada uno (ver Verificación).

## Bloqueos

- gitleaks no instalado y no autorizado a descargar binarios: T5 (calibración), `probar-reglas.sh` y A-13..A-20 quedan pendientes como se describe arriba. Sin ellos, **no está demostrado** que las reglas de `.gitleaks.toml` cumplan A-21..A-23, ni que el repo actual pase en verde `gitleaks dir .` (ver `.gitleaksignore` vacío: es esperable que la calibración agregue huellas).
- T11 queda fuera por decisión de la aprobación 1.

## Deuda

Registrada en `Arquitectura/DEUDA_TECNICA.md` (filas y sección de detalle): DT-106, DT-107, DT-108, DT-110, DT-116, DT-117, DT-118, DT-119 (DT-109 no se asigna: C-09 implementado). IDs verificados libres antes de usarse. Deuda adicional detectada:
- `configSwa.mjs aplicar` no es idempotente (falla si el marcador ya fue sustituido): correcto para CI (siempre sobre un `dist/` nuevo), pero incómodo en pruebas locales; no se registra como DT.
- El filtro `paths` de los workflows de despliegue hace que el gitleaks de esos jobs corra solo cuando cambian `front/**`/`back/**`; la cobertura total la da `secretos-gitleaks.yml` (diseñado así en el plan).

## Correcciones ronda 1

Fuentes: `05_revision_seguridad.md` y `05_revision_calidad.md`.

| Hallazgo | Acción |
|---|---|
| Seg I-01 | `password-asignado` pasa a `(?i)(password|passwd|pwd)[a-z0-9_]*\s*=\s*["']?([^;'"\s]{4,})` (sin el límite de palabra inicial, con prefijo y sufijo `_`; `entropy = 2.5` intacta, keyword `passwd` agregada). Caso nuevo `a22-dotenv-prefijo` (formato dotenv con prefijo `DB_`) en `probar-reglas.sh`. Sin ejecutar gitleaks: se valida en el paso 0 del procedimiento |
| Seg I-02 | Se quitaron los valores literales de A-18, A-21..A-23 y de la prueba de reglas en `PLAN.md` y `02_seguridad.md` (descritos sin valor; los concretos viven en `probar-reglas.sh`, armados por concatenación); también `"maxxxi2024"`/`"Pa***2024"` y los `AccountKey=` de ejemplo. `04_implementacion.md` y los `05_*.md` revisados con grep: sin pares clave/valor que disparen las reglas (los que mencionan reglas no llevan valor). El procedimiento de rama de prueba genera los falsos en el momento |
| Seg M-01 | `lintearFuente` y los valores exactos comparan en minúsculas. Mutaciones nuevas en A-08: `'UNSAFE-INLINE'`, `DATA:`, `HTTPS:`, `'SELF'` + `'Unsafe-Eval'` |
| Seg M-02 | En rama nueva o `workflow_dispatch` el aviso de configuración compara contra `merge-base(SHA, origin/develop)` (con respaldo en la base). No verificable sin CI |
| Seg M-03 | El aviso cubre además `.github/actions/gitleaks/` y `.github/workflows/`; DT-117 ampliada |
| Seg M-04 / Cal M-02 | El rechazo del marcador usa `git log -p --diff-merges=first-parent`. Para `gitleaks git` no se agregó `-m` (no se puede probar sin gitleaks); registrada **DT-126** (siguiente libre tras DT-125, verificado) |
| Seg M-05 | Allowlist de marcadores sin el `?` final (`...|x{3,})$`), como en C-16. **Nota**: el plan T5 decía `?` (para cubrir el vacío); el revisor pidió la forma de C-16 y se siguió |
| Cal I-01 | No se baja gitleaks. La calibración se hará en CI: paso 0 (push limpio) del procedimiento, antes de A-13..A-19 |
| Cal I-02 | `DESPLIEGUE_AZURE.md` documenta que las huellas de `git` y `dir` difieren y cómo agregar una excepción correcta |
| Cal M-01 | El `awk` reconoce la cabecera de archivo solo tras `diff --git` y antes de `@@` |
| Cal M-03 | Quitada la asignación muerta `RANGO` |
| Cal M-04 | La guarda de ruta exige `/dist/staticwebapp.config.json` (prueba con carpeta `notdist`); `aplicar` valida la URL una sola vez para imprimir el origen |
| Cal M-05 | `git add` explícito de `.github/actions/gitleaks/`, `.gitattributes`, `.gitleaks.toml`, `.gitleaksignore`, `secretos-gitleaks.yml`, `.githooks`, `front/scripts` y `tokenDeAcceso*`. `git diff --cached --stat`: 12 archivos, 826 inserciones, con contenido real (`git ls-files -s`: hook `100755`, los 3 de la acción con blob propio, no `e69de29`) |
| Cal M-06 | `CLAUDE.md`: el comentario de `npm test` del front menciona `front/scripts/*.test.mjs` |
| Cal M-07 | Declaración explícita sobre `--no-verify` en el procedimiento de la rama de prueba |

Verificación: `cd front && npm test` 17 archivos, 205 pruebas en verde; `npx tsc -b` sin errores; `node --check scripts/configSwa.mjs` correcto; `bash -n` de `escanear.sh` y `probar-reglas.sh` correcto; `.gitleaks.toml` parsea con `tomllib`. Sin `node --test` aplicable (los scripts tocados corren con Vitest, ya incluidos). Back sin cambios.

## Calibración y pruebas en CI (coordinador, 2026-12-03)

Ejecutadas en `origin` con ramas descartables creadas con `git commit-tree` (sin pasar por el hook; no hizo falta `--no-verify`) y **borradas al terminar** (`git ls-remote --heads origin 'prueba/*'` vacío).

| Caso | Run | Resultado |
|---|---|---|
| Paso 0, calibración 1 (`fb533ba`) | 47151949480 | **Rojo**: escaneo de commits limpio (9 commits); `gitleaks dir` con 3 falsos positivos, todos marcadores de ejemplo: `back/.env.example:10` (`tu_..._aqui`, regla `password-asignado`) y dos líneas de `claudeplans/2026-12-01-sip-09-vision-backend/` (`valor_de_api_key_n8n`, `generic-api-key`) |
| Corrección | — | En `.gitleaks.toml`, allowlist de marcadores: regex anclada `^(tu_[a-z_]+_aqui\|valor_de_[a-z0-9_]+)$` (solo minúsculas y `_`), en lugar de huellas por línea en `.gitleaksignore` (las de `dir` cambian si se mueven las líneas). En `probar-reglas.sh`: `calib-marcador-tu-aqui` y `calib-marcador-valor-de` (no detecta) y `calib-no-marcador` (detecta) |
| Paso 0, calibración 2 (`64bab10`) | 47160486862 | **Verde**; `probar-reglas.sh` sin fallas; aviso de configuración modificada |
| A-13 | 47162671961 | **Rojo**; `azure-storage-account-key`, log con `REDACTED` |
| A-14 (agrega y borra, un push) | 47162670598 | **Rojo**; lo detecta el escaneo de commits aunque el árbol quede limpio |
| A-15 (mismo caso, rama nueva) | 47162670842 | **Rojo** |
| A-17 (un carácter del SHA-256) | 47162670967 | **Rojo**: `sha256sum: ... FAILED` antes de extraer el binario |
| A-18 (marcador de excepción en línea) | 47162672176 | **Rojo**; `--ignore-gitleaks-allow` ignora el marcador (`password-asignado`, `REDACTED`) |
| A-19 (comentario en `.gitleaksignore`) | 47162671464 | **Verde** con el aviso de configuración modificada |

Pendientes: **A-16** (`workflow_dispatch` sobre `develop`; requiere el workflow en `develop` y `gh`, que no está instalado) y **A-20** (hook local; requiere gitleaks instalado por David). Observación: el log de un hallazgo en commits muestra autor y correo del commit (ya públicos en el historial); no es fuga nueva.
