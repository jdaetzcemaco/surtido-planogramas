import { ejecutarTrabajo } from './trabajos.service';
import type { MensajeAgenteExtractorInput, RespuestaAgenteExtractor } from '../types/agenteExtractor';

export const agenteExtractorService = {
  enviarMensaje: (datos: MensajeAgenteExtractorInput) =>
    ejecutarTrabajo<RespuestaAgenteExtractor>('/agente-extractor/mensaje', datos),
};
