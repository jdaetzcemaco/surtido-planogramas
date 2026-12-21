/**
 * cifradorSesion.js
 * Cifra el JWT de CAO que se guarda en SesionNavegador (H3b). AES-256-GCM con IV aleatorio de 12 bytes.
 * Formato: `v1.<iv>.<tag>.<datos>` en base64url.
 *
 * Llave: SESION_LLAVE (32 bytes en base64). Sin llave:
 *   - production → no hay cifrador: POST /auth/sesion responde 503 (el Bearer sigue con SESION_TRANSPORTE=mixto).
 *   - otros ambientes → llave aleatoria en memoria (cada reinicio cierra las sesiones con cookie).
 * Cambiar la llave cierra todas las sesiones abiertas (no se pueden descifrar): es la forma de revocarlas.
 */

const crypto = require('node:crypto');

const VERSION = 'v1';

function crearCifrador(llave) {
  if (!Buffer.isBuffer(llave) || llave.length !== 32) throw new Error('La llave de sesión debe tener 32 bytes');

  function cifrar(texto) {
    const iv = crypto.randomBytes(12);
    const cifra = crypto.createCipheriv('aes-256-gcm', llave, iv);
    const datos = Buffer.concat([cifra.update(String(texto), 'utf8'), cifra.final()]);
    return [VERSION, iv.toString('base64url'), cifra.getAuthTag().toString('base64url'), datos.toString('base64url')].join('.');
  }

  /** Devuelve el texto o null si el valor no se puede descifrar (otra llave, alterado, formato). */
  function descifrar(valor) {
    const partes = String(valor ?? '').split('.');
    if (partes.length !== 4 || partes[0] !== VERSION) return null;
    try {
      const [, iv, tag, datos] = partes.map((p, i) => (i === 0 ? p : Buffer.from(p, 'base64url')));
      if (iv.length !== 12 || tag.length !== 16) return null;
      const descifra = crypto.createDecipheriv('aes-256-gcm', llave, iv);
      descifra.setAuthTag(tag);
      return Buffer.concat([descifra.update(datos), descifra.final()]).toString('utf8');
    } catch {
      return null;
    }
  }

  return { cifrar, descifrar };
}

/**
 * Lee la llave del valor de SESION_LLAVE. Devuelve { cifrador, origen } con origen
 * 'configurada' | 'memoria' | 'ausente' | 'invalida'. Nunca registra el valor.
 */
function crearCifradorDesdeConfig(valorLlave, nodeEnv) {
  if (valorLlave) {
    const llave = Buffer.from(String(valorLlave).trim(), 'base64');
    if (llave.length !== 32) return { cifrador: null, origen: 'invalida' };
    return { cifrador: crearCifrador(llave), origen: 'configurada' };
  }
  if (nodeEnv === 'production') return { cifrador: null, origen: 'ausente' };
  return { cifrador: crearCifrador(crypto.randomBytes(32)), origen: 'memoria' };
}

module.exports = { crearCifrador, crearCifradorDesdeConfig };
