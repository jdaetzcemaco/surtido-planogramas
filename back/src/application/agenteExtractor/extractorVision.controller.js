/**
 * extractorVision.controller.js
 * POST /agente-extractor/vision — extractor visual. Valida de nuevo el cuerpo (el middleware solo lo
 * comprueba) y reenvía a n8n únicamente el valor validado. Sin persistencia.
 */

const { schemaSolicitudVision } = require('./extractorVision.schemas');
const { validarConJoi } = require('../compartido/validacion');
const n8nVisionClient = require('../../infrastructure/n8n/n8nVisionClient');

async function analizar(req, res, next) {
  try {
    const datos = validarConJoi(schemaSolicitudVision, req.body);
    res.json(await n8nVisionClient.analizar(datos));
  } catch (err) { next(err); }
}

module.exports = { analizar };
