import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./httpClient', () => ({ httpClient: { get: vi.fn(), post: vi.fn() } }));

import { httpClient } from './httpClient';
import { authService } from './auth.service';
import { authInterceptor, HEADER_SOLICITUD } from './authInterceptor.service';
import { CLAVE_TOKEN_ANTERIOR, sesionService } from './sesion.service';

// H3b (DT-115): el JWT de CAO vive en una cookie HttpOnly; el front no lo guarda ni lo envía.
describe('sesión con cookie HttpOnly (H3b)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('el interceptor agrega X-SIP-Solicitud y ya no agrega Authorization', () => {
    const headers = authInterceptor.alEnviar({ 'Content-Type': 'application/json' });
    expect(headers).toEqual({ 'Content-Type': 'application/json', [HEADER_SOLICITUD]: '1' });
    expect(Object.keys(headers)).not.toContain('Authorization');
  });

  it('un 401 invalida la sesión', () => {
    const oyente = vi.fn();
    const quitar = sesionService.alInvalidar(oyente);
    authInterceptor.alRecibir(new Response(null, { status: 401 }));
    expect(oyente).toHaveBeenCalledTimes(1);
    quitar();
  });

  it('iniciarSesion entrega el token una sola vez por Bearer a POST /auth/sesion', async () => {
    vi.mocked(httpClient.post).mockResolvedValueOnce({ numeroEmpleado: '1' });
    await authService.iniciarSesion('jwt.de.prueba');
    expect(httpClient.post).toHaveBeenCalledWith('/auth/sesion', undefined, { Authorization: 'Bearer jwt.de.prueba' });
  });

  it('borrarTokenAnterior elimina el token que guardaban versiones anteriores', () => {
    const almacen = new Map<string, string>([[CLAVE_TOKEN_ANTERIOR, 'viejo'], ['otra', 'x']]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => almacen.get(k) ?? null,
      setItem: (k: string, v: string) => void almacen.set(k, v),
      removeItem: (k: string) => void almacen.delete(k),
    });
    sesionService.borrarTokenAnterior();
    expect(almacen.has(CLAVE_TOKEN_ANTERIOR)).toBe(false);
    expect(almacen.get('otra')).toBe('x');
  });

  it('borrarTokenAnterior no falla sin localStorage', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('bloqueado'); },
      setItem: () => { throw new Error('bloqueado'); },
      removeItem: () => { throw new Error('bloqueado'); },
    });
    expect(() => sesionService.borrarTokenAnterior()).not.toThrow();
  });
});
