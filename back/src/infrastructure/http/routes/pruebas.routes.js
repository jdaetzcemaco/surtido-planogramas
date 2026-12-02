/**
 * pruebas.routes.js
 * Rutas de soporte de la colección Postman. Solo se montan con `pruebasMontables` (PRUEBAS_HABILITADAS=true
 * y NODE_ENV development|test; ver config/pruebasHabilitadas.js y routes/index.js).
 */

const { Router } = require('express');
const controller = require('../../../application/pruebas/pruebas.controller');

const { requiereAnalista } = require('../middlewares/autorizacion');

const router = Router();
router.use(requiereAnalista); // A transitoria: sin permiso propio en CAO (DT-11)

// POST /pruebas/fixtures — siembra los datos que la API no puede crear (primer request de la colección)
router.post('/fixtures', controller.sembrarFixtures);

// POST /pruebas/limpieza — borra solo lo que la corrida del usuario dejó registrado en DatoPrueba (último request de la colección)
router.post('/limpieza', controller.limpiar);

module.exports = router;
