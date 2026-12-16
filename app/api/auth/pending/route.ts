import { connection } from "next/server";
import { decryptSecret } from "@/lib/crypto";
import { getStore } from "@/lib/db";
import { PENDING_TTL_MS, readLoginEnv } from "@/lib/facebook-login";
import type { PageOption } from "@/lib/oauth";

/**
 * Pages en attente de choix (noms et comptes Instagram uniquement).
 * Les tokens restent chiffrés côté serveur.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const headers = { "Cache-Control": "no-store" };

  const id = new URL(request.url).searchParams.get("id") ?? "";
  const env = readLoginEnv(process.env);
  if (!env.ok || id === "") {
    return Response.json({ status: "not_found", message: "Choix de Page introuvable." }, { status: 404, headers });
  }

  const store = getStore();
  const pending = store.getPending(id);
  if (!pending) {
    return Response.json({ status: "not_found", message: "Choix de Page introuvable ou déjà utilisé." }, { status: 404, headers });
  }
  if (Date.now() - Date.parse(pending.created_at) > PENDING_TTL_MS) {
    store.deletePending(id);
    return Response.json({ status: "expired", message: "Ce choix a expiré. Recommencez la connexion." }, { status: 410, headers });
  }

  const plain = decryptSecret(pending.pages_enc, env.value.encryptionKey);
  if (plain === null) {
    return Response.json({ status: "not_found", message: "Choix de Page illisible." }, { status: 404, headers });
  }
  const pages = JSON.parse(plain) as PageOption[];

  return Response.json(
    {
      status: "ok",
      pages: pages.map((p) => ({
        id: p.id,
        name: p.name,
        igUsername: p.igUsername,
        hasInstagram: p.igUserId !== null,
      })),
    },
    { headers },
  );
}
