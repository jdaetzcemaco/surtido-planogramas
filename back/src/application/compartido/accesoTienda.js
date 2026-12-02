/**
 * accesoTienda.js  (aplicación)
 * Arma el objeto `acceso` que los controllers pasan a los casos de uso para el filtro por tienda
 * (SIP-05/06/07). El dominio no lee env ni Express: el modo y el registro llegan por aquí.
 * La ruta es la plantilla (`/api/v1/tiendas/:tiendaId/implementacion`), nunca la URL real: no lleva
 * ids, query string, headers ni body. El prefijo (`baseUrl`, que conserva el texto recibido) va en minúsculas: Express no distingue mayúsculas y cada
 * variante sería una clave nueva del caché del registro.
 */

const filtroTienda = require('../../infrastructure/accesoTienda/filtroTienda');

function accesoTiendaDe(req, filtro = filtroTienda) {
  return {
    usuario: req.usuario,
    filtro,
    contexto: { metodo: req.method, ruta: `${req.baseUrl.toLowerCase()}${req.route?.path ?? ''}` },
  };
}

module.exports = { accesoTiendaDe };
