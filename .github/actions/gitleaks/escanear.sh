#!/usr/bin/env bash
# Escaneo de secretos en CI. Variables (las pone action.yml): GITLEAKS_VERSION, GITLEAKS_SHA256,
# GITLEAKS_BASE_SHA, SHA_ACTUAL, SHA_ANTERIOR, PUSH_FORZADO, PROBAR_REGLAS.
# Nunca imprime líneas del diff ni usa set -x: el secreto no debe aparecer en el log.
set -euo pipefail

REGEX_SHA='^[0-9a-f]{40}$'

# 1. SHAs bien formados.
for sha in "$SHA_ACTUAL" "$GITLEAKS_BASE_SHA"; do
  if ! [[ "$sha" =~ $REGEX_SHA ]]; then
    echo "::error::gitleaks: un SHA no tiene el formato de 40 caracteres hexadecimales."
    exit 1
  fi
done

# 2. La base debe existir y ser ancestro del commit escaneado (falla cerrado).
if ! git cat-file -e "${GITLEAKS_BASE_SHA}^{commit}" 2>/dev/null \
  || ! git merge-base --is-ancestor "$GITLEAKS_BASE_SHA" "$SHA_ACTUAL"; then
  echo "::error::gitleaks: la base ${GITLEAKS_BASE_SHA} no existe o no es ancestro de ${SHA_ACTUAL} (checkout superficial, historia reescrita o base mal puesta)."
  exit 1
fi

# 3. Binario oficial fijado: se verifica el hash antes de extraer y se ejecuta por ruta absoluta.
DIR=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/gitleaks.XXXXXX")
curl --proto '=https' --tlsv1.2 -fsSL -o "$DIR/gitleaks.tar.gz" \
  "https://github.com/gitleaks/gitleaks/releases/download/v${GITLEAKS_VERSION}/gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz"
echo "${GITLEAKS_SHA256}  $DIR/gitleaks.tar.gz" | sha256sum -c -
tar -xzf "$DIR/gitleaks.tar.gz" -C "$DIR" gitleaks
BIN="$DIR/gitleaks"
VERSION_BIN=$("$BIN" version)
if [ "${VERSION_BIN#v}" != "$GITLEAKS_VERSION" ]; then
  echo "::error::gitleaks: la versión del binario no coincide con la fijada."
  exit 1
fi

# 4. El hook debe quedar ejecutable en el índice (en Linux/macOS git ignora un hook sin el bit).
if ! git ls-files -s .githooks/pre-commit | grep -q '^100755'; then
  echo "::error::.githooks/pre-commit debe tener modo 100755 en el índice (git update-index --chmod=+x)."
  exit 1
fi

# 5. Cuántos commits entran en el rango.
COMMITS=$(git rev-list --count "$SHA_ACTUAL" --not "$GITLEAKS_BASE_SHA")
echo "gitleaks: $COMMITS commits escaneados desde la base"
if [ "$COMMITS" = "0" ] && [ "$SHA_ACTUAL" != "$GITLEAKS_BASE_SHA" ]; then
  echo "::error::gitleaks: el rango quedó vacío sin ser la base; no se puede dar por escaneado."
  exit 1
fi

# 6. El escaneo no depende de event.before, pero un push forzado a origin está prohibido.
if [ "${PUSH_FORZADO:-}" = "true" ]; then
  echo "::warning::Push forzado: DESPLIEGUE_AZURE.md §7 prohíbe git push --force. El escaneo sigue igual."
fi

# 7. Commits del rango y árbol actual. --redact oculta el valor; sin --report-path.
FLAGS=(--config .gitleaks.toml --redact --no-banner --exit-code 1 --ignore-gitleaks-allow -v)
"$BIN" git . --log-opts="$SHA_ACTUAL --not $GITLEAKS_BASE_SHA" "${FLAGS[@]}"
"$BIN" dir . "${FLAGS[@]}"

# 8. El marcador de excepción en línea no se acepta en líneas nuevas (salvo en .md, que lo documentan).
#    El literal se arma por partes para que este archivo no lo contenga.
MARCA="gitleaks"':allow'
# La cabecera de archivo solo cuenta tras "diff --git" y antes del primer "@@": una línea agregada que
# empiece por "++ " no se confunde con ella. --diff-merges=first-parent incluye el diff de los merges.
ARCHIVOS_CON_MARCA=$(git log -p --diff-merges=first-parent --no-color --format= "$SHA_ACTUAL" --not "$GITLEAKS_BASE_SHA" -- . ':(exclude)*.md' \
  | awk -v marca="$MARCA" '/^diff --git /{cab=1; next} /^@@/{cab=0; next} cab && /^\+\+\+ /{archivo=substr($0,7); next} !cab && /^\+/ && index($0,marca){print archivo}' \
  | sort -u)
if [ -n "$ARCHIVOS_CON_MARCA" ]; then
  echo "::error::gitleaks: líneas agregadas con el marcador de excepción en línea (no se acepta; usar .gitleaksignore) en: $(echo "$ARCHIVOS_CON_MARCA" | tr '\n' ' ')"
  exit 1
fi

# 9. Aviso si el rango toca la configuración de gitleaks (no bloquea, pero no pasa en silencio).
RUTAS_CONFIG=(.gitleaks.toml .gitleaksignore .github/actions/gitleaks .github/workflows)
if [[ "${SHA_ANTERIOR:-}" =~ $REGEX_SHA ]] && ! [[ "$SHA_ANTERIOR" =~ ^0{40}$ ]] \
  && git cat-file -e "${SHA_ANTERIOR}^{commit}" 2>/dev/null \
  && git merge-base --is-ancestor "$SHA_ANTERIOR" "$SHA_ACTUAL"; then
  ARCHIVOS_CONFIG=$(git diff --name-only "${SHA_ANTERIOR}..${SHA_ACTUAL}" -- "${RUTAS_CONFIG[@]}")
else
  # Rama nueva o ejecución manual: se compara contra develop (si existe) para que el aviso no salte siempre.
  PUNTO=$(git merge-base "$SHA_ACTUAL" refs/remotes/origin/develop 2>/dev/null || echo "$GITLEAKS_BASE_SHA")
  ARCHIVOS_CONFIG=$(git diff --name-only "$PUNTO" "$SHA_ACTUAL" -- "${RUTAS_CONFIG[@]}")
fi
if [ -n "$ARCHIVOS_CONFIG" ]; then
  LISTA=$(echo "$ARCHIVOS_CONFIG" | tr '\n' ' ')
  echo "::warning::Este cambio modifica la configuración de gitleaks, su acción o los workflows: ${LISTA}. Revisar que no debilite las reglas."
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
    echo "Configuración de gitleaks, acción o workflows modificados en este rango: ${LISTA}" >> "$GITHUB_STEP_SUMMARY"
  fi
fi

# 10. Prueba de reglas (solo si la acción se llamó con probar-reglas: 'true').
if [ "${PROBAR_REGLAS:-false}" = "true" ]; then
  bash "$GITHUB_ACTION_PATH/probar-reglas.sh" "$BIN"
fi
