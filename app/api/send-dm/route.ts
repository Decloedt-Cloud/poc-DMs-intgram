import { getStore } from "@/lib/db";
import { fetchMessagingId } from "@/lib/meta";
import { isQuotaReached, QUOTA_MESSAGE, quotaWindowStart } from "@/lib/quota";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { sendDm, validateDmText } from "@/lib/send-dm";
import type { SendDmResponse } from "@/lib/types";
import { normalizeUsername } from "@/lib/username";

function json(body: SendDmResponse, status: number): Response {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });
}

/**
 * Envoie un DM de partenariat. Le messaging_id est toujours recherché côté
 * serveur ; la limite de 2 messages par créateur sur 30 jours est appliquée
 * avant l'envoi, et chaque tentative est enregistrée dans l'historique.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(
      { status: "invalid_input", message: "Corps de requête invalide : JSON attendu." },
      400,
    );
  }

  const record =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : {};

  const username = normalizeUsername(record.username);
  if (!username.ok) {
    return json({ status: "invalid_input", message: username.message }, 400);
  }

  const text = validateDmText(record.text);
  if (!text.ok) {
    return json({ status: "invalid_input", message: text.message }, 400);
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
  const config = configResult.config;
  const store = getStore();

  if (isQuotaReached(store.countRecentSends(username.username, quotaWindowStart(new Date())))) {
    return json({ status: "quota_reached", message: QUOTA_MESSAGE }, 429);
  }

  const lookup = await fetchMessagingId(username.username, config);
  if (lookup.status === "meta_error") {
    return json(
      {
        status: "meta_error",
        message: lookup.message,
        code: lookup.code,
        error_subcode: lookup.error_subcode,
        fbtrace_id: lookup.fbtrace_id,
      },
      502,
    );
  }
  if (lookup.status === "not_available") {
    return json(
      {
        status: "not_available",
        message:
          "Meta ne fournit pas de messaging_id pour ce compte : impossible d'envoyer le DM.",
      },
      422,
    );
  }

  const now = new Date().toISOString();
  const result = await sendDm(lookup.messagingId, text.text, config);
  const requestedMessagingId = lookup.messagingId;

  switch (result.status) {
    case "sent": {
      const historyId = store.insertDmHistory({
        createdAt: now,
        username: username.username,
        text: text.text,
        status: "sent",
        messageId: result.messageId,
        sentAt: now,
        errorMessage: null,
        httpStatus: result.httpStatus,
        recipientId: result.recipientId,
        requestedMessagingId,
        graphVersion: config.graphVersion,
      });
      return json(
        {
          status: "sent",
          username: lookup.username,
          messageId: result.messageId,
          historyId,
          httpStatus: result.httpStatus,
          // Information seulement : un identifiant différent n'est pas une erreur.
          recipientIdDiffers:
            result.recipientId !== null && result.recipientId !== requestedMessagingId,
          deliveryStatus: "unconfirmed",
        },
        200,
      );
    }

    case "timeout":
      store.insertDmHistory({
        createdAt: now,
        username: username.username,
        text: text.text,
        status: "uncertain",
        messageId: null,
        sentAt: null,
        errorMessage: result.message,
        httpStatus: null,
        requestedMessagingId,
        graphVersion: config.graphVersion,
      });
      return json({ status: "timeout", message: result.message }, 504);

    case "send_error":
      store.insertDmHistory({
        createdAt: now,
        username: username.username,
        text: text.text,
        status: "failed",
        messageId: null,
        sentAt: null,
        errorMessage: result.message,
        httpStatus: result.httpStatus,
        requestedMessagingId,
        graphVersion: config.graphVersion,
      });
      return json(
        {
          status: "send_error",
          message: result.message,
          code: result.code,
          error_subcode: result.error_subcode,
          fbtrace_id: result.fbtrace_id,
        },
        502,
      );
  }
}