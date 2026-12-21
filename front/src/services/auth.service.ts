import { httpClient } from './httpClient';
import type { UsuarioSesion } from '../types/usuario';

export const authService = {
  /**
   * Inicio de sesión (H3b): entrega UNA vez el JWT recibido en /auth?token= al backend, que lo valida
   * con CAO y responde con la cookie HttpOnly de sesión. El token no se guarda en el navegador.
   */
  iniciarSesion: (token: string) =>
    httpClient.post<UsuarioSesion>('/auth/sesion', undefined, { Authorization: `Bearer ${token}` }),
  /** Usuario de la sesión actual (cookie). Un 401 significa que no hay sesión. */
  obtenerSesion: () => httpClient.get<UsuarioSesion>('/auth/sesion'),
  /** Latido de la sesión: el backend renueva la sesión en CAO. Un 401 la invalida (interceptor). */
  mantenerSesion: () => httpClient.post<void>('/auth/keepalive'),
  /** Logout del lado de SIP: el backend deja de aceptar el token y borra la cookie de sesión. */
  cerrarSesion: () => httpClient.post<void>('/auth/salir'),
};

/** Tiempo máximo que "Salir" espera al backend antes de cerrar la sesión local de todos modos. */
export const ESPERA_MAXIMA_SALIR_MS = 3000;

/**
 * Avisa al backend del logout y nunca falla ni se queda colgado: si el backend no responde a tiempo
 * o responde con error, la sesión local se cierra igual. Se llama antes de invalidar la sesión local.
 */
export async function avisarSalidaAlServidor(
  cerrar: () => Promise<unknown> = authService.cerrarSesion,
  esperaMs: number = ESPERA_MAXIMA_SALIR_MS,
): Promise<void> {
  let temporizador: ReturnType<typeof setTimeout> | undefined;
  const limite = new Promise<void>((resolve) => { temporizador = setTimeout(resolve, esperaMs); });
  try {
    await Promise.race([cerrar().catch(() => undefined), limite]);
  } finally {
    clearTimeout(temporizador);
  }
}
