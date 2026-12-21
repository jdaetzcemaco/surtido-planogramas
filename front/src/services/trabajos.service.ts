import { ApiError, httpClient } from './httpClient';

// Trabajos asíncronos del agente extractor (H3b): con la API detrás del backend enlazado de la Static
// Web App el proxy corta a los ~45 s, así que el back responde 202 { trabajoId } y aquí se consulta
// GET /agente-extractor/trabajos/:id hasta que termina. Para quien llama sigue siendo una promesa con
// el resultado o un ApiError, igual que antes.

interface TrabajoCreado {
  trabajoId: string;
  estado: 'en_curso';
}

type EstadoTrabajo<T> =
  | { estado: 'en_curso' }
  | { estado: 'listo'; resultado: T }
  | { estado: 'error'; status: number; error?: { code?: string; message?: string; details?: unknown } };

export const INTERVALO_CONSULTA_MS = 2000;
/** Un poco más que el límite del back (6 min) para que el error venga de allá. */
export const ESPERA_MAXIMA_MS = 7 * 60 * 1000;

const esperar = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** Crea el trabajo con POST y consulta su estado hasta `listo` o `error`. */
export async function ejecutarTrabajo<T>(
  ruta: string,
  cuerpo: unknown,
  { intervaloMs = INTERVALO_CONSULTA_MS, esperaMaximaMs = ESPERA_MAXIMA_MS } = {},
): Promise<T> {
  const { trabajoId } = await httpClient.post<TrabajoCreado>(ruta, cuerpo);
  const limite = Date.now() + esperaMaximaMs;

  while (Date.now() < limite) {
    await esperar(intervaloMs);
    const estado = await httpClient.get<EstadoTrabajo<T>>(`/agente-extractor/trabajos/${encodeURIComponent(trabajoId)}`);
    if (estado.estado === 'listo') return estado.resultado;
    if (estado.estado === 'error') {
      throw new ApiError(
        estado.status,
        estado.error?.code ?? 'ERROR',
        estado.error?.message ?? 'Error inesperado',
        estado.error?.details,
      );
    }
  }
  throw new ApiError(504, 'GATEWAY_TIMEOUT', 'El análisis tardó demasiado');
}
