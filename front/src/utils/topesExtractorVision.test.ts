import { describe, expect, it } from 'vitest';
import { recortarSolicitudVision } from './topesExtractorVision';

const foto = (i: number, label = 'f') => ({ id: `f${i}`, label, dataUrl: 'data:image/jpeg;base64,AAAA' });
const item = (i: number) => ({ sku: String(i), specs: 'x' });

describe('recortarSolicitudVision', () => {
  it('con 450 ítems envía los primeros 400 en el mismo orden', () => {
    const resultado = recortarSolicitudVision({ photos: [foto(1)], catalog: Array.from({ length: 450 }, (_, i) => item(i)) });
    expect(resultado.catalog).toHaveLength(400);
    expect(resultado.catalog[0].sku).toBe('0');
    expect(resultado.catalog[399].sku).toBe('399');
  });

  it('recorta fotos a 4, label a 100 y specs a 2000', () => {
    const resultado = recortarSolicitudVision({
      photos: Array.from({ length: 6 }, (_, i) => foto(i, 'l'.repeat(150))),
      catalog: [{ sku: '1', specs: 's'.repeat(3000) }],
    });
    expect(resultado.photos).toHaveLength(4);
    expect(resultado.photos[0].label).toHaveLength(100);
    expect(resultado.catalog[0].specs).toHaveLength(2000);
  });

  it('deja intactos los ítems sin specs (JC V2)', () => {
    const jc = { sku: '1', imagen_url: 'https://cdn.test/a.jpg' };
    expect(recortarSolicitudVision({ photos: [foto(1)], catalog: [jc] }).catalog[0]).toEqual(jc);
  });

  it('no muta la entrada', () => {
    const entrada = { photos: Array.from({ length: 6 }, (_, i) => foto(i)), catalog: Array.from({ length: 450 }, (_, i) => item(i)) };
    recortarSolicitudVision(entrada);
    expect(entrada.photos).toHaveLength(6);
    expect(entrada.catalog).toHaveLength(450);
  });
});
