/**
 * auth.routes.js
 * Rutas de sesión. Se montan después del middleware de autenticación, así que llegar aquí ya
 * implica un token CAO válido.
 */

const { Router } = require('express');
const controller = require('../../../application/auth/auth.controller');

const router = Router();

// POST /auth/sesion — inicio de sesión: recibe el JWT de CAO por Bearer y responde con la cookie
// HttpOnly de sesión (H3b). Es la única ruta que acepta Bearer con SESION_TRANSPORTE=cookie.
router.post('/sesion', controller.iniciarSesion);

// GET /auth/sesion — usuario de la sesión actual (el front lo usa al recargar la app)
router.get('/sesion', controller.obtenerSesion);

// POST /auth/keepalive — latido periódico del front para que la sesión CAO no se venza
router.post('/keepalive', controller.mantenerSesion);

// POST /auth/salir — logout del lado de SIP (el token deja de servir en este backend)
router.post('/salir', controller.cerrarSesion);

module.exports = router;
