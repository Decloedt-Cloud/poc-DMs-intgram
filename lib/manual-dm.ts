// Logique du « DM préparé » : pure (sans Node), utilisable côté navigateur et serveur.
import { byteLength, renderMessage } from "./campaign";

/** Même limite que l'envoi par API : 1000 octets UTF-8. */
export const MANUAL_MAX_BYTES = 1000;

export const MANUAL_OUTCOMES = ["sent", "not_sent", "unreachable"] as const;
export type ManualOutcome = (typeof MANUAL_OUTCOMES)[number];

/** Remplace {{username}} par le nom du compte (sans @). */
export function buildManualMessage(template: string, username: string): string {
  return renderMessage(template, username);
}

export type ManualValidation = { ok: true } | { ok: false; message: string };

/** Message final : non vide et au plus 1000 octets UTF-8. */
export function validateManualMessage(text: string): ManualValidation {
  if (text.trim() === "") {
    return { ok: false, message: "Le message ne peut pas être vide." };
  }
  const bytes = byteLength(text);
  if (bytes > MANUAL_MAX_BYTES) {
    return { ok: false, message: `Le message dépasse ${MANUAL_MAX_BYTES} octets (${bytes} octets).` };
  }
  return { ok: true };
}

/**
 * Vrai si le message ne contient que la salutation (« Bonjour @compte, » sans rien d'autre).
 * Sert à désactiver le bouton de copie : un DM qui ne dit rien n'a pas de sens.
 */
export function isGreetingOnly(text: string, username: string): boolean {
  const body = text
    .split(username)
    .join(" ")
    .replace(/\{\{username\}\}/g, " ")
    .replace(/\b(bonjour|bonsoir|salut|hello|hi|hey)\b/gi, " ")
    .replace(/[\s@.,;:!?¡¿…\-–—_'"«»()]+/g, "");
  return body === "";
}

/** Détection grossière mobile / ordinateur à partir du navigateur. */
export function isMobileUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent);
}

/** Page à ouvrir pour écrire au compte : ig.me sur mobile, instagram.com sur ordinateur. */
export function instagramOpenUrl(username: string, mobile: boolean): string {
  const safe = encodeURIComponent(username);
  return mobile ? `https://ig.me/m/${safe}` : `https://www.instagram.com/${safe}/`;
}
