import { connection } from "next/server";
import { getStore } from "@/lib/db";
import { resolveProfile, type ProfileLookup } from "@/lib/discovery";
import { configErrorMessage, loadConfigFromStore } from "@/lib/route-config";
import { validateSearchUsername } from "@/lib/search-policy";
import type { ProfileResponse } from "@/lib/types";

/** Profil trouvé : 24 h. Compte introuvable ou erreur de permission : 10 min. */
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const MISSING_TTL_MS = 10 * 60 * 1000;

function json(body: ProfileResponse, status: number): Response {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

function toResponse(lookup: ProfileLookup, cached: boolean): ProfileResponse {
  return {
    status: "ok",
    username: lookup.username,
    profileStatus: lookup.profileStatus,
    profile: lookup.profile,
    permission: lookup.permission,
    dmAvailable: lookup.dmAvailable,
    rateLimited: lookup.rateLimited,
    cached,
  };
}

/**
 * Profil professionnel d'un compte (API officielle Business Discovery).
 * Le username est validé avant tout appel. Les limites Meta ne sont jamais
 * mises en cache. Aucun token ni secret ne figure dans la réponse.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();

  const username = validateSearchUsername(new URL(request.url).searchParams.get("username") ?? "");
  if (username === null) {
    return json(
      { status: "invalid_input", message: "Nom d'utilisateur Instagram invalide." },
      400,
    );
  }

  const configResult = loadConfigFromStore();
  if (!configResult.ok) {
    return json(
      { status: "config_error", missing: configResult.missing, message: configErrorMessage(configResult.missing) },
      500,
    );
  }

  const store = getStore();
  const nowMs = Date.now();
  const cached = store.getDiscoveryCache(username, new Date(nowMs).toISOString());
  if (cached) {
    return json(toResponse(JSON.parse(cached.payload) as ProfileLookup, true), 200);
  }

  const lookup = await resolveProfile(username, configResult.config);
  if (!lookup.rateLimited && lookup.profileStatus !== "error") {
    const ttl = lookup.profile ? FOUND_TTL_MS : MISSING_TTL_MS;
    store.saveDiscoveryCache({
      username,
      payload: JSON.stringify(lookup),
      profileStatus: lookup.profileStatus,
      fetchedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(nowMs + ttl).toISOString(),
    });
  }

  return json(toResponse(lookup, false), 200);
}
