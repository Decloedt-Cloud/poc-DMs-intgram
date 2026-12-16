// Webhook Meta (messagerie Instagram) : vérification, signature et extraction des messages entrants.
// Un message reçu de @wayo.ads ouvre la fenêtre de 24 h pour répondre via l'API.
import { createHmac, timingSafeEqual } from "crypto";
import type { MetaConfig } from "./config";
import { callGraph, type FetchLike } from "./meta";
import { normalizeUsername } from "./username";

/** Compare deux chaînes sans fuite de timing. */
function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

/**
 * Vérifie X-Hub-Signature-256 : HMAC-SHA256 du corps brut avec le secret de l'application.
 * Sans en-tête valide, la requête est refusée.
 */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=") || appSecret === "") return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return safeEqual(expected, header.slice("sha256=".length));
}

/**
 * Réponse à la vérification d'abonnement (GET) : hub.mode = subscribe et hub.verify_token
 * égal au jeton configuré. Renvoie le challenge à répéter, ou null.
 */
export function verifyChallenge(params: URLSearchParams, verifyToken: string | undefined): string | null {
  if (!verifyToken) return null;
  if (params.get("hub.mode") !== "subscribe") return null;
  const token = params.get("hub.verify_token") ?? "";
  if (!safeEqual(token, verifyToken)) return null;
  return params.get("hub.challenge") ?? null;
}

export type InboundEvent = { igsid: string; receivedAt: string };

/**
 * Extrait les messages entrants d'un événement. Ignore les échos (messages envoyés par le compte),
 * les accusés de lecture et les événements sans message ou sans horodatage valide.
 */
export function parseInboundEvents(payload: unknown): InboundEvent[] {
  if (typeof payload !== "object" || payload === null) return [];
  const entries = (payload as { entry?: unknown }).entry;
  if (!Array.isArray(entries)) return [];

  const events: InboundEvent[] = [];
  for (const entry of entries) {
    const messaging = (entry as { messaging?: unknown })?.messaging;
    if (!Array.isArray(messaging)) continue;
    for (const event of messaging) {
      const ev = event as {
        sender?: { id?: unknown };
        timestamp?: unknown;
        message?: { is_echo?: unknown } | null;
      };
      const igsid = typeof ev.sender?.id === "string" ? ev.sender.id : null;
      if (!igsid || !ev.message || ev.message.is_echo === true) continue;
      if (typeof ev.timestamp !== "number" || !Number.isFinite(ev.timestamp)) continue;
      events.push({ igsid, receivedAt: new Date(ev.timestamp).toISOString() });
    }
  }
  return events;
}

/**
 * Résout le nom d'utilisateur d'un IGSID via le profil Graph (jeton de la page connectée).
 * Renvoie null si Meta refuse ou ne renvoie pas un username valide.
 */
export async function resolveUsername(igsid: string, config: MetaConfig, fetchImpl?: FetchLike): Promise<string | null> {
  const outcome = await callGraph(config, "GET", [igsid], { fields: "username" }, fetchImpl ?? ((i, init) => fetch(i, init)));
  if (outcome.kind === "error") return null;
  const json = outcome.json as { username?: unknown };
  const username = normalizeUsername(json?.username);
  return username.ok ? username.username : null;
}
