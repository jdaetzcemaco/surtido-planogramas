/**
 * accesoFueraDeTienda.repository.js  (infraestructura)
 * Implementación concreta del contrato del dominio usando Knex + SQL Server.
 *
 * Upsert atómico con MERGE ... WITH (HOLDLOCK): seguro con varias instancias del App Service.
 * El SQL es constante y todos los valores van por bindings. Sin DELETE ni purga: la limpieza de la
 * tabla es manual (ver ESTADO_MODULOS.md).
 */

const SQL_UPSERT = 'MERGE AccesoFueraDeTienda WITH (HOLDLOCK) AS destino '
  + 'USING (SELECT ? AS numero_empleado, ? AS cod_tienda_pedida, ? AS tiendas_usuario, ? AS ruta, '
  + '? AS metodo, ? AS modo, ? AS fecha, ? AS incremento, ? AS ahora) AS origen '
  + 'ON destino.numero_empleado = origen.numero_empleado AND destino.cod_tienda_pedida = origen.cod_tienda_pedida '
  + 'AND destino.ruta = origen.ruta AND destino.metodo = origen.metodo AND destino.fecha = origen.fecha '
  + 'WHEN MATCHED THEN UPDATE SET conteo = destino.conteo + origen.incremento, '
  + 'ultimo_acceso = CASE WHEN origen.ahora > destino.ultimo_acceso THEN origen.ahora ELSE destino.ultimo_acceso END '
  + 'WHEN NOT MATCHED THEN INSERT (numero_empleado, cod_tienda_pedida, tiendas_usuario, ruta, metodo, modo, fecha, '
  + 'primer_acceso, ultimo_acceso, conteo) VALUES (origen.numero_empleado, origen.cod_tienda_pedida, '
  + 'origen.tiendas_usuario, origen.ruta, origen.metodo, origen.modo, origen.fecha, origen.ahora, origen.ahora, '
  + 'origen.incremento);';

// Violación de llave única / índice único: dos instancias insertaron la misma clave a la vez.
const ERRORES_CLAVE_DUPLICADA = [2627, 2601];

function esClaveDuplicada(err) {
  return ERRORES_CLAVE_DUPLICADA.includes(err?.number);
}

function crearRepositorio(db) {
  function ejecutar(fila) {
    return db.raw(SQL_UPSERT, [
      fila.numeroEmpleado, fila.codTiendaPedida, fila.tiendasUsuario, fila.ruta,
      fila.metodo, fila.modo, fila.fecha, fila.incremento, fila.ahora,
    ]);
  }

  async function registrar(fila) {
    try {
      await ejecutar(fila);
    } catch (err) {
      if (!esClaveDuplicada(err)) throw err;
      await ejecutar(fila); // un único reintento: ahora la fila ya existe y el MERGE la actualiza
    }
  }

  return { registrar };
}

// Por defecto se usa la conexión de la app; la carga es perezosa para no abrirla en las pruebas.
let porDefecto = null;
function registrarConConexionDeLaApp(fila) {
  porDefecto ??= crearRepositorio(require('../db/connection'));
  return porDefecto.registrar(fila);
}

module.exports = { registrar: registrarConConexionDeLaApp, crearRepositorio, SQL_UPSERT };
