/**
 * codigoTienda.js
 * Normalización de códigos de tienda / centro SAP, compartida por implementación (inventario CATI)
 * y por la regla de acceso por tienda (permisos.js).
 */

/**
 * Normaliza un código de tienda / centro SAP para compararlos (sin mayúsculas ni espacios).
 * @param {string|null|undefined} codigo
 * @returns {string}
 */
function normalizarCodigoCentro(codigo) {
  return String(codigo ?? '').replace(/\s+/g, '').toUpperCase();
}

module.exports = { normalizarCodigoCentro };
