/**
 * agenteExtractor.routes.js
 * Define las rutas del Agente Extractor del Planograma y las conecta al controller.
 *
 * Trabajos asíncronos (H3b): detrás del backend enlazado de la Static Web App el proxy corta a los ~45 s,
 * así que las cinco rutas de IA responden 202 { trabajoId, estado: 'en_curso' } y el front consulta
 * GET /agente-extractor/trabajos/:id hasta `listo` (con `resultado`) o `error` (con `status` y `error`).
 * Los 400 de validación siguen saliendo en la misma respuesta del POST.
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
const { agenteExtractorLimiter, visionLimiter, consultaTrabajosLimiter } = require('../middlewares/rateLimit');
const { comoTrabajo, consultarTrabajo } = require('../trabajos');

const router = Router();
router.use(requiereAnalista); // A transitoria: sin permiso propio en CAO (DT-11)

// GET /agente-extractor/trabajos/:id — estado de un trabajo del mismo usuario. Va antes del limitador
// general: el front consulta cada ~2 s y no debe gastar el cupo de 30/min de los análisis.
router.get('/trabajos/:id', consultaTrabajosLimiter, consultarTrabajo());

router.use(agenteExtractorLimiter); // H6: 30/min por usuario en todo /agente-extractor/* (salvo la consulta)

// POST /agente-extractor/mensaje — envía un mensaje del chat; el resultado trae la respuesta + borrador
router.post('/mensaje', comoTrabajo(controller.prepararMensaje));

// POST /agente-extractor/imagen — interpreta una foto de mueble numerado (niveles/SKUs/facings)
router.post('/imagen', comoTrabajo(controllerImagen.prepararImagen));

// POST /agente-extractor/facings — ubica un recuadro por cada facing en una foto ya aplanada (Lienzo)
router.post('/facings', comoTrabajo(controllerFacings.prepararImagen));

// POST /agente-extractor/pdf-planograma — lee el layout completo de un PDF de planograma (cuerpos,
// secciones, niveles, espacios) e identifica los productos contra CATI. Body más grande: ver app.js
router.post('/pdf-planograma', comoTrabajo(controllerPdf.prepararPdf));

// POST /agente-extractor/vision — extractor visual (Claude vía n8n, servidor a servidor). Body de 12 MB: ver app.js
router.post('/vision', validarCuerpo(schemaSolicitudVision), visionLimiter, comoTrabajo(controllerVision.prepararAnalisis));

module.exports = router;
