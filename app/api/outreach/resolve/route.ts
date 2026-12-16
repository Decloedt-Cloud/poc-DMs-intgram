import { resolveOutreachChannel } from "@/lib/outreach";
import type { OutreachResolveResponse } from "@/lib/outreach-api";
import { isSandboxEnv, loadCreator } from "@/lib/outreach-server";
import { normalizeUsername } from "@/lib/username";

function json(body: OutreachResolveResponse, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Indique si un DM peut partir via l'API pour ce créateur, sans rien envoyer.
 * Seules les données serveur comptent (fenêtre 24 h lue en base).
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid_input", message: "Corps de requête invalide : JSON attendu." }, 400);
  }
  const record = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};

  const username = normalizeUsername(record.username);
  if (!username.ok) return json({ status: "invalid_input", message: username.message }, 400);

  const creator = loadCreator(username.username);
  return json(
    {
      status: "ok",
      sandbox: isSandboxEnv(),
      hasInbound: creator.inbound !== null,
      routing: resolveOutreachChannel(creator, new Date()),
    },
    200,
  );
}
