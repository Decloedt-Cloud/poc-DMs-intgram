import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { GET as profileRoute } from "@/app/api/profile/route";
import { GET as suggestionsRoute } from "@/app/api/suggestions/route";
import { getStore } from "@/lib/db";
import {
  classifyDiscoveryError,
  lookupBusinessProfile,
  parseBusinessDiscovery,
  resolveProfile,
} from "@/lib/discovery";
import type { MetaConfig } from "@/lib/config";
import {
  LatestRequest,
  nextActiveIndex,
  validateSearchUsername,
} from "@/lib/search-policy";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

const TOKEN = "test-token-123";
const IG_USER_ID = "17841400000000000";

const config: MetaConfig = {
  graphVersion: "v25.0",
  appSecret: "test-secret",
  pageAccessToken: TOKEN,
  igUserId: IG_USER_ID,
  pageId: "586649791188356",
  sandbox: false,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

const FULL_PROFILE = {
  business_discovery: {
    username: "fettah_allam",
    name: "Fettah Allam",
    profile_picture_url: "https://cdn.example/p.jpg",
    followers_count: 12400,
    media_count: 87,
  },
};

/** Fausse Graph API : business_discovery (GET IG_USER_ID) et liste des testeurs / DM. */
function mockMeta(options: { discovery?: { body: unknown; status?: number }; dm?: unknown }) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = String(input);
    if (url.includes("business_discovery")) {
      return jsonResponse(options.discovery?.body ?? FULL_PROFILE, options.discovery?.status ?? 200);
    }
    if (url.includes("creator_marketplace")) {
      return jsonResponse(options.dm ?? { data: [] });
    }
    return jsonResponse({ error: { message: "unexpected" } }, 500);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function profileRequest(username: string): Request {
  return new Request(`http://localhost:4000/api/profile?username=${encodeURIComponent(username)}`);
}

beforeEach(() => {
  setAppEnv(false);
  resetStore();
  seedConnection(TOKEN, "586649791188356", IG_USER_ID);
});

afterEach(() => {
  clearAppEnv();
  resetStore();
  vi.unstubAllGlobals();
});

describe("validation du nom saisi", () => {
  it("accepte les formes courantes et normalise", () => {
    expect(validateSearchUsername("  @Fettah_Allam ")).toBe("fettah_allam");
    expect(validateSearchUsername("a.b_c")).toBe("a.b_c");
  });

  it("refuse les caractères hors motif et les noms trop longs", () => {
    expect(validateSearchUsername("fettah allam")).toBeNull();
    expect(validateSearchUsername("bad/path")).toBeNull();
    expect(validateSearchUsername("a".repeat(31))).toBeNull();
    expect(validateSearchUsername("")).toBeNull();
  });
});

describe("navigation clavier", () => {
  it("les flèches parcourent la liste et bouclent", () => {
    expect(nextActiveIndex(-1, 3, "ArrowDown")).toBe(0);
    expect(nextActiveIndex(2, 3, "ArrowDown")).toBe(0);
    expect(nextActiveIndex(0, 3, "ArrowUp")).toBe(2);
  });

  it("une liste vide ne sélectionne rien ; Échap et Entrée ne bougent pas le curseur", () => {
    expect(nextActiveIndex(-1, 0, "ArrowDown")).toBe(-1);
    expect(nextActiveIndex(1, 3, "Escape")).toBe(1);
    expect(nextActiveIndex(1, 3, "Enter")).toBe(1);
  });
});

describe("requêtes annulées", () => {
  it("une nouvelle requête annule la précédente et la rend périmée", () => {
    const latest = new LatestRequest();
    const first = latest.begin();
    const second = latest.begin();
    expect(first.aborted).toBe(true);
    expect(latest.isCurrent(first)).toBe(false);
    expect(latest.isCurrent(second)).toBe(true);
  });

  it("cancel() annule la requête en cours", () => {
    const latest = new LatestRequest();
    const signal = latest.begin();
    latest.cancel();
    expect(signal.aborted).toBe(true);
    expect(latest.isCurrent(signal)).toBe(false);
  });
});

describe("lecture de business_discovery", () => {
  it("lit le profil complet", () => {
    expect(parseBusinessDiscovery(FULL_PROFILE)).toEqual({
      username: "fettah_allam",
      name: "Fettah Allam",
      profilePictureUrl: "https://cdn.example/p.jpg",
      followersCount: 12400,
      mediaCount: 87,
    });
  });

  it("un champ manquant reste null sans faire échouer la recherche", () => {
    const profile = parseBusinessDiscovery({ business_discovery: { username: "Fettah_Allam" } });
    expect(profile).toEqual({
      username: "fettah_allam",
      name: null,
      profilePictureUrl: null,
      followersCount: null,
      mediaCount: null,
    });
  });

  it("renvoie null sans bloc business_discovery ou sans username", () => {
    expect(parseBusinessDiscovery({})).toBeNull();
    expect(parseBusinessDiscovery({ business_discovery: { name: "x" } })).toBeNull();
  });
});

describe("classification des erreurs Meta", () => {
  it("les codes de limite donnent rate_limited", () => {
    for (const code of [4, 17, 32, 613]) {
      expect(classifyDiscoveryError({ code, message: "limit" })).toEqual({ kind: "rate_limited" });
    }
  });

  it("une permission manquante est nommée depuis le message Meta", () => {
    expect(
      classifyDiscoveryError({ code: 10, message: "Requires instagram_manage_insights permission" }),
    ).toEqual({ kind: "permission_missing", permission: "instagram_manage_insights" });
  });

  it("sans nom de permission dans le message, instagram_basic est proposé", () => {
    expect(classifyDiscoveryError({ code: 200, message: "Permissions error" })).toEqual({
      kind: "permission_missing",
      permission: "instagram_basic",
    });
  });

  it("code 100 (compte personnel ou inexistant) donne not_found", () => {
    expect(classifyDiscoveryError({ code: 100, message: "Invalid parameter" })).toEqual({ kind: "not_found" });
  });

  it("toute autre erreur reste une erreur générique", () => {
    expect(classifyDiscoveryError({ code: 1, message: "Unknown" })).toEqual({ kind: "error", message: "Unknown" });
  });
});

describe("appel business_discovery (fetch simulé)", () => {
  it("demande le champ business_discovery sur IG_USER_ID avec le username validé", async () => {
    const fetchMock = mockMeta({});
    const result = await lookupBusinessProfile("fettah_allam", config, fetchMock);
    expect(result.kind).toBe("found");

    const url = new URL(String(fetchMock.mock.calls[0][0]));
    expect(url.pathname).toBe(`/v25.0/${IG_USER_ID}`);
    expect(url.searchParams.get("fields")).toBe(
      "business_discovery.username(fettah_allam){username,name,profile_picture_url,followers_count,media_count}",
    );
  });

  it("un délai dépassé devient une erreur sans exposer le token", async () => {
    const timeout = Object.assign(new Error("aborted"), { name: "TimeoutError" });
    const result = await lookupBusinessProfile("fettah_allam", config, vi.fn(async () => Promise.reject(timeout)));
    expect(result.kind).toBe("error");
    expect(JSON.stringify(result)).not.toContain(TOKEN);
  });

  it("une limite Meta suspend la vérification sans rien mettre en cache", async () => {
    mockMeta({ discovery: { body: { error: { message: "Rate limit", code: 4 } }, status: 400 } });
    const lookup = await resolveProfile("fettah_allam", config);
    expect(lookup.rateLimited).toBe(true);

    const res = await profileRoute(profileRequest("fettah_allam"));
    expect((await res.json()).rateLimited).toBe(true);
    expect(getStore().getDiscoveryCache("fettah_allam", new Date().toISOString())).toBeUndefined();
  });

  it("le DM automatique est déduit de la recherche messaging_id", async () => {
    mockMeta({ dm: { data: [{ username: "fettah_allam", messaging_id: "MID-1" }] } });
    const lookup = await resolveProfile("fettah_allam", config);
    expect(lookup).toMatchObject({ profileStatus: "found", dmAvailable: true });
  });
});

describe("GET /api/profile", () => {
  it("refuse un username invalide sans appeler Meta", async () => {
    const fetchMock = mockMeta({});
    expect((await profileRoute(profileRequest("pas valide !"))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("met un profil trouvé en cache 24 h", async () => {
    const fetchMock = mockMeta({});
    const first = await (await profileRoute(profileRequest("fettah_allam"))).json();
    expect(first).toMatchObject({ status: "ok", profileStatus: "found", cached: false });
    expect(first.profile.name).toBe("Fettah Allam");

    const second = await (await profileRoute(profileRequest("fettah_allam"))).json();
    expect(second.cached).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const now = Date.now();
    expect(getStore().getDiscoveryCache("fettah_allam", new Date(now + 23 * 3600e3).toISOString())).toBeDefined();
    expect(getStore().getDiscoveryCache("fettah_allam", new Date(now + 25 * 3600e3).toISOString())).toBeUndefined();
  });

  it("compte introuvable : statut inconnu, cache 10 minutes", async () => {
    mockMeta({ discovery: { body: { error: { message: "Invalid parameter", code: 100 } }, status: 400 } });
    const body = await (await profileRoute(profileRequest("inconnu_xyz"))).json();
    expect(body).toMatchObject({ profileStatus: "not_found", profile: null, rateLimited: false });

    const now = Date.now();
    expect(getStore().getDiscoveryCache("inconnu_xyz", new Date(now + 5 * 60e3).toISOString())).toBeDefined();
    expect(getStore().getDiscoveryCache("inconnu_xyz", new Date(now + 11 * 60e3).toISOString())).toBeUndefined();
  });

  it("champ manquant : la réponse reste valide avec des valeurs null", async () => {
    mockMeta({ discovery: { body: { business_discovery: { username: "fettah_allam" } } } });
    const body = await (await profileRoute(profileRequest("fettah_allam"))).json();
    expect(body.profile).toMatchObject({ name: null, profilePictureUrl: null, followersCount: null });
  });

  it("permission manquante : le nom de la permission est renvoyé", async () => {
    mockMeta({ discovery: { body: { error: { message: "Requires pages_read_engagement", code: 10 } }, status: 400 } });
    const body = await (await profileRoute(profileRequest("fettah_allam"))).json();
    expect(body).toMatchObject({ profileStatus: "permission_missing", permission: "pages_read_engagement" });
  });

  it("ne renvoie jamais le token, même en cas d'erreur", async () => {
    mockMeta({ discovery: { body: { error: { message: `bad token ${TOKEN}`, code: 1 } }, status: 400 } });
    const res = await profileRoute(profileRequest("fettah_allam"));
    const text = await res.text();
    expect(text).not.toContain(TOKEN);
    expect(text).not.toContain("test-secret");
  });
});

describe("GET /api/suggestions", () => {
  it("rien avant 2 caractères", async () => {
    getStore().saveDiscoveryCache({
      username: "fettah_allam",
      payload: "{}",
      profileStatus: "found",
      fetchedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600e3).toISOString(),
    });
    const body = await (await suggestionsRoute(new Request("http://localhost:4000/api/suggestions?q=f"))).json();
    expect(body.suggestions).toEqual([]);
  });

  it("propose les comptes déjà cherchés qui contiennent la saisie, sans messaging_id", async () => {
    getStore().saveDiscoveryCache({
      username: "fettah_allam",
      payload: JSON.stringify({ messagingId: "SECRET-MID" }),
      profileStatus: "found",
      fetchedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 3600e3).toISOString(),
    });
    getStore().saveDiscoveryCache({
      username: "autre_compte",
      payload: "{}",
      profileStatus: "not_found",
      fetchedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 600e3).toISOString(),
    });

    const res = await suggestionsRoute(new Request("http://localhost:4000/api/suggestions?q=@FETT"));
    const body = await res.json();
    expect(body.suggestions).toEqual([{ username: "fettah_allam", source: "recent" }]);
    expect(JSON.stringify(body)).not.toContain("SECRET-MID");
  });

  it("ignore une saisie avec des caractères interdits", async () => {
    const body = await (await suggestionsRoute(new Request("http://localhost:4000/api/suggestions?q=ab%20c"))).json();
    expect(body.suggestions).toEqual([]);
  });
});
