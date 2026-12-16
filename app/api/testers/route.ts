import { connection } from "next/server";
import { listTesterCreators } from "@/lib/creators";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";

/**
 * Liste des créateurs testeurs ayant un messaging_id.
 * Renvoie uniquement les usernames : aucun messaging_id n'est exposé.
 */
export async function GET(): Promise<Response> {
  await connection();

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    return Response.json(
      {
        status: "config_error",
        missing: configResult.missing,
        message: configErrorMessage(configResult.missing),
      },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const result = await listTesterCreators(configResult.config);
  if (!result.ok) {
    return Response.json(
      {
        status: "meta_error",
        message: result.message,
        code: result.code,
        error_subcode: result.error_subcode,
        fbtrace_id: result.fbtrace_id,
      },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }

  return Response.json(
    {
      status: "ok",
      sandbox: configResult.config.sandbox,
      creators: result.creators.map((c) => ({ username: c.username })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
