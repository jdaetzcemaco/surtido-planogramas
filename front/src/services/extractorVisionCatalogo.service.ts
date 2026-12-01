import type { ResultadoExtraccionVision, SolicitudExtraccionVision } from '../types/extractorVisionCatalogo';
import { recortarSolicitudVision } from '../utils/topesExtractorVision';
import { httpClient } from './httpClient';

export const extractorVisionCatalogoService = {
  analizar: (solicitud: SolicitudExtraccionVision) =>
    httpClient.post<ResultadoExtraccionVision>('/agente-extractor/vision', recortarSolicitudVision(solicitud)),
};
