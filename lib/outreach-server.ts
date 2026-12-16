import { getStore } from "./db";
import type { Creator } from "./outreach";
import { isQuotaReached, QUOTA_MESSAGE, quotaWindowStart } from "./quota";
import { runOutreach, type InstagramOutcome, type OutreachAttempt } from "./outreach-run";
import { configErrorMessage, loadConfigFromStore } from "./route-config";
import { OUTSIDE_WINDOW_SUBCODE, sendWindowReply } from "./send-dm";

/** Mode test (META_SANDBOX=true) : même parsing que lib/config.ts. */
export function isSandboxEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.META_SANDBOX ?? "").trim().toLowerCase() === "true";
}

/**
 * Construit le créateur à partir des données serveur uniquement : la fenêtre de 24 h
 * est lue en base (alimentée par le webhook), jamais fournie par le navigateur.
 */
export function loadCreator(username: string): Creator {
  const inbound = getStore().getInbound(username);
  return {
    username,
    // Ce flux n'a pas de messaging_id (le créateur n'est pas dans la liste renvoyée par Meta).
    messagingId: null,
    inbound: inbound ? { igsid: inbound.igsid, receivedAt: inbound.receivedAt } : null,
  };
}

async function sendInstagramInWindow(creator: Creator, text: string): Promise<InstagramOutcome> {
  if (!creator.inbound) {
    return { status: "outside_window", message: "Aucun message reçu de ce créateur : la fenêtre de 24 h n'est pas ouverte." };
  }
  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    return { status: "error", message: configErrorMessage(configResult.missing), code: null };
  }
  const store = getStore();
  if (isQuotaReached(store.countRecentSends(creator.username, quotaWindowStart(new Date())))) {
    return { status: "error", message: QUOTA_MESSAGE, code: null };
  }

  const result = await sendWindowReply(creator.inbound.igsid, text, configResult.config);
  switch (result.status) {
    case "sent":
      return { status: "sent", messageId: result.messageId };
    case "timeout":
      return { status: "timeout", message: result.message };
    case "send_error":
      if (result.code === 10 && result.error_subcode === OUTSIDE_WINDOW_SUBCODE) {
        return {
          status: "outside_window",
          message: "La fenêtre de 24 h est fermée : le créateur doit vous écrire à nouveau avant une réponse.",
        };
      }
      return { status: "error", message: result.message, code: result.code };
  }
}

/** Exécute l'envoi DM puis journalise la tentative (sans token, sans secret, sans fuite de texte inutile). */
export async function executeAndLog(creator: Creator, text: string): Promise<OutreachAttempt> {
  const sandbox = isSandboxEnv();
  const attempt = await runOutreach(creator, text, { sandbox, sendInstagram: sendInstagramInWindow });

  getStore().insertOutreachAttempt({
    createdAt: attempt.createdAt,
    username: attempt.username,
    channel: attempt.channel,
    status: attempt.status,
    text: attempt.text,
    messageId: attempt.messageId,
    errorMessage: attempt.errorMessage,
    sandbox: attempt.sandbox,
  });
  console.info(`[outreach] ${attempt.username} statut=${attempt.status} sandbox=${attempt.sandbox}`);
  return attempt;
}
