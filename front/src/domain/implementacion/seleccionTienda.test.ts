import { describe, expect, it } from 'vitest';
import { cargaPendiente, debeOmitirModal, resolverSeleccionInicial } from './seleccionTienda';

const tienda = (id: number) => ({ id, codigo: `T00${id}`, nombre: `Tienda ${id}` });

describe('resolverSeleccionInicial', () => {
  it('con una tienda ya elegida la conserva, sin importar la lista', () => {
    const actual = { id: 9, codigo: 'T009', nombre: 'Otra' };
    expect(resolverSeleccionInicial([], actual)).toBe('conservar');
    expect(resolverSeleccionInicial([tienda(1)], actual)).toBe('conservar');
  });

  it('sin tiendas asignadas', () => {
    expect(resolverSeleccionInicial([], null)).toBe('sin-tiendas');
  });

  it('con una sola tienda la elige sola y solo copia id, codigo y nombre', () => {
    const completa = { ...tienda(1), tipo: 'GRANDE', estado: 'activo', marca: null, region: null };
    const r = resolverSeleccionInicial([completa], null);
    expect(r).toEqual({ auto: { id: 1, codigo: 'T001', nombre: 'Tienda 1' } });
    expect(Object.keys((r as { auto: object }).auto)).toEqual(['id', 'codigo', 'nombre']);
  });

  it('con dos o más pide elegir', () => {
    expect(resolverSeleccionInicial([tienda(1), tienda(2)], null)).toBe('elegir');
  });
});

describe('debeOmitirModal', () => {
  it('no omite el modal si la lista no está cargada', () => {
    expect(debeOmitirModal(false, 0, false)).toBe(false);
  });
  it('omite con 0 tiendas y con 1 sin autoelegir', () => {
    expect(debeOmitirModal(true, 0, true)).toBe(true);
    expect(debeOmitirModal(true, 1, false)).toBe(true);
  });
  it('abre el modal con 1 ya autoelegida o con 2 o más', () => {
    expect(debeOmitirModal(true, 1, true)).toBe(false);
    expect(debeOmitirModal(true, 3, false)).toBe(false);
  });
});

describe('cargaPendiente', () => {
  it('sin filtros no hay carga pendiente', () => {
    expect(cargaPendiente(false, null, null)).toBe(false);
  });
  it('pendiente hasta terminar una carga con los filtros actuales (I-3)', () => {
    expect(cargaPendiente(false, null, 'a')).toBe(true);
    expect(cargaPendiente(true, 'a', 'a')).toBe(true);
    expect(cargaPendiente(false, 'a', 'b')).toBe(true);
    expect(cargaPendiente(false, 'a', 'a')).toBe(false);
  });
});
