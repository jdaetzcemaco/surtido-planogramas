/**
 * n8nVisionClient.js
 * Cliente del webhook de n8n del extractor visual (Claude Vision). Llamada servidor a servidor con
 * Header Auth: la URL, el nombre del header y la clave nunca salen de este módulo (ni en respuestas,
 * ni en `details`, ni en logs). Toda falla del servicio externo se traduce a 503 (o 504 por timeout).
 */

const env = require('../../config/env');
const { schemaRespuestaVision } = require('../../application/agenteExtractor/extractorVision.schemas');

const MAX_BYTES_RESPUESTA = 2 * 1024 * 1024;
const NOMBRE_HEADER_VALIDO = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

class ErrorExtractorVision extends Error {
  constructor(status, code, mensaje) {
    super(mensaje);
    this.status = status;
    this.code = code;
  }
}

const noDisponible = () => new ErrorExtractorVision(503, 'SERVICE_UNAVAILABLE', 'El extractor visual no está disponible, intenta más tarde');
const tiempoAgotado = () => new ErrorExtractorVision(504, 'GATEWAY_TIMEOUT', 'El extractor visual tardó demasiado en responder; intenta con menos fotos');

function urlHttpsValida(url) {
  if (typeof url !== 'string') return false;
  try { return new URL(url).protocol === 'https:'; } catch { return false; }
}

function configuracionValida({ url, apiKey, headerNombre }) {
  return urlHttpsValida(url)
    && typeof apiKey === 'string' && apiKey.length > 0 && !/[\r\n]/.test(apiKey)
    && typeof headerNombre === 'string' && NOMBRE_HEADER_VALIDO.test(headerNombre);
}

/**
 * @param {{ url?: string, apiKey?: string, headerNombre?: string, timeoutMs?: number,
 *           fetchImpl?: typeof fetch, registrar?: (msg: string) => void }} opciones
 * @returns {{ analizar: (payload: object) => Promise<object> }}
 */
function crearN8nVisionClient({ url, apiKey, headerNombre, timeoutMs = 180_000, fetchImpl = fetch, registrar = (m) => console.warn(m) } = {}) {
  async function consultar(payload) {
    const respuesta = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [headerNombre]: apiKey },
      body: JSON.stringify(payload),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!respuesta.ok) {
      registrar(`[n8nVision] n8n respondió ${respuesta.status}`);
      throw noDisponible();
    }
    if (!String(respuesta.headers?.get?.('content-type') ?? '').includes('application/json')) throw noDisponible();
    if (Number(respuesta.headers.get('content-length')) > MAX_BYTES_RESPUESTA) throw noDisponible();

    const texto = await respuesta.text(); // la misma señal corta también la lectura del cuerpo
    if (Buffer.byteLength(texto) > MAX_BYTES_RESPUESTA) throw noDisponible();

    const { error, value } = schemaRespuestaVision.validate(JSON.parse(texto), { abortEarly: true, stripUnknown: true });
    if (error) throw noDisponible();
    return value;
  }

  async function analizar(payload) {
    if (!configuracionValida({ url, apiKey, headerNombre })) {
      registrar('[n8nVision] configuración incompleta o inválida');
      throw noDisponible();
    }
    try {
      return await consultar(payload);
    } catch (err) {
      if (err instanceof ErrorExtractorVision) throw err;
      if (err?.name === 'TimeoutError') {
        registrar('[n8nVision] tiempo agotado');
        throw tiempoAgotado();
      }
      // Solo nombre y código del error: el mensaje puede traer la URL o la clave.
      const codigo = typeof err?.cause?.code === 'string' && /^[A-Z_]+$/.test(err.cause.code) ? ` ${err.cause.code}` : '';
      registrar(`[n8nVision] falla de conexión: ${err?.name ?? 'Error'}${codigo}`);
      throw noDisponible();
    }
  }

  return { analizar };
}

let instancia = null;

/** Cliente con la configuración de `env`, creado en la primera llamada (no tumba el arranque si falta). */
function analizar(payload) {
  if (!instancia) {
    instancia = crearN8nVisionClient({
      url: env.n8n.visionWebhookUrl, apiKey: env.n8n.apiKey, headerNombre: env.n8n.headerNombre,
    });
  }
  return instancia.analizar(payload);
}

module.exports = { crearN8nVisionClient, analizar };
