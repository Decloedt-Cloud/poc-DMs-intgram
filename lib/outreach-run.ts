import { resolveOutreachChannel, type Creator, type Routing } from "./outreach";

/** Statuts de suivi d'une tentative d'envoi DM Instagram. */
export const OUTREACH_STATUSES = [
  "ready",
  "accepted",
  "confirmed",
  "failed",
  "uncertain",
  "waiting_interaction",
  "blocked",
  "simulated",
] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export type InstagramOutcome =
  | { status: "sent"; messageId: string }
  | { status: "outside_window"; message: string }
  | { status: "timeout"; message: string }
  | { status: "error"; message: string; code: number | null };

export type OutreachDeps = {
  /** Mode test (META_SANDBOX=true) : aucun appel externe. */
  sandbox: boolean;
  sendInstagram: (creator: Creator, text: string) => Promise<InstagramOutcome>;
  now?: () => Date;
};

export type OutreachAttempt = {
  createdAt: string;
  username: string;
  /** « instagram_api » si un envoi a été tenté ou simulé, « none » si bloqué. */
  channel: "instagram_api" | "none";
  routing: Routing;
  status: OutreachStatus;
  text: string;
  messageId: string | null;
  errorMessage: string | null;
  sandbox: boolean;
};

/**
 * Exécute l'envoi selon le routage :
 * - en attente du premier message du créateur -> aucun appel, statut « blocked » ;
 * - mode test -> aucun appel, statut « simulated » ;
 * - sinon l'appel à l'API Instagram, avec un statut réaliste. « Réception confirmée » n'est
 *   jamais automatique : elle reste une confirmation humaine.
 */
export async function runOutreach(creator: Creator, text: string, deps: OutreachDeps): Promise<OutreachAttempt> {
  const now = deps.now ? deps.now() : new Date();
  const routing = resolveOutreachChannel(creator, now);
  const base = { createdAt: now.toISOString(), username: creator.username, routing, text, sandbox: deps.sandbox };

  if (routing.kind === "blocked") {
    return { ...base, channel: "none", status: "blocked", messageId: null, errorMessage: routing.explanation };
  }

  if (deps.sandbox) {
    return {
      ...base,
      channel: "instagram_api",
      status: "simulated",
      messageId: null,
      errorMessage: "Mode test : simulation uniquement, aucun DM réel n'a été envoyé.",
    };
  }

  const outcome = await deps.sendInstagram(creator, text);
  switch (outcome.status) {
    case "sent":
      return { ...base, channel: "instagram_api", status: "accepted", messageId: outcome.messageId, errorMessage: null };
    case "outside_window":
      return { ...base, channel: "instagram_api", status: "waiting_interaction", messageId: null, errorMessage: outcome.message };
    case "timeout":
      return { ...base, channel: "instagram_api", status: "uncertain", messageId: null, errorMessage: outcome.message };
    case "error":
      return { ...base, channel: "instagram_api", status: "failed", messageId: null, errorMessage: outcome.message };
  }
}
