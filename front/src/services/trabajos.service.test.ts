import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('./httpClient', async () => {
  const real = await vi.importActual<typeof import('./httpClient')>('./httpClient');
  return { ApiError: real.ApiError, httpClient: { get: vi.fn(), post: vi.fn() } };
});

import { ApiError, httpClient } from './httpClient';
import { ejecutarTrabajo } from './trabajos.service';

// H3b: las rutas del agente extractor responden 202 y se consulta el trabajo hasta que termina.
describe('ejecutarTrabajo', () => {
  afterEach(() => vi.clearAllMocks());

  it('crea el trabajo y consulta hasta listo', async () => {
    vi.mocked(httpClient.post).mockResolvedValueOnce({ trabajoId: 'abc', estado: 'en_curso' });
    vi.mocked(httpClient.get)
      .mockResolvedValueOnce({ estado: 'en_curso' })
      .mockResolvedValueOnce({ estado: 'listo', resultado: { filas: 3 } });
    await expect(ejecutarTrabajo('/agente-extractor/vision', { a: 1 }, { intervaloMs: 1 })).resolves.toEqual({ filas: 3 });
    expect(httpClient.post).toHaveBeenCalledWith('/agente-extractor/vision', { a: 1 });
    expect(httpClient.get).toHaveBeenCalledWith('/agente-extractor/trabajos/abc');
    expect(httpClient.get).toHaveBeenCalledTimes(2);
  });

  it('un trabajo con error se convierte en ApiError con su status y code', async () => {
    vi.mocked(httpClient.post).mockResolvedValueOnce({ trabajoId: 'x', estado: 'en_curso' });
    vi.mocked(httpClient.get).mockResolvedValueOnce({
      estado: 'error', status: 503, error: { code: 'SERVICE_UNAVAILABLE', message: 'n8n no responde' },
    });
    const err = await ejecutarTrabajo('/agente-extractor/vision', {}, { intervaloMs: 1 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(503);
    expect((err as ApiError).code).toBe('SERVICE_UNAVAILABLE');
  });

  it('se rinde con 504 al pasar la espera máxima', async () => {
    vi.mocked(httpClient.post).mockResolvedValueOnce({ trabajoId: 'y', estado: 'en_curso' });
    vi.mocked(httpClient.get).mockResolvedValue({ estado: 'en_curso' });
    const err = await ejecutarTrabajo('/agente-extractor/mensaje', {}, { intervaloMs: 1, esperaMaximaMs: 20 }).catch((e: unknown) => e);
    expect((err as ApiError).status).toBe(504);
  });

  it('un 400 del POST sale tal cual (validación síncrona)', async () => {
    vi.mocked(httpClient.post).mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Datos de entrada inválidos'));
    await expect(ejecutarTrabajo('/agente-extractor/imagen', {}, { intervaloMs: 1 })).rejects.toMatchObject({ status: 400 });
    expect(httpClient.get).not.toHaveBeenCalled();
  });
});
