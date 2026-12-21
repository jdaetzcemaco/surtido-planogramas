import type { ResultadoExtraccionVision, SolicitudExtraccionVision } from '../types/extractorVisionCatalogo';
import { recortarSolicitudVision } from '../utils/topesExtractorVision';
import { ejecutarTrabajo } from './trabajos.service';

export const extractorVisionCatalogoService = {
  analizar: (solicitud: SolicitudExtraccionVision) =>
    ejecutarTrabajo<ResultadoExtraccionVision>('/agente-extractor/vision', recortarSolicitudVision(solicitud)),
};
