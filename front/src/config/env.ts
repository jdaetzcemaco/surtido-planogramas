export const API_BASE_URL: string =
  import.meta.env.VITE_API_URL ?? 'http://localhost:3000/api/v1';

// Portal de CemacoAllInOne (login). Opcional: si está definido, la pantalla de acceso
// restringido muestra un botón para volver a entrar desde allá.
export const CAO_PORTAL_URL: string | undefined = import.meta.env.VITE_CAO_PORTAL_URL;
