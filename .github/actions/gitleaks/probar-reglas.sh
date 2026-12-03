#!/usr/bin/env bash
# Prueba de las reglas de .gitleaks.toml (A-18, A-21..A-23). Uso: probar-reglas.sh <ruta-al-binario-gitleaks>
# Los valores de prueba se arman por concatenación para que este archivo no dispare gitleaks al escanear el
# repo, y la salida es solo "OK <caso>" / "FALLA <caso>" (nunca el contenido).
set -euo pipefail

BIN="${1:?Uso: probar-reglas.sh <ruta-al-binario-gitleaks>}"
RAIZ=$(git rev-parse --show-toplevel)
T=$(mktemp -d)
trap 'rm -rf "$T"' EXIT

FALLOS=0
PW='pass''word'
MARCA="gitleaks"':allow'
CLAVE_AZURE=$(head -c 66 /dev/urandom | base64 | tr -d '\n' | cut -c1-86)

# probar <caso> <extensión> <contenido> <esperado: detecta|no-detecta>
probar() {
  local caso="$1" extension="$2" contenido="$3" esperado="$4"
  mkdir -p "$T/$caso"
  printf '%s\n' "$contenido" > "$T/$caso/archivo.$extension"
  local codigo=0
  "$BIN" dir "$T/$caso" --config "$RAIZ/.gitleaks.toml" --redact --no-banner --ignore-gitleaks-allow --exit-code 1 >/dev/null 2>&1 || codigo=$?
  local resultado="error"
  if [ "$codigo" -eq 0 ]; then resultado="no-detecta"; elif [ "$codigo" -eq 1 ]; then resultado="detecta"; fi
  if [ "$resultado" = "$esperado" ]; then
    echo "OK $caso"
  else
    echo "FALLA $caso"
    FALLOS=$((FALLOS + 1))
  fi
}

NN=$(printf '\303\261')   # la letra n con tilde, en UTF-8
PWM="Pass""word"           # "Password" con mayúscula inicial
DBP="DB_PASS""WORD"
CLAVE_KEY="Account""Key"

# No debe detectar (marcadores y nombres de campo que no son contraseñas).
probar a21-marcador-angular json "{\"${PW}\": \"<contrase${NN}a>\"}" no-detecta
probar a21-marcador-variable json "{\"${PW}\": \"\${DB_PASS}\"}" no-detecta
probar a23-clave-codigo json '{"clave": "PLA001"}' no-detecta
probar calib-marcador-tu-aqui env "${DBP}=tu_""password_aqui" no-detecta
probar calib-marcador-valor-de env "N8N_API_KEY=valor_de_""api_key_n8n" no-detecta

# Debe detectar.
probar a22-valor-con-xxx json "{\"${PW}\": \"ma""xxxi2024\"}" detecta
probar a22-mayuscula json "{\"${PWM}\": \"S3cr3t!!\"}" detecta
probar a22-prefijo json "{\"${DBP}\": \"Hola12345\"}" detecta
probar a23-contrasena-md md "Contrase${NN}a: Hola1234" detecta
probar a22-dotenv-prefijo env "${DBP}=Qw8rT5yU2" detecta
probar calib-no-marcador env "${DBP}=tu_Qw8rT5yU2_aqui" detecta
probar a23-cadena-conexion txt "Server=x;${PWM}=Abcd1234;" detecta
probar a-azure-account-key txt "${CLAVE_KEY}=${CLAVE_AZURE}==" detecta
probar a18-marcador-inerte txt "${PW} = \"Zx9kQ2mP7wL4\"  # ${MARCA}" detecta

if [ "$FALLOS" -gt 0 ]; then
  echo "probar-reglas: $FALLOS caso(s) no coinciden con lo esperado."
  exit 1
fi
echo "probar-reglas: todos los casos coinciden."
