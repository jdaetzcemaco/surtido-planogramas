/**
 * pruebas.controller.js
 * Soporte de la colección Postman: siembra fixtures y limpia lo creado por una corrida.
 * Solo se monta con `pruebasMontables` (ver config/pruebasHabilitadas.js y routes/index.js).
 */

const Joi         = require('joi');
const usecases    = require('../../domain/pruebas/pruebas.usecases');
const repo        = require('../../infrastructure/repositories/pruebas.repository');
const blobStorage = require('../../infrastructure/storage/blobClient');
const { validarQueryEstricta, usuarioActual } = require('../compartido/validacion');
const { duenoCorrida, errorSinUsuario, errorCorridaRequerida } = require('../../domain/pruebas/datoPrueba.entity');

const VERSIONES_UUID = ['uuidv1', 'uuidv2', 'uuidv3', 'uuidv4', 'uuidv5'];
const listaIds = Joi.array().items(Joi.number().integer().min(1).max(2147483647)).max(500).unique().default([]);

// Estricto (validarQueryEstricta): una clave desconocida es 400, no se descarta en silencio.
const schemaLimpieza = Joi.object({
  corridaId:     Joi.string().guid({ version: VERSIONES_UUID, separator: '-' }).pattern(/^[0-9a-fA-F-]{36}$/).required(),
  planogramaIds: listaIds,
  tiendaIds:     listaIds,
  skus:          Joi.array().items(Joi.string().trim().min(1).max(50)).max(500).unique().default([]),
  accesorioIds:  listaIds,
});

async function sembrarFixtures(req, res, next) {
  try {
    // Sin corrida los fixtures quedarían sin marca y no se podrían limpiar nunca.
    if (!req.corridaPrueba) throw errorCorridaRequerida();
    const fixtures = await usecases.sembrarFixtures(repo, usuarioActual(req));
    res.status(201).json(fixtures);
  } catch (err) {
    next(err);
  }
}

async function limpiar(req, res, next) {
  try {
    const datos   = validarQueryEstricta(schemaLimpieza, req.body ?? {});
    const usuario = duenoCorrida(req.usuario);
    if (!usuario) throw errorSinUsuario();

    const resultado = await usecases.limpiarDatos(repo, blobStorage, {
      ...datos, corridaId: datos.corridaId.toLowerCase(), usuario,
    });
    res.json(resultado);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  schemaLimpieza,
  sembrarFixtures,
  limpiar,
};
