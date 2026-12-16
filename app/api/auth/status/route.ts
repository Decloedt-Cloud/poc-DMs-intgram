import { connection } from "next/server";
import { getStore } from "@/lib/db";

/** Compte connecté (nom et identifiant Instagram). Aucun token n'est renvoyé. */
export async function GET(): Promise<Response> {
  await connection();

  const row = getStore().getConnection();
  return Response.json(
    {
      status: "ok",
      sandbox: (process.env.META_SANDBOX ?? "").trim().toLowerCase() === "true",
      connected: row !== undefined,
      pageName: row?.page_name ?? null,
      igUsername: row?.ig_username ?? null,
      connectedAt: row?.created_at ?? null,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
