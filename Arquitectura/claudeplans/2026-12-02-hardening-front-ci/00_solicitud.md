# Solicitud — Hardening front y CI: H2 (CSP, frame-ancestors, HSTS), H3a (token fuera de la URL), H8 (gitleaks)

- **Fecha**: 2026-12-02
- **Rama**: `seg/hardening-front-ci` (desde `seg/hardening-back`, que sale de `seg/sip-13-datos-prueba`) · **Commit base**: `07d222b` (análisis hecho sobre `f7be696`)
- **Tamaño**: M — configuración de la Static Web App, front de autenticación y workflows.
- **Etapas**: arquitecto (1, 3) · seguridad-integridad (2, 5) · desarrollador · revisor-calidad. **Sin UX** (no cambia pantallas).

## Solicitud del usuario

Hardening aprobado en la auditoría (`DECISIONES-FASE9.md` §"Hardening aprobado (2026-11-30)").

## Acuerdo de la discusión (etapa 0)

**H2 — cabeceras en `front/public/staticwebapp.config.json`**
- Hoy solo hay `X-Content-Type-Options` y `Referrer-Policy`.
- Agregar **CSP** con `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`.
  Debe permitir lo que la app usa hoy: Google Fonts (`@import` en el CSS: `fonts.googleapis.com` y
  `fonts.gstatic.com`), la API (`VITE_API_URL` por ambiente: DEV y PROD son orígenes distintos),
  imágenes y descargas con SAS del Blob Storage, `blob:`/`data:` usados en captura/lienzo, el portal de
  CAO (`VITE_CAO_PORTAL_URL`) si se navega o se embebe, estilos inline de React (`style-src 'unsafe-inline'`
  si hace falta; justificar). Inventariar todo origen externo que use el front (fetch, img, workers, wasm, etc.).
- **Despliegue en dos pasos**: primero `Content-Security-Policy-Report-Only` en DEV; cuando no aparezcan
  violaciones en consola, se cambia a `Content-Security-Policy` (bloqueante). Definir cómo se maneja que
  `staticwebapp.config.json` sea un solo archivo para DEV y PROD (orígenes distintos de API/blob).
- `X-Frame-Options: DENY` como respaldo de `frame-ancestors`.
- **HSTS**: `Strict-Transport-Security: max-age=31536000` sin `includeSubDomains` ni `preload`.

**H3a — token fuera de la URL**
- Ya implementado: `front/src/pages/Autenticacion/Autenticacion.tsx` hace `window.history.replaceState`
  antes de validar. Verificar que en `/auth` no se pida ningún recurso externo antes de quitar el token
  (fuentes de Google por el referrer; `Referrer-Policy` actual `strict-origin-when-cross-origin` no manda
  la query a terceros, confirmarlo) ni se registre la URL (logs, analytics). Agregar prueba si hay
  forma razonable (Vitest).

**H8 — gitleaks**
- Paso de gitleaks **bloqueante** en los 4 workflows (`.github/workflows/*.yml`), antes de construir o
  desplegar, con el **binario oficial fijado a versión** (no `gitleaks-action`, que pide licencia para
  organizaciones) y verificando el checksum si es posible.
- Escanear solo lo nuevo del push (el historial ya tiene la URL de n8n, protegida con Header Auth y no
  reescrita por decisión de David); definir baseline o rango de commits.
- `.gitleaks.toml` con las reglas por defecto + reglas para `password` en JSON y `Contraseña:`.
- Pre-commit: hook versionado en `.githooks/pre-commit` que se activa con `git config core.hooksPath .githooks`
  y requiere gitleaks instalado localmente (sin `husky`, sin dependencias npm nuevas). Si gitleaks no está
  instalado, el hook debe avisar claramente (definir si bloquea o deja pasar con aviso).
- Documentar instalación y activación (David y Nohemi lo hacen una vez).

**Criterios de aceptación**
- `staticwebapp.config.json` válido; CSP en Report-Only; HSTS y `X-Frame-Options`.
- Prueba en DEV (al publicar): la app carga, inicia sesión con CAO, abre lienzo, captura, adjuntos y
  descargas sin violaciones de CSP en consola.
- Workflows fallan si gitleaks detecta un secreto nuevo; pasan con el código actual.
- Hook de pre-commit bloquea un commit con un secreto de prueba.
- `npm test`, `npx tsc -b`, `npm run lint` en front.
- Docs: `DESPLIEGUE_AZURE.md` (paso de Report-Only → bloqueante; gitleaks en CI), `CLAUDE.md` o
  `ESTRUCTURA_FRONTEND.md` si aplica (activación del hook).

**Fuera de alcance**
- H3b (cookie `HttpOnly`; backlog). H9 (CI/CD con OIDC, environments, acciones a SHA; backlog), salvo
  lo estrictamente necesario para el paso de gitleaks.
- Pasar la CSP a bloqueante (cambio posterior tras validar en DEV). Integrar o publicar.

## Contexto adicional

- `front/public/staticwebapp.config.json`, `front/index.html`, CSS con `@import` de Google Fonts.
- `front/src/config/env.ts` (`VITE_API_URL`, `VITE_CAO_PORTAL_URL`), workflows `develop_planogramas-front-dev.yml`, `main_planogramas-front-prod.yml`, `develop_planogramas-api-dev.yml`, `main_planogramas-api-prod.yml`.
- Los workflows corren en el fork `DavidAVentura/Planogramas` (cuenta personal).
- No leer `back/.env` ni `front/.env*` reales.

## Preguntas resueltas

| Pregunta | Respuesta del usuario |
|---|---|
| CSP | Primero Report-Only en DEV; bloqueante después de validar |
| HSTS | `max-age=31536000`, sin `includeSubDomains` ni `preload` |
| Pre-commit | `.githooks/` + `core.hooksPath`, sin husky |
| Gitleaks en CI | Binario oficial fijado a versión, no `gitleaks-action` |
| Tamaño | M sin UX |
| (01_arquitectura P1) ¿CAO abre la app en iframe? | No; redirige a `/auth?token=` en la ventana principal. `frame-ancestors 'none'` + `X-Frame-Options: DENY` |
| (P2) ¿Imágenes de producto solo de `stiboprd`? | Sí; Report-Only en DEV mostrará si falta alguno |
| (P3) ¿PROD usa la misma cuenta de storage que DEV? | Sí (`planogramasstorage`, SIP-15); cambia solo el contenedor |
| (P4) ¿Workflow de gitleaks también en `origin`? | Sí; solo escanea, no necesita secretos ni despliega |
| (P5) `VITE_CAO_PORTAL_URL` | No se configura por ahora; la CSP no la necesita; registrar deuda para revisar el enlace al portal |

## Cambios pedidos en la aprobación 1

Aprobado (2026-12-03) con estas decisiones:
- **T11 (guard contra `--no-verify` para agentes, C-18) queda fuera**: no se toca `.claude/settings.json` ni `.claude/hooks/`. El CI con gitleaks bloquea igual lo que se salte el hook.
- **Rama de prueba autorizada**: se puede empujar a `origin` una rama descartable `prueba/gitleaks-*` con secretos **falsos** para A-13..A-19, y se borra al terminar.
- Antes de integrar, David avisa a Nohemi que instale gitleaks.

