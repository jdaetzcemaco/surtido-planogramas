import { ejecutarTrabajo } from './trabajos.service';
import type { ResultadoExtraccionImagen } from '../types/extractorImagenNumerada';

export const extractorImagenNumeradaService = {
  analizar: (datos: { imagen_base64: string; mime_type: string }) =>
    ejecutarTrabajo<ResultadoExtraccionImagen>('/agente-extractor/imagen', datos),
};
