import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { fetchMessagingId } from "@/lib/meta";
import { normalizeUsername } from "@/lib/username";
import type { MessagingIdResponse } from "@/lib/types";

function json(body: MessagingIdResponse, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(
      {
        status: "invalid_username",
        message: "Corps de requête invalide : JSON attendu.",
      },
      400,
    );
  }

  const rawUsername =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>).username
      : undefined;

  const normalized = normalizeUsername(rawUsername);
  if (!normalized.ok) {
    return json({ status: "invalid_username", message: normalized.message }, 400);
  }

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    return json(
      {
        status: "config_error",
        missing: configResult.missing,
        message: configErrorMessage(configResult.missing),
      },
      500,
    );
  }

  const result = await fetchMessagingId(normalized.username, configResult.config);

  switch (result.status) {
    case "found":
      return json(
        {
          status: "found",
          username: result.username,
          messagingId: result.messagingId,
          sandbox: configResult.config.sandbox,
        },
        200,
      );
    case "not_available":
      return json(
        {
          status: "not_available",
          username: normalized.username,
          message:
            "Meta ne fournit pas de messaging_id pour ce compte. Causes possibles : créateur non inscrit au Creator Marketplace, plus de 250 000 followers, messages de partenariat refusés, ou compte non testeur si l'app n'est pas encore validée.",
          ...(result.availableUsernames !== undefined ? { availableUsernames: result.availableUsernames } : {}),
        },
        200,
      );
    case "meta_error":
      return json(
        {
          status: "meta_error",
          message: result.message,
          code: result.code,
          error_subcode: result.error_subcode,
          fbtrace_id: result.fbtrace_id,
        },
        502,
      );
  }
}
