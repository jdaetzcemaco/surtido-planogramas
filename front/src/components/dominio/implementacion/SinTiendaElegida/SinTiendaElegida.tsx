import { Button } from '../../../ui/Button/Button';
import { EmptyState } from '../../../ui/EmptyState/EmptyState';
import { useTiendaImplementador } from '../../../../context/TiendaImplementadorContext';
import { resolverSeleccionInicial } from '../../../../domain/implementacion/seleccionTienda';

/** Estado vacío de las vistas del Implementador mientras no haya una tienda elegida. */
export function SinTiendaElegida() {
  const { tienda, abrirSelector, tiendasDisponibles, estadoTiendas, recargarTiendas } = useTiendaImplementador();

  if (estadoTiendas === 'error') {
    return (
      <div role="alert">
        <EmptyState
          titulo="No se pudieron cargar tus tiendas"
          hint="Revisa tu conexión e inténtalo de nuevo."
          accion={<Button variante="outline" onClick={recargarTiendas}>Reintentar</Button>}
        />
      </div>
    );
  }

  const seleccion = estadoTiendas === 'ok' ? resolverSeleccionInicial(tiendasDisponibles, tienda) : null;

  // Cargando, o con una sola tienda que se está eligiendo sola.
  if (seleccion === null || typeof seleccion === 'object') {
    return <p className="elegir-tienda__cargando" role="status">Cargando tiendas…</p>;
  }

  if (seleccion === 'sin-tiendas') {
    return (
      <div role="status">
        <EmptyState titulo="No tienes tiendas asignadas" hint="Solicita acceso a Mesa de Ayuda." />
      </div>
    );
  }

  return (
    <EmptyState
      titulo="Elige tu tienda"
      hint="Para ver los planogramas que te toca montar, primero elige la tienda en la que trabajas."
      accion={<Button onClick={abrirSelector}>Elegir tienda</Button>}
    />
  );
}
