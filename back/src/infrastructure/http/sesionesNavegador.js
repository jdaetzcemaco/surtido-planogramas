/**
 * sesionesNavegador.js
 * Instancia del servicio de sesiones del navegador (H3b) con la configuración de la app: repositorio
 * SQL (SesionNavegador), cifrador con SESION_LLAVE y vencimientos de config/env.js. Se crea al primer
 * uso para no abrir la BD en las pruebas; las pruebas inyectan su propio servicio.
 */

const env = require('../../config/env');
const { crearServicioSesion } = require('../../application/auth/sesionNavegador.service');
const { crearCifradorDesdeConfig } = require('../seguridad/cifradorSesion');

let servicio = null;

function obtenerServicioSesion() {
  if (servicio) return servicio;
  const { cifrador, origen } = crearCifradorDesdeConfig(env.sesion.llave, env.NODE_ENV);
  if (origen === 'memoria') {
    console.warn('[sesion] SESION_LLAVE no configurada: llave en memoria (cada reinicio cierra las sesiones con cookie).');
  } else if (origen !== 'configurada') {
    console.error('[sesion] SESION_LLAVE ausente o inválida en production: no se abren sesiones con cookie (503).');
  }
  const { repositorioDeLaApp } = require('../repositories/sesionNavegador.repository');
  servicio = crearServicioSesion({
    repo: repositorioDeLaApp(),
    cifrador,
    inactividadMin: env.sesion.inactividadMin,
    maximaHoras: env.sesion.maximaHoras,
  });
  return servicio;
}

/** Solo pruebas: reemplaza (o con null, olvida) la instancia. */
function usarServicioSesion(otro) {
  servicio = otro;
}

module.exports = { obtenerServicioSesion, usarServicioSesion };
