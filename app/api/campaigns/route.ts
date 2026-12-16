import { randomUUID } from "node:crypto";
import { findTooLongRendering, renderMessage, validateCampaignInput } from "@/lib/campaign";
import { listTesterCreators } from "@/lib/creators";
import { getStore } from "@/lib/db";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { isQuotaReached, QUOTA_MESSAGE, quotaWindowStart } from "@/lib/quota";

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * Crée une campagne : les messaging_id sont revérifiés côté serveur à partir
 * de la liste officielle. Les invitations sont créées "queued" ; le worker
 * envoie ensuite en arrière-plan.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid_input", message: "Corps de requête invalide : JSON attendu." }, 400);
  }

  const input = validateCampaignInput(body);
  if (!input.ok) {
    return json({ status: "invalid_input", message: input.message }, 400);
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

  const listed = await listTesterCreators(configResult.config);
  if (!listed.ok) {
    return json(
      {
        status: "meta_error",
        message: listed.message,
        code: listed.code,
        error_subcode: listed.error_subcode,
        fbtrace_id: listed.fbtrace_id,
      },
      502,
    );
  }

  const byUsername = new Map(listed.creators.map((c) => [c.username, c.messagingId]));
  const unknown = input.usernames.filter((u) => !byUsername.has(u));
  if (unknown.length > 0) {
    return json(
      {
        status: "invalid_input",
        message: `Ces créateurs ne sont pas (ou plus) dans la liste des testeurs : ${unknown.join(", ")}.`,
      },
      422,
    );
  }

  const since = quotaWindowStart(new Date());
  const overQuota = input.usernames.filter((u) =>
    isQuotaReached(getStore().countRecentSends(u, since)),
  );
  if (overQuota.length > 0) {
    return json(
      {
        status: "quota_reached",
        message: `${QUOTA_MESSAGE} Créateurs concernés : ${overQuota.join(", ")}.`,
      },
      422,
    );
  }

  const tooLong = findTooLongRendering(input.template, input.usernames);
  if (tooLong) {
    return json(
      {
        status: "invalid_input",
        message: `Après remplacement de {{username}}, le message pour @${tooLong.username} fait ${tooLong.bytes} octets (maximum 1000).`,
      },
      400,
    );
  }

  const campaignId = randomUUID();
  const now = new Date().toISOString();
  const inserted = getStore().createCampaign(
    campaignId,
    input.template,
    now,
    input.usernames.map((username) => ({
      username,
      messagingId: byUsername.get(username)!,
      text: renderMessage(input.template, username),
    })),
  );

  return json({ status: "created", campaignId, queued: inserted }, 202);
}
