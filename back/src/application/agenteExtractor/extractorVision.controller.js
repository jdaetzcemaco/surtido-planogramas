/**
 * extractorVision.controller.js
 * POST /agente-extractor/vision — extractor visual. Valida de nuevo el cuerpo (el middleware solo lo
 * comprueba) y reenvía a n8n únicamente el valor validado. Sin persistencia.
 */

const { schemaSolicitudVision } = require('./extractorVision.schemas');
const { validarConJoi } = require('../compartido/validacion');
const n8nVisionClient = require('../../infrastructure/n8n/n8nVisionClient');

// Trabajo asíncrono (H3b): n8n puede tardar hasta 2 min, más que el corte de ~45 s del proxy de la SWA.
function prepararAnalisis(req) {
  const datos = validarConJoi(schemaSolicitudVision, req.body);
  return () => n8nVisionClient.analizar(datos);
}

module.exports = { prepararAnalisis };
