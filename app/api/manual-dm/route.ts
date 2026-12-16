import { getStore } from "@/lib/db";
import { MANUAL_OUTCOMES, validateManualMessage, type ManualOutcome } from "@/lib/manual-dm";
import { normalizeUsername } from "@/lib/username";

type ManualResponse =
  | { status: "recorded"; id: number; outcome: ManualOutcome }
  | { status: "invalid_input"; message: string };

function json(body: ManualResponse, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Enregistre la réponse de l'opérateur après un DM préparé. Cette route
 * n'appelle jamais Meta : elle ne fait que consigner ce qui a été fait à la main.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid_input", message: "JSON attendu." }, 400);
  }

  const record = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;

  const username = normalizeUsername(record.username);
  if (!username.ok) {
    return json({ status: "invalid_input", message: username.message }, 400);
  }

  if (typeof record.text !== "string") {
    return json({ status: "invalid_input", message: "Le message est requis." }, 400);
  }
  const text = validateManualMessage(record.text);
  if (!text.ok) {
    return json({ status: "invalid_input", message: text.message }, 400);
  }

  const outcome = record.outcome;
  if (typeof outcome !== "string" || !(MANUAL_OUTCOMES as readonly string[]).includes(outcome)) {
    return json({ status: "invalid_input", message: "Réponse attendue : sent, not_sent ou unreachable." }, 400);
  }

  const id = getStore().insertManualDm({
    createdAt: new Date().toISOString(),
    username: username.username,
    text: record.text,
    outcome: outcome as ManualOutcome,
  });

  return json({ status: "recorded", id, outcome: outcome as ManualOutcome }, 200);
}