/**
 * agenteExtractor.routes.js
 * Define las rutas del Agente Extractor del Planograma y las conecta al controller.
 */

const { Router } = require('express');
const controller = require('../../../application/agenteExtractor/agenteExtractor.controller');
const controllerImagen = require('../../../application/agenteExtractor/extractorImagenNumerada.controller');
const controllerFacings = require('../../../application/agenteExtractor/extractorFacings.controller');
const controllerPdf = require('../../../application/agenteExtractor/extractorPdfPlanograma.controller');
const controllerVision = require('../../../application/agenteExtractor/extractorVision.controller');
const { schemaSolicitudVision } = require('../../../application/agenteExtractor/extractorVision.schemas');

const { requiereAnalista } = require('../middlewares/autorizacion');
const { validarCuerpo } = require('../middlewares/validarCuerpo');
const { agenteExtractorLimiter, visionLimiter } = require('../middlewares/rateLimit');

const router = Router();
router.use(requiereAnalista); // A transitoria: sin permiso propio en CAO (DT-11)
router.use(agenteExtractorLimiter); // H6: 30/min por usuario en todo /agente-extractor/*

// POST /agente-extractor/mensaje — envía un mensaje del chat y recibe la respuesta + borrador
router.post('/mensaje', controller.procesarMensaje);

// POST /agente-extractor/imagen — interpreta una foto de mueble numerado (niveles/SKUs/facings)
router.post('/imagen', controllerImagen.procesarImagen);

// POST /agente-extractor/facings — ubica un recuadro por cada facing en una foto ya aplanada (Lienzo)
router.post('/facings', controllerFacings.procesarImagen);

// POST /agente-extractor/pdf-planograma — lee el layout completo de un PDF de planograma (cuerpos,
// secciones, niveles, espacios) e identifica los productos contra CATI. Body más grande: ver app.js
router.post('/pdf-planograma', controllerPdf.procesarPdf);

// POST /agente-extractor/vision — extractor visual (Claude vía n8n, servidor a servidor). Body de 12 MB: ver app.js
router.post('/vision', validarCuerpo(schemaSolicitudVision), visionLimiter, controllerVision.analizar);

module.exports = router;
