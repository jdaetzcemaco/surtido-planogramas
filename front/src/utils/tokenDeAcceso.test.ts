import { describe, expect, it } from 'vitest';
import { tomarTokenDeLaUrl } from './tokenDeAcceso';

function historialFalso() {
  const eventos: string[] = [];
  const urls: unknown[] = [];
  return {
    eventos,
    urls,
    historial: {
      replaceState: (_estado: unknown, _titulo: string, url?: string | URL | null) => {
        eventos.push('replaceState');
        urls.push(url);
      },
    },
  };
}

describe('tomarTokenDeLaUrl', () => {
  it('?token=abc: limpia la URL antes de devolver el token', () => {
    const { historial, eventos, urls } = historialFalso();
    const token = tomarTokenDeLaUrl(new URLSearchParams('?token=abc'), historial);
    eventos.push('devuelto');
    expect(token).toBe('abc');
    expect(eventos).toEqual(['replaceState', 'devuelto']);
    expect(urls).toEqual(['/auth']);
  });

  it('?token= (vacío): limpia la URL y devuelve null', () => {
    const { historial, eventos } = historialFalso();
    expect(tomarTokenDeLaUrl(new URLSearchParams('?token='), historial)).toBeNull();
    expect(eventos).toEqual(['replaceState']);
  });

  it('?token=a&x=1: la URL queda exactamente en /auth', () => {
    const { historial, urls } = historialFalso();
    expect(tomarTokenDeLaUrl(new URLSearchParams('?token=a&x=1'), historial)).toBe('a');
    expect(urls).toEqual(['/auth']);
  });

  it('?token=&token=b: devuelve el primer valor no vacío', () => {
    const { historial, eventos } = historialFalso();
    expect(tomarTokenDeLaUrl(new URLSearchParams('?token=&token=b'), historial)).toBe('b');
    expect(eventos).toEqual(['replaceState']);
  });

  it('sin la clave token no toca el historial', () => {
    for (const query of ['?x=1', '']) {
      const { historial, eventos } = historialFalso();
      expect(tomarTokenDeLaUrl(new URLSearchParams(query), historial)).toBeNull();
      expect(eventos).toEqual([]);
    }
  });
});
