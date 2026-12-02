/**
 * 019_acceso_fuera_de_tienda.js
 * Registro de accesos a tiendas ajenas (SIP-05/06/07, filtro por tienda del usuario). Un usuario con
 * solo la regla I que pide datos de una tienda que CAO no le asignó deja una fila por día, empleado,
 * tienda, ruta y método; `conteo` acumula los intentos. Sirve para decidir el paso de `observar` a
 * `bloquear` (FILTRO_TIENDA).
 *
 * - Guarda números de empleado, nunca nombres ni correos.
 * - Sin FK a Tienda: el registro debe sobrevivir aunque la tienda cambie o se borre.
 * - SIN retención automática: la limpieza es manual (DELETE ... WHERE fecha < @corte).
 * - El rollback destruye el registro de accesos: usarlo solo en DEV.
 */

exports.up = async function (knex) {
  if (await knex.schema.hasTable('AccesoFueraDeTienda')) return;

  await knex.schema.createTable('AccesoFueraDeTienda', (t) => {
    t.increments('id');
    t.string('numero_empleado', 50).notNullable();
    t.string('cod_tienda_pedida', 20).notNullable();
    t.string('tiendas_usuario', 500).notNullable(); // códigos normalizados separados por coma; '' = lista vacía
    t.string('ruta', 150).notNullable();            // plantilla, p. ej. /api/v1/tiendas/:tiendaId/implementacion
    t.string('metodo', 10).notNullable();
    t.string('modo', 10).notNullable();             // observar | bloquear del primer acceso del día
    t.date('fecha').notNullable();                  // día UTC
    t.datetime('primer_acceso').notNullable();      // UTC
    t.datetime('ultimo_acceso').notNullable();      // UTC
    t.integer('conteo').notNullable().defaultTo(1);
    t.unique(['numero_empleado', 'cod_tienda_pedida', 'ruta', 'metodo', 'fecha'], { indexName: 'UX_AccesoFueraDeTienda_clave' });
    t.index(['fecha'], 'IX_AccesoFueraDeTienda_fecha');
  });
};

// El rollback destruye el registro de accesos: usarlo solo en DEV.
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('AccesoFueraDeTienda');
};
