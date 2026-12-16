import { getStore } from "@/lib/db";

/** Supprime le token enregistré (et les pages en attente). */
export async function POST(): Promise<Response> {
  getStore().deleteConnection();
  return Response.json(
    { status: "disconnected" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
