// Estado de sesión del lado del front. Desde H3b (DT-115) el JWT de CAO NO se guarda en el
// navegador: vive en una cookie HttpOnly que pone el backend (POST /auth/sesion) y que JavaScript
// no puede leer. Aquí solo quedan la invalidación (401) y la ruta a retomar después de /auth.

/** Clave donde versiones anteriores guardaban el token. Se borra al cargar la app. */
export const CLAVE_TOKEN_ANTERIOR = 'planogramas.tokenCao';
const CLAVE_RUTA_DESTINO = 'planogramas.rutaDestino';

type Oyente = () => void;
const oyentesInvalidacion = new Set<Oyente>();

function leer(clave: string): string | null {
  try {
    return localStorage.getItem(clave);
  } catch {
    return null;
  }
}

function escribir(clave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(clave);
    else localStorage.setItem(clave, valor);
  } catch {
    // Sin storage disponible (modo privado estricto): la ruta destino solo dura esta carga.
  }
}

export const sesionService = {
  /** Borra el token que dejaron versiones anteriores del front en localStorage (migración H3b). */
  borrarTokenAnterior(): void {
    escribir(CLAVE_TOKEN_ANTERIOR, null);
  },

  /** Avisa a los suscriptores (AuthContext) que la sesión ya no es válida. */
  invalidar(): void {
    oyentesInvalidacion.forEach((oyente) => oyente());
  },

  alInvalidar(oyente: Oyente): () => void {
    oyentesInvalidacion.add(oyente);
    return () => oyentesInvalidacion.delete(oyente);
  },

  /** Ruta a la que el usuario intentaba entrar sin sesión; se retoma después de /auth. */
  recordarRutaDestino(ruta: string): void {
    escribir(CLAVE_RUTA_DESTINO, ruta);
  },

  consumirRutaDestino(): string | null {
    const ruta = leer(CLAVE_RUTA_DESTINO);
    escribir(CLAVE_RUTA_DESTINO, null);
    return ruta;
  },
};
