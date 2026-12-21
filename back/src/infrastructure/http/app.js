/**
 * app.js
 * Configura y exporta la instancia de Express.
 * No arranca el servidor — eso lo hace index.js.
 */

const express    = require('express');
const helmet     = require('helmet');
const cors       = require('cors');
const env        = require('../../config/env');
const router     = require('./routes');
const notFound   = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');
const { crearServicioNoDisponible } = require('./middlewares/servicioNoDisponible');

const app = express();

// H7: número de proxies delante (App Service = 1). Número, nunca `true` (confiaría en XFF
// falsificado). Con backend enlazado de la SWA, Front Door, Application Gateway o APIM se ajusta con
// TRUST_PROXY_SALTOS (config/env.js); los limitadores van por usuario, no por IP.
app.set('trust proxy', env.trustProxySaltos);

// ─── Seguridad ────────────────────────────────────────────────────────────────
app.use(helmet());

// ─── CORS ─────────────────────────────────────────────────────────────────────
app.use(cors({ origin: env.CORS_ORIGIN }));

// ─── Modo degradado ───────────────────────────────────────────────────────────
// Va después de cors (el front puede leer el 503) y antes de los parsers y del router: con una
// variable obligatoria ausente no se parsea ningún body ni se valida el token.
app.use('/api/v1', crearServicioNoDisponible(env.variablesInvalidas));

// ─── Parseo de body ───────────────────────────────────────────────────────────
// Límite subido de 100kb (default) a 8mb: el Agente Extractor de Imagen Numerada y las evidencias
// (hasta 5MB) reciben fotos en base64. Los adjuntos de versión no pasan por aquí: se suben directo
// a Azure Blob con URL SAS.
// El Agente Importador de PDF recibe el PDF completo en base64 (hasta 15MB decodificado, ver
// extractorPdfPlanograma.controller.js): esa ruta se parsea antes con su propio límite y el
// parser general la deja pasar porque el body ya viene leído.
app.use('/api/v1/agente-extractor/pdf-planograma', express.json({ limit: '21mb' }));
app.use('/api/v1/agente-extractor/vision', express.json({ limit: '12mb' }));
// La descarga de productos por planograma recibe hasta 30 000 ids de posición: cuerpo propio de 512 kb.
app.use('/api/v1/implementacion/productos/exportar', express.json({ limit: '512kb' }));
app.use(express.json({ limit: '8mb' }));

// ─── Rutas ────────────────────────────────────────────────────────────────────
app.use('/api/v1', router);

// ─── 404 y manejo de errores (deben ir al final, en este orden) ───────────────
app.use(notFound);
app.use(errorHandler);

module.exports = app;
