// Debe estar en el mismo origen que el front para que viaje la cookie de sesión (H3b): en Azure la
// URL de la propia Static Web App con el backend enlazado (https://<swa>/api/v1); en local `/api/v1`,
// que el proxy de Vite reenvía al back (vite.config.ts).
export const API_BASE_URL: string = import.meta.env.VITE_API_URL ?? '/api/v1';

// Portal de CemacoAllInOne (login). Opcional: si está definido, la pantalla de acceso
// restringido muestra un botón para volver a entrar desde allá.
export const CAO_PORTAL_URL: string | undefined = import.meta.env.VITE_CAO_PORTAL_URL;
