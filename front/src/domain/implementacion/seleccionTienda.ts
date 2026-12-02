// Decide qué hacer con la tienda del Implementador según las tiendas que CAO le asigna. Función pura.
import type { Tienda } from '../../types/tienda';
import type { TiendaImplementador } from '../../types/implementacion';

/**
 * - `conservar`: ya hay una tienda elegida; manda el backend (un 404 la descarta).
 * - `sin-tiendas`: el usuario no tiene tiendas asignadas.
 * - `{ auto }`: una sola tienda; se elige sola.
 * - `elegir`: dos o más; el usuario escoge.
 */
export type SeleccionInicial = 'conservar' | 'sin-tiendas' | 'elegir' | { auto: TiendaImplementador };

export function resolverSeleccionInicial(
  tiendas: Pick<Tienda, 'id' | 'codigo' | 'nombre'>[],
  actual: TiendaImplementador | null,
): SeleccionInicial {
  if (actual !== null) return 'conservar';
  if (tiendas.length === 0) return 'sin-tiendas';
  if (tiendas.length === 1) {
    const { id, codigo, nombre } = tiendas[0];
    return { auto: { id, codigo, nombre } };
  }
  return 'elegir';
}

/**
 * Un 404 del resumen descarta la tienda guardada. Con 0 tiendas se ve el estado vacío y, con 1 aún sin
 * autoelegir, se reelige sola: en esos casos no se abre el modal. Solo se decide con la lista cargada.
 */
export function debeOmitirModal(listaCargada: boolean, cantidadTiendas: number, autoHecha: boolean): boolean {
  return listaCargada && (cantidadTiendas === 0 || (cantidadTiendas === 1 && !autoHecha));
}

/** La lista de tiendas aún no corresponde a los filtros actuales (no terminó ninguna carga con ellos). */
export function cargaPendiente(cargando: boolean, claveCargada: string | null, claveActual: string | null): boolean {
  return claveActual !== null && (cargando || claveCargada !== claveActual);
}
