/**
 * 021_sesion_navegador.js
 * Sesiones del navegador (H3b, DT-115). La cookie `__Host-sip_sesion` solo lleva un id aleatorio de
 * 32 bytes; aquí se guarda su SHA-256 (nunca el id) y el JWT de CAO cifrado con AES-256-GCM
 * (SESION_LLAVE, ver infrastructure/seguridad/cifradorSesion.js).
 *
 * - Tabla compartida por todas las instancias del App Service: cerrar sesión vale en todas.
 * - Sin FK: el número de empleado viene de CAO.
 * - Las filas vencidas las borra el back (sesionNavegador.repository.eliminarVencidas).
 * - El rollback cierra todas las sesiones abiertas (los usuarios vuelven a entrar desde NOVA).
 */

exports.up = async function (knex) {
  if (await knex.schema.hasTable('SesionNavegador')) return;

  await knex.schema.createTable('SesionNavegador', (t) => {
    t.specificType('id_hash', 'char(64)').notNullable().primary('PK_SesionNavegador'); // SHA-256 hex del id
    t.text('token_cifrado').notNullable();                // nvarchar(max): v1.iv.tag.datos (base64url)
    t.string('numero_empleado', 50).notNullable();
    t.datetime('creada_en').notNullable();
    t.datetime('ultimo_uso').notNullable();
    t.datetime('vence_en').notNullable();                 // tope absoluto (SESION_MAXIMA_HORAS)
    t.index(['vence_en'], 'IX_SesionNavegador_vence');
    t.index(['ultimo_uso'], 'IX_SesionNavegador_uso');
  });
};

exports.down = async function (knex) {
  await knex.schema.dropTableIfExists('SesionNavegador');
};
