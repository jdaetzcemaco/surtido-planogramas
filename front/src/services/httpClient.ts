import { API_BASE_URL } from '../config/env';
import { authInterceptor } from './authInterceptor.service';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  /** Headers extra de una sola petición (ej. el Bearer de POST /auth/sesion). */
  headers?: Record<string, string>;
}

function buildUrl(path: string, query?: RequestOptions['query']): string {
  // API_BASE_URL puede ser relativa (`/api/v1`, mismo origen) o absoluta (URL de la SWA).
  const url = new URL(`${API_BASE_URL}${path}`, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function enviar(method: string, path: string, options: RequestOptions): Promise<Response> {
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };

  // La cookie de sesión (H3b) solo viaja a la misma origen: front y API comparten dominio
  // (backend enlazado de la Static Web App, o el proxy de Vite en local).
  return fetch(buildUrl(path, options.query), {
    method,
    credentials: 'same-origin',
    headers: authInterceptor.alEnviar(headers),
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  })
    .catch(() => {
      throw new ApiError(0, 'NETWORK_ERROR', 'No se pudo conectar con el servidor');
    })
    .then(authInterceptor.alRecibir);
}

function errorDeRespuesta(response: Response, payload: { error?: Record<string, unknown> } | null): ApiError {
  const error = payload?.error ?? {};
  return new ApiError(
    response.status,
    (error.code as string) ?? 'ERROR',
    (error.message as string) ?? 'Error inesperado',
    error.details,
  );
}

async function request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
  const response = await enviar(method, path, options);

  if (response.status === 204) return undefined as T;

  const payload = await response.json().catch(() => null);

  if (!response.ok) throw errorDeRespuesta(response, payload);

  return payload as T;
}

/** Petición con respuesta binaria (ej. audio del TTS, .xlsx de una descarga). Los errores siguen llegando como
 * JSON `{ error }` y se convierten en ApiError igual que en `request`. */
async function requestBinario(
  method: string,
  path: string,
  body?: unknown,
  query?: RequestOptions['query'],
): Promise<Blob> {
  const response = await enviar(method, path, { body, query });

  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw errorDeRespuesta(response, payload);
  }

  return response.blob();
}

export const httpClient = {
  get:    <T>(path: string, query?: RequestOptions['query']) => request<T>('GET', path, { query }),
  post:   <T>(path: string, body?: unknown, headers?: Record<string, string>) =>
    request<T>('POST', path, { body, headers }),
  getBinario: (path: string, query?: RequestOptions['query']) => requestBinario('GET', path, undefined, query),
  postBinario: (path: string, body?: unknown) => requestBinario('POST', path, body),
  patch:  <T>(path: string, body?: unknown) => request<T>('PATCH', path, { body }),
  put:    <T>(path: string, body?: unknown) => request<T>('PUT', path, { body }),
  delete: <T>(path: string, query?: RequestOptions['query']) => request<T>('DELETE', path, { query }),
};
