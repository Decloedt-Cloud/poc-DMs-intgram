import { encryptSecret, decryptSecret } from "@/lib/crypto";
import { getStore } from "@/lib/db";
import { PENDING_TTL_MS, readLoginEnv } from "@/lib/facebook-login";
import type { PageOption } from "@/lib/oauth";

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

/**
 * L'utilisateur choisit une Page parmi celles proposées. Le token de cette
 * Page est chiffré et devient le compte connecté ; la liste en attente est supprimée.
 */
export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ status: "invalid_input", message: "JSON attendu." }, 400);
  }
  const record = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const pendingId = typeof record.pendingId === "string" ? record.pendingId : "";
  const pageId = typeof record.pageId === "string" ? record.pageId : "";
  if (!pendingId || !pageId) {
    return json({ status: "invalid_input", message: "Choisissez une Page." }, 400);
  }

  const env = readLoginEnv(process.env);
  if (!env.ok) {
    return json({ status: "config_error", missing: env.missing, message: "Configuration incomplète." }, 500);
  }

  const store = getStore();
  const pending = store.getPending(pendingId);
  if (!pending) {
    return json({ status: "not_found", message: "Choix de Page introuvable ou déjà utilisé." }, 404);
  }
  if (Date.now() - Date.parse(pending.created_at) > PENDING_TTL_MS) {
    store.deletePending(pendingId);
    return json({ status: "expired", message: "Ce choix a expiré. Recommencez la connexion." }, 410);
  }

  const plain = decryptSecret(pending.pages_enc, env.value.encryptionKey);
  const pages = plain ? (JSON.parse(plain) as PageOption[]) : [];
  const page = pages.find((p) => p.id === pageId);
  if (!page) {
    return json({ status: "not_found", message: "Cette Page ne fait pas partie de votre sélection." }, 404);
  }
  if (!page.igUserId) {
    return json(
      { status: "no_instagram", message: "Cette Page n'a pas de compte Instagram professionnel lié." },
      422,
    );
  }

  const now = new Date().toISOString();
  store.saveConnection(
    {
      pageId: page.id,
      pageName: page.name,
      igUserId: page.igUserId,
      igUsername: page.igUsername,
      tokenEnc: encryptSecret(page.accessToken, env.value.encryptionKey),
    },
    now,
  );
  store.deletePending(pendingId);

  return json({ status: "connected", pageName: page.name, igUsername: page.igUsername }, 200);
}
