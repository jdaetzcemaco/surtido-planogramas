/**
 * accesoFueraDeTienda.repository.js  (dominio)
 * Contrato del repositorio — define los métodos que cualquier implementación
 * concreta debe proveer. No contiene lógica; es documentación ejecutable.
 *
 * La implementación concreta vive en:
 *   src/infrastructure/repositories/accesoFueraDeTienda.repository.js
 *
 * Registro de accesos a tiendas ajenas (SIP-05/06/07). Sin purga automática: la limpieza es manual.
 */

module.exports = {
  /**
   * Upsert de una fila del día por (numeroEmpleado, codTiendaPedida, ruta, metodo, fecha): si existe,
   * suma `incremento` a `conteo` y avanza `ultimo_acceso`; si no, la crea con `incremento` como conteo.
   * @param {{ numeroEmpleado: string, codTiendaPedida: string, tiendasUsuario: string, ruta: string,
   *           metodo: string, modo: string, fecha: string, incremento: number, ahora: Date }} fila
   *        `fecha` en formato YYYY-MM-DD (día UTC); `tiendasUsuario` = códigos unidos por coma.
   * @returns {Promise<void>}
   */
  registrar: async (_fila) => { throw new Error('No implementado'); },
};
