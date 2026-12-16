import { connection } from "next/server";
import { getStore } from "@/lib/db";

/** Historique des envois enregistré dans SQLite (unitaires et campagnes). */
export async function GET(): Promise<Response> {
  await connection();
  return Response.json(
    { status: "ok", items: getStore().listHistory(100) },
    { headers: { "Cache-Control": "no-store" } },
  );
}
