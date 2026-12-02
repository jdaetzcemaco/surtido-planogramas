# 05 — Revisión de calidad: SIP-05 + SIP-06 + SIP-07 (filtro por tienda del usuario)

Diff revisado: `git diff 0b7ce83` + archivos nuevos sin commit (rama `seg/sip-05-06-07-filtro-tienda`).
Contra `PLAN.md`, `02_ux.md` y `04_implementacion.md`.

Verificación propia:
- `back: npm test` → 426/426 en la segunda corrida. En la primera falló `test/http/rateLimitUsuario.test.js:77`
  (200 en vez de 429). Esa prueba arma su propia app de Express y no toca nada de este diff: es
  intermitencia por tiempos que ya existía, **no** la causa este cambio (conviene registrarla aparte).
- `front: npm test` OK, `npx tsc -b` sin errores, `oxlint` sobre los archivos tocados: solo el aviso
  `only-export-components` que ya existía en `TiendaImplementadorContext.tsx`.
- Backend: la capa por capas está bien. El dominio no depende de Express ni de `env`; la regla vive en
  `permisos.js`; se exige justo después de cargar la tienda o la evidencia; el 404 es idéntico al del
  recurso inexistente; `MERGE` constante con bindings; el registro nunca lanza. Las 8 rutas pasan
  `accesoTiendaDe(req)` y lo cubren las pruebas HTTP con la ruta plantilla. Sin hallazgos de correctitud
  en el back.

## Hallazgos

### Bloqueante

**B-1. Cambiar la identidad de `descartarTiendaInvalida` vuelve a pedir el resumen de Mi tienda 2 o 3 veces en cada carga (y a CATI con cada petición)**
- `front/src/context/TiendaImplementadorContext.tsx:64-73` (deps `[mostrarToast, estadoTiendas, tiendas.length]`)
  junto a `front/src/hooks/useImplementacion.ts:47` (`useResumenImplementacion` tiene `descartarTiendaInvalida`
  en las deps de su `useEffect`).
- Problema: antes, `descartarTiendaInvalida` era estable porque solo dependía de `mostrarToast`. Ahora se
  recrea cada vez que cambia `estadoTiendas` o la cantidad de tiendas, y cada recreación vuelve a correr el
  efecto que pide `GET /tiendas/:id/implementacion`.
- Escenario: un implementador con tienda guardada abre `/mi-tienda`. El rol se resuelve y en el primer
  render `estadoTiendas` vale `'ok'` (ver I-3), lo que dispara la petición 1. Luego pasa a `'cargando'` →
  petición 2, que cancela la 1 solo en el cliente. Cuando llegan las tiendas pasa a `'ok'` → petición 3.
  En el servidor son tres resúmenes completos, cada uno con su consulta de inventario a CATI. El
  indicador de carga de la página parpadea y el usuario no ve el resumen hasta la tercera respuesta.
  Pulsar "Reintentar" en las tiendas también recarga el resumen. En `observar`, con una tienda ajena,
  cada repetición pasa además por `registrar`.
- Corrección: dejar `descartarTiendaInvalida` estable leyendo el estado desde refs, por ejemplo
  `const estadoRef = useRef({ estadoTiendas, n: tiendas.length }); estadoRef.current = { estadoTiendas, n: tiendas.length };`
  (actualizarlo en un efecto o al renderizar) y usarlo dentro del callback, con deps `[mostrarToast]`.
  Agregar una prueba (o al menos un paso en la prueba manual) que cuente las llamadas a
  `implementacionService.resumen` en la carga inicial.

### Importante

**I-1. `back/.env.example` no documenta `FILTRO_TIENDA` (parte de T1 sin hacer)**
- `back/.env.example` no aparece en `git status` y `grep FILTRO back/.env.example` no devuelve nada, aunque
  `04_implementacion.md` da T1 como completa con ese archivo. Lo más probable es que la guarda de `.env`
  haya bloqueado la edición.
- Escenario: alguien arma su entorno local con `.env.example`, levanta la API y toda `/api/v1` responde 503.
  Lo único que lo explica es el `console.error` de arranque.
- Corrección: agregar `FILTRO_TIENDA=observar` con el comentario que pide el plan (obligatoria; `observar`
  registra, `bloquear` aplica; si falta o es inválida, 503). Si la guarda no deja editarlo, que lo agregue
  David a mano.

**I-2. `DESPLIEGUE_AZURE.md` no incluye `FILTRO_TIENDA` en los pasos de publicación**
- `Arquitectura/DESPLIEGUE_AZURE.md:180`: solo se agregó una fila en la tabla de variables (§6). Los
  procedimientos de §3 "Publicar a DEV" (l. 47-64) y §4 "Publicar a PROD" (y su checklist, l. 133) no la
  mencionan, y tampoco el paso de aplicar la 019.
- Escenario: quien publica sigue los comandos de §3, no baja hasta §6 y deja toda la API de DEV en 503. Si
  además el *Health check* apunta a `/api/v1/health`, App Service recicla la instancia en bucle. El plan
  (Decisiones y Riesgos) pide que sea un paso obligatorio del procedimiento y del checklist.
- Corrección: agregar el paso "0." en §3 y §4: cargar `FILTRO_TIENDA=observar` en App Settings antes del
  push al fork y aplicar la 019 con confirmación de David. Agregar el mismo punto al checklist de §4.

**I-3. Al resolverse el rol, `estadoTiendas` vale `'ok'` durante un render con la lista vacía**
- `front/src/hooks/useTiendas.ts:17` (`useState(filtros !== null)`) y
  `front/src/context/TiendaImplementadorContext.tsx:86-88`.
- Problema: mientras la sesión se verifica, el provider se monta con `rol === null`, así que
  `filtros === null` y `cargando` arranca en `false`. Cuando llega el usuario y `rol` pasa a
  `'implementador'`, el render siguiente tiene `cargando=false`, `error=false` y `tiendas=[]`, lo que da
  `estadoTiendas='ok'` con 0 tiendas. Es un render completo con el estado de "sin tiendas", hasta que el
  efecto de `useTiendas` pone `cargando=true`.
- Escenario: en un usuario con 2 tiendas o más, durante un frame `SinTiendaElegida` muestra "No tienes
  tiendas asignadas" y el chip desaparece. Si en ese frame llega un 404 del resumen, `descartarTiendaInvalida`
  decide `sinModal` con 0 tiendas. Además es lo que dispara la primera petición de más de B-1.
- Corrección: no dar `'ok'` hasta que haya terminado al menos una carga con los filtros actuales. Por
  ejemplo, en `useTiendas` guardar la `filtrosKey` de la última carga terminada y devolver
  `cargando = cargando || claveCargada !== filtrosKey`. Otra opción es que el provider tenga su propio
  `cargadaUnaVez`.

### Menor

**M-1. Con 1 tienda ya autoelegida que luego da 404, `SinTiendaElegida` se queda en "Cargando tiendas…" para siempre**
- `front/src/components/dominio/implementacion/SinTiendaElegida/SinTiendaElegida.tsx:70-75` junto a la
  desviación 5 de `04_implementacion.md`.
- Escenario: `autoHecha=true`, el resumen responde 404, se descarta la tienda y se abre el modal. El
  usuario pulsa "Cancelar": `resolverSeleccionInicial` sigue devolviendo `{ auto }`, la página muestra
  "Cargando tiendas…" sin fin y el chip ofrece "Elegir tienda". Hoy es casi imposible, porque el listado
  y el resumen usan el mismo código y el mismo estado activo, pero el texto engaña.
- Corrección: en `SinTiendaElegida`, mostrar "Cargando…" solo si `typeof seleccion === 'object'` **y** la
  autoselección todavía no ocurrió (exponer `autoHecha` o un booleano `autoeligiendo` en el contexto). Si ya
  ocurrió, mostrar la rama "Elige tu tienda".

**M-2. JSDoc de `listarTiendas` con `@param {object} repo` duplicado y el párrafo nuevo metido entre los `@param`**
- `back/src/domain/tienda/tienda.usecases.js:37-40`.
- Corrección: dejar un solo `@param {object} repo` y subir el párrafo nuevo a la descripción, antes de los
  `@param`.

**M-3. `title` repetido en el chip**
- `front/src/components/dominio/implementacion/TiendaImplementadorChip/TiendaImplementadorChip.tsx:34`: el
  `<span className="tienda-chip">` exterior recibe `title={tienda.nombre}`, pero `tienda-chip__nombre`
  (l. 38) ya lo tiene. UX pedía mantener el `title` "como hoy".
- Corrección: quitar el `title` del span exterior.

**M-4. Postman `GET /tiendas` (usuario sin regla A): la descripción dice 404 y el ternario no hace nada**
- `postman/planogramas-import.postman_collection.json`, request "200 - Usuario sin regla A: con bloquear no ve
  las tiendas fixture". La descripción, copiada de las demás, dice `'bloquear' -> 404 NOT_FOUND`, pero el
  listado responde 200 filtrado. Además el script tiene `const esperado = modo === 'bloquear' ? 200 : 200;`.
- Corrección: corregir la descripción (con `bloquear`, 200 sin las tiendas del fixture) y usar
  `const esperado = 200;`.

## Cumplimiento del plan (resumen)

| Bloque | Estado |
|---|---|
| T1–T13 (back) | Cumplen sus criterios, salvo `.env.example` (I-1) |
| T14–T15 | OK |
| T16 | Textos, ramas y chip según UX. Fallan "una sola llamada por carga" y la estabilidad del resumen (B-1, I-3) |
| T17 | OK, salvo M-4. Falta la corrida del Runner (CAO caído hasta 2026-12-07) |
| T18 | Contratos, deuda y CLAUDE.md OK. Falta el paso en el procedimiento de publicación (I-2) |

## Deuda detectada

- Prueba intermitente `back/test/http/rateLimitUsuario.test.js:77`. Ya existía, pero puede tumbar el
  `npm test` del workflow de despliegue. Sugerida como DT nueva (Baja, back/pruebas).

## Veredicto

**Requiere cambios**: 1 bloqueante (B-1) y 3 importantes (I-1, I-2, I-3). B-1 e I-3 se corrigen juntos en el
provider/hook con pocas líneas. I-1 e I-2 son de configuración y documentación.

---

## Ronda 1

Alcance: solo las correcciones de "Correcciones ronda 1" de `04_implementacion.md` (B-1, I-1, I-2, I-3 de
esta revisión y M-1 de seguridad). Verificación propia: back `npm test` 427/427; front `npm test` 164/164;
`npx tsc -b` sin errores; oxlint de los tres archivos front tocados, solo el aviso preexistente
`only-export-components`.

| Hallazgo | Estado | Comprobación |
|---|---|---|
| B-1 | Corregido | `TiendaImplementadorContext.tsx`: `descartarTiendaInvalida` tiene deps `[mostrarToast]` y lee lista y cantidad desde `listaRef`. `useResumenImplementacion` (`useImplementacion.ts:47`) ya no ve cambiar esa dependencia cuando cambian `estadoTiendas` o la cantidad de tiendas. En la carga inicial y con "Reintentar" de tiendas se hace una sola petición al resumen. La regla del modal pasó a `debeOmitirModal`, que es pura y tiene prueba. Si la lista no está cargada, abre el modal, igual que antes. |
| I-3 | Corregido | `useTiendas` devuelve `cargando = cargando \|\| cargaPendiente(...)`. Cuando el rol cambia de `null` a `'implementador'`, el primer render ya tiene `claveCargada=null` distinto de `filtrosKey`, así que `estadoTiendas='cargando'`: no hay ningún render con `'ok'` y la lista vacía, y no se muestra "No tienes tiendas asignadas". Con `filtros=null` no queda pendiente, así que no hay regresión en el estado `inactivo`. |
| I-1 | Corregido | `back/.env.example` tiene `FILTRO_TIENDA=observar` con un comentario: obligatoria, qué hace cada valor y que si falta da 503. |
| I-2 | Corregido | `DESPLIEGUE_AZURE.md` tiene el "Paso 0" en §3 (l. 51) y §4 (l. 76), y el punto 0 en el checklist de §4 (l. 144). Incluye la migración 019 con confirmación y el *Health check*. |
| M-1 (seg.) | Corregido | `application/compartido/accesoTienda.js`: `req.baseUrl.toLowerCase()`. `route.path` queda como está, y hay una prueba con `/API/V1/TiEnDaS`. |

### Hallazgo nuevo

**M-5 (Menor). `useTiendas`: si las respuestas llegan en desorden, `cargando` puede quedar en `true` para siempre**
- `front/src/hooks/useTiendas.ts`, en el efecto de carga (`.finally(() => setClaveCargada(filtrosKey) ...)`). El efecto no tiene una bandera `vigente`.
- Escenario: en `VersionEspecialWizard` el usuario cambia la versión base de A a B rápido y la respuesta de A
  llega después de la de B. `claveCargada` se queda con la clave de A y `cargaPendiente` sigue en `true` sin
  que haya otra carga, así que el selector de tiendas se queda en "cargando". Antes de este cambio, el mismo
  desorden ya dejaba la lista de A en pantalla sin avisar (la condición de carrera ya existía); ahora además
  se queda cargando. En el provider del Implementador no pasa, porque sus filtros son constantes.
- Corrección sugerida: agregar `let vigente = true; ... return () => { vigente = false; }` y aplicar
  `setTiendas`, `setError`, `setClaveCargada` y `setCargando` solo si `vigente`, como ya hace
  `usePlanogramasPublicadosTienda` en el mismo archivo. No bloquea.

Siguen abiertos los menores M-1 a M-4 de la ronda 0, que no estaban en el alcance de esta ronda. Tampoco hay
una prueba automática que cuente las llamadas a `implementacionService.resumen`, y queda como paso de la
prueba manual (una sola petición a `/implementacion` al abrir `/mi-tienda`).

### Veredicto ronda 1

**Aprobado con menores**: 0 bloqueantes, 0 importantes. Menores: M-5 (nuevo) y los M-1 a M-4 de la ronda 0.
