import { connection } from "next/server";
import { listConversations } from "@/lib/messages";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { unavailableFromMeta, SANDBOX_UNAVAILABLE } from "@/lib/messages-availability";

/**
 * Conversations de partenariat. En mode test (META_SANDBOX=true), Meta refuse
 * ces appels : on ne les tente pas et on l'indique clairement.
 */
export async function GET(): Promise<Response> {
  await connection();
  const headers = { "Cache-Control": "no-store" };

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

  const result = await listConversations(configResult.config);
  if (!result.ok) {
    return Response.json({ status: "unavailable", ...unavailableFromMeta(result) }, { headers });
  }

  return Response.json({ status: "ok", conversations: result.value }, { headers });
}
