import type { FotoMuebleVision } from '../types/extractorVisionCatalogo';

// Topes del POST /agente-extractor/vision. Deben coincidir con extractorVision.schemas.js del back:
// si el front envía más, el back responde 400. Antes los aplicaba n8n en silencio (slice).
export const MAX_FOTOS_EXTRACTOR_VISION = 4;
export const MAX_ITEMS_CATALOGO_VISION = 400;
export const MAX_LARGO_SPECS_VISION = 2000;
export const MAX_LARGO_ETIQUETA_FOTO_VISION = 100;

/** Copia de la solicitud recortada a los topes del back. No muta la entrada. */
export function recortarSolicitudVision<T extends { photos: FotoMuebleVision[]; catalog: object[] }>(
  solicitud: T,
): T {
  return {
    ...solicitud,
    photos: solicitud.photos
      .slice(0, MAX_FOTOS_EXTRACTOR_VISION)
      .map((foto) => ({ ...foto, label: foto.label.slice(0, MAX_LARGO_ETIQUETA_FOTO_VISION) })),
    // Los ítems de JC V2 no traen `specs`: se dejan tal cual.
    catalog: solicitud.catalog.slice(0, MAX_ITEMS_CATALOGO_VISION).map((item) => {
      const { specs } = item as { specs?: unknown };
      return typeof specs === 'string' ? { ...item, specs: specs.slice(0, MAX_LARGO_SPECS_VISION) } : item;
    }),
  };
}
