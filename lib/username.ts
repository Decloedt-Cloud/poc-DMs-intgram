export const USERNAME_PATTERN = /^[a-z0-9._]{1,30}$/;

export type UsernameResult =
  | { ok: true; username: string }
  | { ok: false; message: string };

const INVALID_MESSAGE =
  "Nom d'utilisateur Instagram invalide. Utilisez 1 à 30 caractères : lettres, chiffres, point ou underscore.";

/**
 * Extrait le nom brut depuis une saisie : "nom", "@nom" ou une URL instagram.com/nom.
 * Retourne null si une URL Instagram est mal formée.
 */
function extractCandidate(raw: string): string | null {
  const trimmed = raw.trim();

  if (/instagram\.com/i.test(trimmed)) {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    let url: URL;
    try {
      url = new URL(withScheme);
    } catch {
      return null;
    }

    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (host !== "instagram.com" && host !== "m.instagram.com") {
      return null;
    }

    const firstSegment = url.pathname.split("/").filter(Boolean)[0];
    return firstSegment ?? null;
  }

  return trimmed.replace(/^@+/, "");
}

/**
 * Normalise une saisie utilisateur en username Instagram valide (minuscules).
 */
export function normalizeUsername(input: unknown): UsernameResult {
  if (typeof input !== "string") {
    return { ok: false, message: INVALID_MESSAGE };
  }

  const candidate = extractCandidate(input);
  if (candidate === null) {
    return { ok: false, message: INVALID_MESSAGE };
  }

  const username = candidate.toLowerCase();
  if (!USERNAME_PATTERN.test(username)) {
    return { ok: false, message: INVALID_MESSAGE };
  }

  return { ok: true, username };
}
