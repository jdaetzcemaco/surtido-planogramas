// JC V2 usa el mismo endpoint del back que Visión catálogo; la diferencia está en el payload
// (catalog con imagen_url en vez de specs de ficha técnica).
import type { ResultadoExtraccionJCv2, SolicitudExtraccionJCv2 } from '../types/extractorJCv2';
import { recortarSolicitudVision } from '../utils/topesExtractorVision';
import { httpClient } from './httpClient';

export const extractorJCv2Service = {
  analizar: (solicitud: SolicitudExtraccionJCv2) =>
    httpClient.post<ResultadoExtraccionJCv2>('/agente-extractor/vision', recortarSolicitudVision(solicitud)),
};
