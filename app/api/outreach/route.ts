import type { OutreachSendResponse } from "@/lib/outreach-api";
import { executeAndLog, isSandboxEnv, loadCreator } from "@/lib/outreach-server";
import { validateDmText } from "@/lib/send-dm";
import { normalizeUsername } from "@/lib/username";

function json(body: OutreachSendResponse, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Envoie un DM Instagram si le créateur est éligible (fenêtre de 24 h ou messaging_id).
 * Sinon, la tentative est journalisée comme « blocked » sans aucun appel à Meta.
 * Mode test : statut « simulated ».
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

  const text = validateDmText(record.text);
  if (!text.ok) return json({ status: "invalid_input", message: text.message }, 400);

  const attempt = await executeAndLog(loadCreator(username.username), text.text);
  return json(
    {
      status: "ok",
      sandbox: isSandboxEnv(),
      attempt: {
        channel: attempt.channel,
        status: attempt.status,
        messageId: attempt.messageId,
        errorMessage: attempt.errorMessage,
        createdAt: attempt.createdAt,
      },
    },
    200,
  );
}
