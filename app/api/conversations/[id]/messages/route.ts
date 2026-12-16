import { connection } from "next/server";
import { listConversationMessages } from "@/lib/messages";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { unavailableFromMeta, SANDBOX_UNAVAILABLE } from "@/lib/messages-availability";

const ID_PATTERN = /^[A-Za-z0-9_.-]{1,200}$/;

/** Messages d'une conversation (mêmes règles de disponibilité que la liste). */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  await connection();
  const headers = { "Cache-Control": "no-store" };
  const { id } = await context.params;

  if (!ID_PATTERN.test(id)) {
    return Response.json({ status: "invalid_input", message: "Identifiant de conversation invalide." }, { status: 400, headers });
  }

  if ((process.env.META_SANDBOX ?? "").trim().toLowerCase() === "true") {
    return Response.json({ status: "unavailable", ...SANDBOX_UNAVAILABLE }, { headers });
  }

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    return Response.json(
      { status: "config_error", missing: configResult.missing, message: configErrorMessage(configResult.missing) },
      { status: 500, headers },
    );
  }

  const result = await listConversationMessages(configResult.config, id);
  if (!result.ok) {
    return Response.json({ status: "unavailable", ...unavailableFromMeta(result) }, { headers });
  }

  return Response.json({ status: "ok", messages: result.value }, { headers });
}
