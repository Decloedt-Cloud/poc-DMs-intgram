import { getStore } from "@/lib/db";
import { loadConfigFromStore } from "@/lib/route-config";
import { parseInboundEvents, resolveUsername, verifyChallenge, verifySignature } from "@/lib/webhook";

/**
 * Vérification d'abonnement Meta : renvoie hub.challenge si le jeton correspond.
 * Le jeton vient de META_WEBHOOK_VERIFY_TOKEN, jamais d'une valeur par défaut.
 */
export async function GET(request: Request): Promise<Response> {
  const challenge = verifyChallenge(new URL(request.url).searchParams, process.env.META_WEBHOOK_VERIFY_TOKEN);
  if (challenge === null) return new Response("Forbidden", { status: 403 });
  return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * Événements entrants : signature HMAC vérifiée sur le corps brut, puis enregistrement
 * du dernier message reçu par username (fenêtre de 24 h). Le texte du message n'est pas stocké.
 */
export async function POST(request: Request): Promise<Response> {
  const raw = await request.text();

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    // 500 : Meta renverra l'événement plus tard, au lieu de le perdre.
    return new Response("Configuration indisponible", { status: 500 });
  }
  const config = configResult.config;

  if (!verifySignature(raw, request.headers.get("x-hub-signature-256"), config.appSecret)) {
    return new Response("Forbidden", { status: 403 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad Request", { status: 400 });
  }

  const store = getStore();
  for (const event of parseInboundEvents(payload)) {
    const username = await resolveUsername(event.igsid, config);
    if (!username) {
      console.warn("[webhook] message entrant ignoré : username non résolu");
      continue;
    }
    store.recordInbound(username, event.igsid, event.receivedAt);
    console.info(`[webhook] message entrant enregistré pour ${username} (fenêtre 24 h)`);
  }

  return new Response("EVENT_RECEIVED", { status: 200 });
}
