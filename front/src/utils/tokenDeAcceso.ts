/**
 * Toma el token de CAO de la query de `/auth` y borra la URL antes de devolverlo, para que el JWT no
 * quede en el historial, en el referrer ni en la caché. Si vino la clave `token` (aunque vacía o
 * repetida) la URL se reemplaza por `/auth`; sin la clave no se toca el historial.
 * Devuelve el primer valor no vacío o null. Nunca registra el token.
 */
export function tomarTokenDeLaUrl(params: URLSearchParams, historial: Pick<History, 'replaceState'>): string | null {
  if (!params.has('token')) return null;
  historial.replaceState(null, '', '/auth');
  return params.getAll('token').find((valor) => valor !== '') ?? null;
}
