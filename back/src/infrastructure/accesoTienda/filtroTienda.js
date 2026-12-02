/**
 * filtroTienda.js  (infraestructura)
 * Adaptador del filtro por tienda: expone el modo (observar | bloquear, viene de env.js) y el
 * registro de accesos a tiendas ajenas. Cada acceso deja una línea en el log y se acumula en
 * AccesoFueraDeTienda, con un caché en memoria que envía DELTAS como máximo cada 5 minutos por clave
 * (el MERGE del repositorio los suma: nunca se manda el total acumulado).
 *
 * `registrar` es síncrono y nunca lanza ni deja promesas sin atrapar: registrar no puede romper la
 * petición. Sin purga de la tabla: la limpieza es manual.
 */

const env = require('../../config/env');

const LIMITE = { numeroEmpleado: 50, codTienda: 20, tiendasUsuario: 500, ruta: 150, metodo: 10 };

function truncar(valor, max) {
  // Sin saltos de línea ni tabuladores: el valor termina en una línea de log.
  return String(valor ?? '').replace(/[\r\n\t]+/g, ' ').slice(0, max);
}

// Une códigos con coma mientras el total quepa; el corte cae en un límite de código.
function unirCodigos(codigos, max) {
  let texto = '';
  for (const codigo of codigos ?? []) {
    const limpio = truncar(codigo, LIMITE.codTienda);
    const candidato = texto === '' ? limpio : `${texto},${limpio}`;
    if (candidato.length > max) break;
    texto = candidato;
  }
  return texto;
}

function crearFiltroTienda({
  modo, repo, ahora = () => new Date(), log = console, intervaloMs = 5 * 60 * 1000, maxClaves = 5000,
}) {
  const cache = new Map();
  let diaVisto = null;

  const avisarFallo = (err) => log.warn('[filtro-tienda] no se pudo registrar:', err?.message);

  function escribir(fila, momento) {
    Promise.resolve(repo.registrar({ ...fila, modo, ahora: momento })).catch(avisarFallo);
  }

  function registrar(evento) {
    try {
      const momento = ahora();
      const fecha = momento.toISOString().slice(0, 10);
      if (fecha !== diaVisto) { cache.clear(); diaVisto = fecha; }

      const numeroEmpleado  = truncar(evento.numeroEmpleado, LIMITE.numeroEmpleado);
      const codTiendaPedida = truncar(evento.codTiendaPedida, LIMITE.codTienda);
      const tiendasUsuario  = unirCodigos(evento.tiendasUsuario, LIMITE.tiendasUsuario);
      const ruta            = truncar(evento.ruta, LIMITE.ruta);
      const metodo          = truncar(evento.metodo, LIMITE.metodo);
      const fila = { numeroEmpleado, codTiendaPedida, tiendasUsuario, ruta, metodo, fecha };

      const clave = [numeroEmpleado, codTiendaPedida, metodo, ruta, fecha].join('|');
      let entrada = cache.get(clave);
      let incremento = 0;

      if (!entrada) {
        if (cache.size >= maxClaves) cache.clear();
        entrada = { pendiente: 0, ultimaEscritura: momento.getTime() };
        cache.set(clave, entrada);
        incremento = 1;
      } else {
        entrada.pendiente += 1;
        if (momento.getTime() - entrada.ultimaEscritura >= intervaloMs) {
          incremento = entrada.pendiente;
          entrada.pendiente = 0;
          entrada.ultimaEscritura = momento.getTime();
        }
      }

      if (incremento > 0) {
        log.warn(`[filtro-tienda] modo=${modo} numeroEmpleado=${numeroEmpleado} tienda=${codTiendaPedida} `
          + `tiendasUsuario=${tiendasUsuario} ${metodo} ${ruta} conteo=${incremento}`);
        escribir({ ...fila, incremento }, momento);
      }
    } catch (err) {
      try { avisarFallo(err); } catch { /* el log tampoco puede romper la petición */ }
    }
  }

  return { modo, registrar, _tamanoCache: () => cache.size };
}

module.exports = crearFiltroTienda({
  modo: env.filtroTienda.modo,
  repo: require('../repositories/accesoFueraDeTienda.repository'),
});
module.exports.crearFiltroTienda = crearFiltroTienda;
