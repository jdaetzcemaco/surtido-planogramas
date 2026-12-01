/**
 * extractorVision.schemas.js
 * Esquemas Joi del extractor visual (POST /agente-extractor/vision): la solicitud que llega del front
 * y la respuesta que devuelve n8n. Los nombres de campo van en inglés: son la frontera con el flujo
 * de n8n. Los topes deben coincidir con `front/src/utils/topesExtractorVision.ts`.
 */

const Joi = require('joi');

const MAX_FOTOS_VISION = 4;
const MAX_ITEMS_CATALOGO_VISION = 400;

// Los mensajes usan solo {{#label}}: nunca repiten el valor recibido (un dataUrl puede pesar MB).
const MENSAJES_DATA_URL = {
  'string.base':         '{{#label}} debe ser texto',
  'string.max':          '{{#label}} supera el tamaño máximo permitido',
  'string.pattern.base': '{{#label}} debe ser una imagen JPEG, PNG o WebP en base64',
};
const MENSAJES_IMAGEN_URL = {
  'string.base':         '{{#label}} debe ser texto',
  'string.max':          '{{#label}} supera el largo máximo permitido',
  'string.pattern.base': '{{#label}} debe ser una URL http o https',
};

const textoOpcional = (max) => Joi.string().allow('', null).max(max);

const itemCatalogo = Joi.object({
  sku:        Joi.string().min(1).max(50).required(),
  name:       textoOpcional(300),
  brand:      textoOpcional(200),
  category:   textoOpcional(200),
  price:      Joi.number().min(0).allow(null),
  dimensions: textoOpcional(200),
  specs:      textoOpcional(2000), // Visión catálogo
  // JC V2. El back NO descarga esta URL (sin SSRF): solo se reenvía a n8n. No agregar un fetch sin
  // revisión de seguridad. Patrón http(s) y no `uri()` para no rechazar URLs de CATI con espacios.
  imagen_url: textoOpcional(1000).pattern(/^https?:\/\//i).messages(MENSAJES_IMAGEN_URL),
});

const foto = Joi.object({
  id:      Joi.string().min(1).max(50).required(),
  label:   Joi.string().allow('').max(100).required(),
  dataUrl: Joi.string().max(4_000_000)
    .pattern(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/)
    .required()
    .messages(MENSAJES_DATA_URL),
});

const schemaSolicitudVision = Joi.object({
  store:    Joi.string().min(1).max(100).required(),
  category: textoOpcional(200),
  fixture:  Joi.object({
    name:   textoOpcional(200),
    width:  Joi.number().min(0).max(10000).allow(null),
    levels: Joi.number().integer().min(0).max(50).allow(null),
    depth:  Joi.number().min(0).max(10000).allow(null),
  }).required(),
  photos:  Joi.array().min(1).max(MAX_FOTOS_VISION).items(foto).required(),
  catalog: Joi.array().max(MAX_ITEMS_CATALOGO_VISION).items(itemCatalogo).required(),
});

const alternativa = Joi.object({
  sku:        Joi.string().allow('').max(50).required(),
  name:       Joi.string().allow('').max(300).required(),
  confidence: Joi.number().min(0).max(100).required(),
});

const itemRespuesta = Joi.object({
  sku:          Joi.string().allow('', null).max(50).required(),
  detectedName: Joi.string().allow('').max(300).required(),
  facings:      Joi.number().integer().min(0).max(1000).required(),
  confidence:   Joi.number().min(0).max(100).required(),
  moduleId:     Joi.string().allow('').max(50).required(),
  reason:       Joi.string().allow('').max(500).required(),
  // El prompt pide hasta 3, pero el esquema del modelo no impone maxItems: se acepta hasta 10.
  alternatives: Joi.array().max(10).items(alternativa).required(),
});

// Se valida con stripUnknown: descarta `raw` y cualquier clave extra de n8n.
const schemaRespuestaVision = Joi.object({
  fixtureSummary: Joi.string().allow('').max(2000).required(),
  rows: Joi.array().max(50).items(Joi.object({
    name:       Joi.string().allow('').max(300).required(),
    confidence: Joi.number().min(0).max(100).required(),
    items:      Joi.array().max(200).items(itemRespuesta).required(),
  })).required(),
  error: Joi.string().max(300),
});

module.exports = { schemaSolicitudVision, schemaRespuestaVision, MAX_FOTOS_VISION, MAX_ITEMS_CATALOGO_VISION };
