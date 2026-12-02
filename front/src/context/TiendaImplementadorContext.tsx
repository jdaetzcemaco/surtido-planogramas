import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ElegirTiendaModal } from '../components/dominio/implementacion/ElegirTiendaModal/ElegirTiendaModal';
import { cargarTiendaImplementador, guardarTiendaImplementador } from '../config/preferenciasImplementador';
import { useToast } from './ToastContext';
import { useAuth } from './AuthContext';
import { useTiendas } from '../hooks/useTiendas';
import { debeOmitirModal, resolverSeleccionInicial } from '../domain/implementacion/seleccionTienda';
import type { TiendaImplementador } from '../types/implementacion';
import type { Tienda } from '../types/tienda';

/** Estado de la carga de las tiendas del usuario: `inactivo` = no es Implementador, no se consulta. */
export type EstadoTiendas = 'inactivo' | 'cargando' | 'error' | 'ok';

const SOLO_ACTIVAS = { estado: 'activo' } as const;

interface TiendaImplementadorContextValue {
  /** Tienda elegida por el Implementador en este navegador; `null` si todavía no eligió. */
  tienda: TiendaImplementador | null;
  elegirTienda: (tienda: TiendaImplementador) => void;
  abrirSelector: () => void;
  /** La tienda guardada ya no existe o está inactiva (404 del backend): se olvida y se pide otra. */
  descartarTiendaInvalida: () => void;
  /** Tiendas activas que el backend deja ver al usuario (las que CAO le asigna). */
  tiendasDisponibles: Tienda[];
  estadoTiendas: EstadoTiendas;
  recargarTiendas: () => void;
}

const TiendaImplementadorContext = createContext<TiendaImplementadorContextValue | null>(null);

// La tienda la elige el propio usuario (el backend no la deduce del JWT, ver contrato de
// GET /tiendas/{id}/implementacion); Mi tienda y Productos la comparten. Las tiendas disponibles se
// consultan una sola vez aquí (solo en modo Implementador) y las comparten el modal, el chip y el
// estado vacío; el backend ya devuelve solo las del usuario.
export function TiendaImplementadorProvider({ children }: { children: ReactNode }) {
  const { rol } = useAuth();
  const [tienda, setTienda] = useState<TiendaImplementador | null>(cargarTiendaImplementador);
  const [selectorAbierto, setSelectorAbierto] = useState(false);
  const { mostrarToast } = useToast();
  const { tiendas, cargando, error, recargar } = useTiendas(rol === 'implementador' ? SOLO_ACTIVAS : null);
  const estadoTiendas: EstadoTiendas =
    rol !== 'implementador' ? 'inactivo' : cargando ? 'cargando' : error ? 'error' : 'ok';

  // La preselección ocurre una sola vez por carga de la app: evita el bucle autoelegir → 404 → descartar.
  const autoHecha = useRef(false);

  const elegirTienda = useCallback((nueva: TiendaImplementador) => {
    guardarTiendaImplementador(nueva);
    setTienda(nueva);
    setSelectorAbierto(false);
  }, []);

  useEffect(() => {
    if (estadoTiendas !== 'ok' || autoHecha.current) return;
    const seleccion = resolverSeleccionInicial(tiendas, tienda);
    if (typeof seleccion === 'object') {
      autoHecha.current = true;
      elegirTienda(seleccion.auto);
    }
  }, [estadoTiendas, tiendas, tienda, elegirTienda]);

  const abrirSelector = useCallback(() => setSelectorAbierto(true), []);

  // Identidad estable: el estado se lee por ref para no relanzar el efecto del resumen (useImplementacion).
  const listaRef = useRef({ cargada: false, cantidad: 0 });
  listaRef.current = { cargada: estadoTiendas === 'ok', cantidad: tiendas.length };

  const descartarTiendaInvalida = useCallback(() => {
    guardarTiendaImplementador(null);
    setTienda(null);
    const { cargada, cantidad } = listaRef.current;
    setSelectorAbierto(!debeOmitirModal(cargada, cantidad, autoHecha.current));
    mostrarToast('La tienda guardada ya no está disponible. Elige tu tienda de nuevo.', 'error');
  }, [mostrarToast]);

  const valor = useMemo(
    () => ({
      tienda, elegirTienda, abrirSelector, descartarTiendaInvalida,
      tiendasDisponibles: tiendas, estadoTiendas, recargarTiendas: recargar,
    }),
    [tienda, elegirTienda, abrirSelector, descartarTiendaInvalida, tiendas, estadoTiendas, recargar],
  );

  return (
    <TiendaImplementadorContext.Provider value={valor}>
      {children}
      {selectorAbierto && (
        <ElegirTiendaModal
          actual={tienda}
          tiendas={tiendas}
          cargando={estadoTiendas === 'cargando' || estadoTiendas === 'inactivo'}
          error={estadoTiendas === 'error'}
          onReintentar={recargar}
          onElegir={elegirTienda}
          onClose={() => setSelectorAbierto(false)}
        />
      )}
    </TiendaImplementadorContext.Provider>
  );
}

export function useTiendaImplementador(): TiendaImplementadorContextValue {
  const context = useContext(TiendaImplementadorContext);
  if (!context) throw new Error('useTiendaImplementador debe usarse dentro de <TiendaImplementadorProvider>');
  return context;
}
