/**
 * 020_dato_prueba.js
 * Marca de los datos creados por una corrida de pruebas Postman (SIP-13). La limpieza de
 * POST /pruebas/limpieza solo borra lo registrado aquí por la misma corrida y el mismo usuario.
 *
 * - Guarda números de empleado, nunca nombres.
 * - Sin FK: la fila debe sobrevivir al borrado de la entidad que marca.
 * - En PROD queda vacía (las rutas de pruebas nunca se montan).
 * - El rollback pierde las marcas de las corridas abiertas: usarlo solo en DEV.
 */

exports.up = async function (knex) {
  if (await knex.schema.hasTable('DatoPrueba')) return;

  await knex.schema.createTable('DatoPrueba', (t) => {
    t.increments('id');
    t.uuid('corrida').notNullable();                  // uniqueidentifier
    t.string('tabla', 20).notNullable();              // Planograma | Tienda | Accesorio | Producto
    t.string('clave', 50).notNullable();              // id como texto o SKU (Producto.sku es string(50))
    t.string('creado_por', 50).notNullable();         // número de empleado
    t.datetime('creado_en').notNullable().defaultTo(knex.raw('SYSUTCDATETIME()'));
    t.unique(['tabla', 'clave'], { indexName: 'UX_DatoPrueba_clave' });
    t.index(['corrida', 'creado_por', 'tabla'], 'IX_DatoPrueba_corrida');
  });
  await knex.raw("ALTER TABLE [DatoPrueba] ADD CONSTRAINT [CK_DatoPrueba_tabla] CHECK ([tabla] IN ('Planograma','Tienda','Accesorio','Producto'))");
};

// Solo DEV: pierde las marcas de las corridas abiertas.
exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('DatoPrueba');
};
