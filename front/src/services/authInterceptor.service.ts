import { sesionService } from './sesion.service';

// Interceptor de autenticación del httpClient. Desde H3b la credencial es la cookie HttpOnly de
// sesión, que el navegador envía solo (misma origen). Aquí se agrega el header X-SIP-Solicitud, que
// el backend exige junto con la cookie (CSRF: otro sitio no puede enviarlo). Si el backend responde
// 401, se invalida la sesión: AuthContext escucha esa invalidación y el guard bloquea la app.

export const HEADER_SOLICITUD = 'X-SIP-Solicitud';

export const authInterceptor = {
  alEnviar(headers: Record<string, string>): Record<string, string> {
    return { ...headers, [HEADER_SOLICITUD]: '1' };
  },

  alRecibir(response: Response): Response {
    if (response.status === 401) sesionService.invalidar();
    return response;
  },
};
