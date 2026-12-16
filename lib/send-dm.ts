import type { MetaConfig } from "./config";
import { callGraph, type FetchLike } from "./meta";

export const DM_MAX_BYTES = 1000;

/** Messages en français pour les codes d'erreur de messagerie de partenariat. */
export const PARTNERSHIP_ERROR_MESSAGES: Record<number, string> = {
  2207092: "Ce créateur n'est pas inscrit au Creator Marketplace.",
  2207093: "Ce créateur a plus de 250 000 followers : pas de DM de partenariat possible.",
  2207094: "Limite atteinte : 250 créateurs contactés en 24 heures.",
  2207095: "Limite atteinte : 2 messages à ce créateur en 30 jours.",
  2207096: "Ce créateur a été trop sollicité et ne peut pas recevoir de message pour le moment.",
};

export type TextValidation =
  | { ok: true; text: string }
  | { ok: false; message: string };

/** Valide le texte du DM : non vide après trim, au plus 1000 octets UTF-8. */
export function validateDmText(input: unknown): TextValidation {
  if (typeof input !== "string") {
    return { ok: false, message: "Le message est requis." };
  }

  const text = input.trim();
  if (text === "") {
    return { ok: false, message: "Le message ne peut pas être vide." };
  }

  const bytes = new TextEncoder().encode(text).length;
  if (bytes > DM_MAX_BYTES) {
    return {
      ok: false,
      message: `Le message dépasse ${DM_MAX_BYTES} octets UTF-8 (${bytes} octets).`,
    };
  }

  return { ok: true, text };
}

export type SendResult =
  | {
      status: "sent";
      /** Identifiant du message renvoyé par Meta : acceptation, pas réception. */
      messageId: string;
      /** Identifiant du destinataire renvoyé par Meta (peut différer du messaging_id demandé). */
      recipientId: string | null;
      httpStatus: number;
    }
  | {
      status: "send_error";
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
      httpStatus: number | null;
    }
  | { status: "timeout"; message: string };

/**
 * Envoie un DM de partenariat. Aucune relance automatique : en cas de timeout,
 * le message peut être parti, on le signale à l'utilisateur.
 */
export async function sendDm(
  messagingId: string,
  text: string,
  config: MetaConfig,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<SendResult> {
  const outcome = await callGraph(
    config,
    "POST",
    [config.pageId, "messages"],
    {},
    fetchImpl,
    {
      recipient: { id: messagingId },
      message: { text },
      folder: "partnership",
    },
  );

  if (outcome.kind === "error") {
    if (outcome.timedOut || outcome.network) {
      return {
        status: "timeout",
        message:
          "Délai dépassé ou coupure réseau. Le DM a peut-être été envoyé : ne relancez pas automatiquement, vérifiez dans Meta avant de renvoyer.",
      };
    }

    const translated =
      outcome.error_subcode !== null
        ? PARTNERSHIP_ERROR_MESSAGES[outcome.error_subcode]
        : undefined;

    return {
      status: "send_error",
      message: translated ?? outcome.message,
      code: outcome.code,
      error_subcode: outcome.error_subcode,
      fbtrace_id: outcome.fbtrace_id,
      httpStatus: outcome.httpStatus,
    };
  }

  const json = outcome.json as Record<string, unknown>;
  const messageId = typeof json?.message_id === "string" ? json.message_id : null;
  const recipientId = typeof json?.recipient_id === "string" ? json.recipient_id : null;

  if (!messageId) {
    return {
      status: "send_error",
      message:
        "Meta a répondu sans message_id : vérifiez dans votre messagerie avant de réessayer.",
      code: null,
      error_subcode: null,
      fbtrace_id: null,
      httpStatus: outcome.httpStatus,
    };
  }

  return { status: "sent", messageId, recipientId, httpStatus: outcome.httpStatus };
}
/** Code Meta renvoyé quand on répond hors de la fenêtre de 24 h (vérifier la valeur dans la doc Meta). */
export const OUTSIDE_WINDOW_SUBCODE = 2018278;

/**
 * Réponse dans la fenêtre de 24 h suivant un message reçu du créateur.
 * Utilise l'IGSID du créateur (recipient.id), sans dossier partenariat.
 * Même règle : aucune relance automatique en cas de timeout.
 */
export async function sendWindowReply(
  igsid: string,
  text: string,
  config: MetaConfig,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<SendResult> {
  const outcome = await callGraph(config, "POST", [config.pageId, "messages"], {}, fetchImpl, {
    recipient: { id: igsid },
    message: { text },
  });

  if (outcome.kind === "error") {
    if (outcome.timedOut || outcome.network) {
      return {
        status: "timeout",
        message:
          "Délai dépassé ou coupure réseau. Le message a peut-être été envoyé : vérifiez dans Meta avant de renvoyer.",
      };
    }
    return {
      status: "send_error",
      message: outcome.message,
      code: outcome.code,
      error_subcode: outcome.error_subcode,
      fbtrace_id: outcome.fbtrace_id,
      httpStatus: outcome.httpStatus,
    };
  }

  const json = outcome.json as Record<string, unknown>;
  const messageId = typeof json?.message_id === "string" ? json.message_id : null;
  const recipientId = typeof json?.recipient_id === "string" ? json.recipient_id : null;
  if (!messageId) {
    return {
      status: "send_error",
      message: "Meta a répondu sans message_id : vérifiez dans votre messagerie avant de réessayer.",
      code: null,
      error_subcode: null,
      fbtrace_id: null,
      httpStatus: outcome.httpStatus,
    };
  }
  return { status: "sent", messageId, recipientId, httpStatus: outcome.httpStatus };
}
