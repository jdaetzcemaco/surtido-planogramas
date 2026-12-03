# 05 — Revisión de calidad · Hardening front y CI (H2, H3a, H8) · Ronda 1

- **Diff revisado**: `git diff 07d222b` + índice (`.githooks/pre-commit`) + archivos nuevos sin seguimiento
  (`.gitattributes`, `.gitleaks.toml`, `.gitleaksignore`, `secretos-gitleaks.yml`, `front/scripts/`,
  `tokenDeAcceso.*`) y los intent-to-add de `.github/actions/gitleaks/`.
- **Contra**: `00_solicitud.md` (T11 fuera por decisión de David), `PLAN.md`, `04_implementacion.md`.

## Verificación ejecutada

| Comprobación | Resultado |
|---|---|
| `cd front && npm test` | 17 archivos, 200 pruebas en verde (incluye `scripts/configSwa.test.mjs` y `src/utils/tokenDeAcceso.test.ts`) |
| `npx tsc -b` | Sin errores |
| `npm run lint` | `oxlint` sin errores (solo warnings previos; ninguno en archivos del diff, `scripts/` incluido). `stylelint`: 29 errores / 439 warnings |
| ¿Los 29 errores de stylelint son preexistentes? | **Sí.** `lint:css` solo revisa `src/**/*.css` y el diff (rastreado y no rastreado) no contiene ningún `.css`: la intersección entre archivos con error y archivos tocados es vacía, así que la salida es idéntica a la de `07d222b` |
| ¿Algún workflow corre `npm run lint`? | **No.** Ningún `.github/workflows/*.yml` invoca `lint`; los fronts corren `npm ci`, `npm test`, `npm run build`. Los 29 errores no rompen ningún despliegue |
| YAML (5 workflows + `action.yml`) | Parsean con `js-yaml` (`name/on/jobs`; `secretos-gitleaks.yml` con `permissions`) |
| `.gitleaks.toml` / `staticwebapp.config.json` | TOML válido (`tomllib`); JSON válido |
| `bash -n escanear.sh`, `bash -n probar-reglas.sh`, `sh -n pre-commit` | Correctos |
| Índice | `.githooks/pre-commit` `100755`, `i/lf`; los 3 archivos de la acción en `i/none` (intent-to-add, ver M-05) |
| Base `0b7ce83` | Existe, es ancestro de `HEAD` (8 commits en el rango) y está en `origin/develop` y `fork/develop` |
| Pares de workflows | `diff` front DEV vs PROD: solo cabecera, nombre, rama, ruta del propio workflow, `VITE_API_URL_DEV`/`VITE_API_URL` y token. API DEV vs PROD: solo diferencias previas al cambio |

### Revisión de los despliegues existentes

- Orden de pasos correcto en los 4: `checkout` (`fetch-depth: 0`, `persist-credentials: false`) → gitleaks →
  `setup-node` → (front) `validar` → `npm ci`/test/build → (front) `aplicar` → deploy. Sin `continue-on-error`.
- `aplicar` escribe en `front/dist/staticwebapp.config.json` y el deploy usa `app_location: front/dist` con
  `skip_app_build: true`: la SWA no recompila, así que la sustitución llega a producción.
- `${{ vars.* }}` solo en `env:`; nunca dentro de `run:` (C-03). Rutas `working-directory: front` coherentes
  con `node scripts/configSwa.mjs`.
- Jobs `deploy` de la API intactos (`needs: build`; `id-token: write` solo ahí, gitleaks en `build`) (A-24 OK).
- `setup-node@v3` de PROD sin tocar (DT-09), como pide el plan.

## Hallazgos

### Bloqueantes

Ninguno en el código revisado.

### Importantes

**I-01 · Criterios de aceptación de H8 sin demostrar: hay que cerrarlos antes de integrar a `develop`**
- `.gitleaks.toml` (completo), `.gitleaksignore`, `.github/actions/gitleaks/escanear.sh:59-60`, `.githooks/pre-commit:43`.
- Problema: no se corrió gitleaks (no instalado): sin calibración T5, sin `probar-reglas.sh`, sin A-20. Los
  criterios "workflows pasan con el código actual" y "el hook bloquea un commit con un secreto de prueba"
  siguen sin evidencia. Revisé las reglas propias contra el árbol actual (solo nombres de archivo): `n8n-webhook`
  no coincide (los `.md` nombran el host sin `/webhook/…`); `azure-sas-firma` no coincide (`sig=` vacío o `abc`);
  `password-en-json` en `back/conexion.prod.example.json` queda cubierto por la allowlist (`<…>`). El riesgo
  restante son las **reglas por defecto** (`generic-api-key`, etc.) sobre `postman/`, `n8n/`, `Arquitectura/` y
  los nombres `AZUREAPPSERVICE_*`, más la validez de `[[allowlists]]` en 8.30.1.
- Escenario: se integra y se publica a DEV; `gitleaks dir .` encuentra un falso positivo de una regla por defecto
  en un archivo ya existente y **los 4 workflows de despliegue fallan** en el primer paso (front y API, DEV y
  PROD) hasta agregar huellas.
- Corrección: antes de mergear, ejecutar los pendientes 1-5 de `04_implementacion.md` (sintaxis TOML con la
  versión real, calibración en clon limpio, `probar-reglas.sh`, A-20) y el A-16 en la rama de `origin`;
  commitear las huellas resultantes. No hace falta cambiar código mientras eso salga en verde.

**I-02 · Huellas de `.gitleaksignore`: falta documentar que `git` y `dir` generan huellas distintas**
- `Arquitectura/DESPLIEGUE_AZURE.md` (sección "Escaneo de secretos", viñeta "Falsos positivos"), `.gitleaksignore:1-3`.
- Problema: el CI escanea con `gitleaks git` (huella `commit:archivo:regla:línea`) y con `gitleaks dir`
  (huella `archivo:regla:línea`); el pre-commit con `--staged` usa la segunda forma. Un falso positivo en un
  archivo modificado dentro del rango aparece en ambos y requiere **dos** líneas. Además la huella de `dir`
  depende del número de línea: insertar una línea arriba en ese archivo la invalida.
- Escenario: en la calibración se agrega solo la huella de `dir`; el siguiente deploy falla en `gitleaks git`.
  Meses después alguien edita `postman/…/LOCAL.environment.yaml` y todos los deploys fallan sin un secreto nuevo.
- Corrección: una frase en la viñeta de falsos positivos: "copiar la huella exacta que imprime cada escaneo
  (`git` y `dir` pueden pedir líneas distintas); si el archivo cambia de líneas, la huella de `dir` se
  regenera". Opcional: preferir corregir el archivo (p. ej. placeholder `<…>`) antes que aceptar la huella.

### Menores

**M-01 · `escanear.sh:72-75`: el `awk` confunde una línea agregada que empiece por `++ ` con una cabecera de archivo.**
Una línea nueva `++ x gitleaks:allow` sale en el diff como `+++ x gitleaks:allow`, se toma como cabecera y no se
rechaza. No abre hueco real (`--ignore-gitleaks-allow` sigue volviendo inerte el marcador), pero el control C-15
se puede esquivar. Corrección: reconocer la cabecera solo tras `diff --git` (p. ej. variable `encabezado=1` al ver
`^diff --git`, y tratar `+++ ` como cabecera solo si `encabezado`; ponerla en 0 al ver `^@@`).

**M-02 · `escanear.sh:73` y `:60`: `git log -p` (y el escaneo `git` de gitleaks) no muestran el diff de commits de merge.**
Un cambio introducido solo en la resolución de un conflicto no entra al rechazo del marcador ni al escaneo de
commits; el `gitleaks dir .` sí lo cubre si sigue en el árbol. Registrar como limitación en la sección de gitleaks
o agregar `--diff-merges=first-parent` al `git log` del paso 8.

**M-03 · `escanear.sh:80`: asignación muerta.** `RANGO="$SHA_ACTUAL --not $GITLEAKS_BASE_SHA"` nunca se usa (la
rama `else` llama a `git diff` con los SHAs directamente). Quitar la línea o usar la variable.

**M-04 · `front/scripts/configSwa.mjs:167`: la guarda de ruta acepta `…/notdist/staticwebapp.config.json`.**
`endsWith('dist/staticwebapp.config.json')` no exige separador antes de `dist`. Sin impacto en CI (usa la ruta por
defecto); para cumplir la intención ("nunca sobre `public/`") basta con `endsWith('/dist/staticwebapp.config.json')`.
También en `:173` se valida la URL una segunda vez solo para imprimir el origen; se puede reutilizar el valor.

**M-05 · Archivos de la acción en intent-to-add (`git add -N`, blob vacío en el índice).**
`.github/actions/gitleaks/{action.yml,escanear.sh,probar-reglas.sh}` aparecen como ` A` con `e69de29`. Un
`git commit` sin `git add` previo los dejaría fuera y todos los workflows fallarían en `uses: ./.github/actions/gitleaks`.
Al commitear: `git add .github/actions/gitleaks .gitattributes .gitleaks.toml .gitleaksignore .github/workflows/secretos-gitleaks.yml front/scripts front/src/utils/tokenDeAcceso*` y verificar `git ls-files -s` (el `100755` del hook ya está).

**M-06 · `CLAUDE.md:27`: el comentario de `npm test` del front sigue diciendo `front/src/**/*.test.ts`.**
Ahora también corre `front/scripts/*.test.mjs` (ya está en `ESTRUCTURA_FRONTEND.md`). Ajustar el comentario.

**M-07 · `04_implementacion.md` (procedimiento A-13..A-19) indica `git commit --no-verify` para las ramas de prueba,
mientras `CLAUDE.md` y `DESPLIEGUE_AZURE.md` §7 dicen "nunca".** Es una excepción razonable (el CI es justo lo que
se prueba), pero conviene que el coordinador la pida/declare explícitamente a David al ejecutarla, para que no se
lea como precedente.

## Conformidad con el plan

- T1, T2, T3, T4, T7, T8, T9, T10: conformes. Desviaciones de `04` (lint exige existencia de directivas,
  `password-asignado` con comilla opcional, `RUNNER_TEMP` con respaldo) son correctas y necesarias para A-08/A-18.
- T5/T6: archivos conformes en contenido (`secretGroup` correctos: 3 en `password-en-json`, 2 en
  `contrasena-texto`; allowlist anclada sobre el secreto; rutas solo lockfile/dist; sin el literal del marcador
  en `.github/`, `.githooks/` ni `.gitleaks.toml`); ejecución pendiente (I-01).
- T11: fuera, `.claude/` sin cambios. Correcto.
- H3a: `tomarTokenDeLaUrl` limpia la URL antes de devolver, sin `console.*`; `Autenticacion.tsx` sin logs del
  token ni de `location.href`. Las fuentes de Google se piden desde el CSS (referrer = la hoja propia) y `/auth`
  lleva `no-referrer`.
- Deuda: IDs sin duplicados en la tabla (DT-106..108, 110, 116..119; DT-109 y DT-120 sin asignar). Sin deuda nueva
  que registrar por esta revisión; M-02 puede ir como nota en la sección de gitleaks.

## Veredicto

**Aprobado con menores**, condicionado a cerrar I-01 (calibración, `probar-reglas.sh`, A-20 y A-16 en verde,
con las huellas commiteadas) antes de integrar a `develop`, y a resolver M-05 al commitear. I-02 es una línea de
documentación que conviene incluir en el commit de docs.
