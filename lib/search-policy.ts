// Règles de la recherche avec suggestions. Pures : utilisables côté client et serveur.

/** Nom d'utilisateur accepté dans une requête Meta. */
export const SEARCH_USERNAME_PATTERN = /^[a-z0-9._]{1,30}$/;

/** Délai sans frappe avant la vérification du username exact. */
export const VERIFY_DELAY_MS = 600;
/** Longueur minimale pour les suggestions locales. */
export const SUGGEST_MIN_CHARS = 2;
/** Longueur minimale pour vérifier un username exact auprès de Meta. */
export const VERIFY_MIN_CHARS = 3;
/** Pause de la vérification après une limite Meta. */
export const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;

/** Normalise une saisie et renvoie le username s'il est valide, sinon null. */
export function validateSearchUsername(raw: string): string | null {
  const candidate = raw.trim().replace(/^@/, "").toLowerCase();
  return SEARCH_USERNAME_PATTERN.test(candidate) ? candidate : null;
}

/**
 * Index actif après une touche de navigation dans la liste (-1 = aucun).
 * Les flèches bouclent ; Échap et Entrée ne déplacent pas le curseur.
 */
export function nextActiveIndex(current: number, count: number, key: string): number {
  if (count <= 0) return -1;
  if (key === "ArrowDown") return current < 0 ? 0 : (current + 1) % count;
  if (key === "ArrowUp") return current <= 0 ? count - 1 : current - 1;
  return current;
}

/**
 * Séquence les requêtes : chaque nouvelle requête annule la précédente.
 * Une réponse périmée ne doit jamais remplacer le résultat courant.
 */
export class LatestRequest {
  private controller: AbortController | null = null;

  /** Démarre une nouvelle requête et annule la précédente. */
  begin(): AbortSignal {
    this.controller?.abort();
    this.controller = new AbortController();
    return this.controller.signal;
  }

  /** Vrai si cette requête est toujours la dernière et n'a pas été annulée. */
  isCurrent(signal: AbortSignal): boolean {
    return this.controller !== null && this.controller.signal === signal && !signal.aborted;
  }

  /** Annule la requête en cours (ex. champ vidé, composant démonté). */
  cancel(): void {
    this.controller?.abort();
    this.controller = null;
  }
}

/** Vrai si la vérification est encore suspendue après une limite Meta. */
export function isSuspended(suspendedUntil: number | null, now: number): boolean {
  return suspendedUntil !== null && now < suspendedUntil;
}
