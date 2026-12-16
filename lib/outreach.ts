// Moteur de décision des DMs Instagram : deux cas seulement.
//  - meta_api_24h_or_id : envoi via l'API officielle (fenêtre de 24 h ouverte par un message reçu, ou messaging_id).
//  - waiting_inbound_ig_me : pas d'envoi à froid possible ; le créateur doit d'abord écrire via ig.me.
// Pur : aucun accès réseau ni base. Les signaux sont fournis par l'appelant, lus côté serveur.

export const WAYO_IG_LINK = "https://ig.me/m/wayo.ads";
export const INBOUND_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Donnée d'un créateur telle que le moteur la voit. */
export type Creator = {
  username: string;
  /** messaging_id renvoyé par Creator Marketplace, sinon null. */
  messagingId: string | null;
  /** IGSID et date du dernier message reçu par @wayo.ads (fenêtre 24 h). */
  inbound: { igsid: string; receivedAt: string } | null;
};

/** Canal d'envoi : seul l'API Instagram envoie des DMs. */
export type OutreachChannel = "instagram_api";

export type Routing =
  | {
      kind: "automatic";
      route: "meta_api_24h_or_id";
      reason: "window_24h" | "messaging_id";
    }
  | {
      kind: "blocked";
      route: "waiting_inbound_ig_me";
      igLink: typeof WAYO_IG_LINK;
      /** Explication en français, pour les logs et les tests. L'interface affiche ses propres textes. */
      explanation: string;
    };

/** Vrai si le créateur a écrit à @wayo.ads il y a moins de 24 h. */
export function isWindowOpen(creator: Creator, now: Date): boolean {
  if (!creator.inbound) return false;
  const received = Date.parse(creator.inbound.receivedAt);
  if (Number.isNaN(received)) return false;
  const age = now.getTime() - received;
  return age >= 0 && age < INBOUND_WINDOW_MS;
}

/**
 * Ordre de décision :
 * 1. fenêtre 24 h ouverte (message reçu) -> envoi API ;
 * 2. messaging_id présent -> envoi API ;
 * 3. sinon -> attente du premier message du créateur via ig.me (pas d'envoi à froid).
 */
export function resolveOutreachChannel(creator: Creator, now: Date = new Date()): Routing {
  if (isWindowOpen(creator, now)) {
    return { kind: "automatic", route: "meta_api_24h_or_id", reason: "window_24h" };
  }
  if (creator.messagingId) {
    return { kind: "automatic", route: "meta_api_24h_or_id", reason: "messaging_id" };
  }
  return {
    kind: "blocked",
    route: "waiting_inbound_ig_me",
    igLink: WAYO_IG_LINK,
    explanation:
      "Meta n'autorise pas de premier DM à froid : ce créateur doit d'abord écrire à @wayo.ads via le lien ig.me. Une fois son message reçu, l'envoi automatique est possible pendant 24 h.",
  };
}
