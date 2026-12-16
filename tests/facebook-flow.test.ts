import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { GET as start } from "@/app/api/auth/facebook/start/route";
import { GET as callback } from "@/app/api/auth/facebook/callback/route";
import { GET as pending } from "@/app/api/auth/pending/route";
import { POST as select } from "@/app/api/auth/select/route";
import { GET as status } from "@/app/api/auth/status/route";
import { POST as disconnect } from "@/app/api/auth/disconnect/route";
import { getStore } from "@/lib/db";
import { decryptSecret, parseEncryptionKey } from "@/lib/crypto";
import { clearAppEnv, resetStore, seedConnection, TEST_KEY_B64 } from "./helpers";

const APP_SECRET = "app-secret-xyz";
const ORIGIN = "http://localhost:4000";

/** Fausse Graph API : échange de code, token longue durée, liste des Pages. */
const ALL_GRANTED = [
  "instagram_creator_marketplace_messaging",
  "instagram_creator_marketplace_discovery",
  "instagram_basic",
  "pages_show_list",
  "pages_read_user_content",
  "pages_manage_metadata",
  "business_management",
].map((permission) => ({ permission, status: "granted" }));

function mockGraph(permissions: { permission: string; status: string }[] = ALL_GRANTED) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = String(input);
    let body: unknown;
    if (url.includes("fb_exchange_token")) {
      body = { access_token: "LONG-USER-TOKEN" };
    } else if (url.includes("/oauth/access_token")) {
      body = { access_token: "SHORT-USER-TOKEN" };
    } else if (url.includes("/me/permissions")) {
      body = { data: permissions };
    } else if (url.includes("/me/accounts")) {
      body = {
        data: [
          {
            id: "PAGE-1",
            name: "Wayo Ads",
            access_token: "PAGE-TOKEN-SECRET-VALUE",
            instagram_business_account: { id: "IG-1", username: "wayo.ads" },
          },
          { id: "PAGE-2", name: "Sans Instagram", access_token: "OTHER-PAGE-TOKEN" },
        ],
      };
    } else {
      body = { error: { message: "unexpected" } };
    }
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function setLoginEnv() {
  process.env.META_APP_ID = "2827226214346472";
  process.env.META_APP_SECRET = APP_SECRET;
  process.env.META_GRAPH_VERSION = "v25.0";
  process.env.META_LOGIN_CONFIG_ID = "CONFIG-123";
  process.env.META_TOKEN_ENCRYPTION_KEY = TEST_KEY_B64;
  process.env.META_SANDBOX = "false";
}

/** Lance le flux comme le navigateur : démarrage, puis retour de Meta avec le state. */
async function runCallback(state: string, cookieState: string | null = state) {
  const headers: Record<string, string> = cookieState ? { cookie: `fb_oauth_state=${cookieState}` } : {};
  return callback(
    new Request(`${ORIGIN}/api/auth/facebook/callback?code=AUTH-CODE&state=${state}`, { headers }),
  );
}

function pendingIdFrom(location: string | null): string {
  const match = /pending=([^&]+)/.exec(location ?? "");
  if (!match) throw new Error(`pas de pending dans ${location}`);
  return match[1];
}

beforeEach(() => {
  setLoginEnv();
  resetStore();
});

afterEach(() => {
  clearAppEnv();
  delete process.env.META_APP_ID;
  delete process.env.META_LOGIN_CONFIG_ID;
  delete process.env.META_LOGIN_MODE;
  resetStore();
  vi.unstubAllGlobals();
});

describe("Connecter Instagram (Facebook Login for Business)", () => {
  it("redirige vers Meta avec config_id, response_type=code et un state dans un cookie HttpOnly", async () => {
    const res = await start(new Request(`${ORIGIN}/api/auth/facebook/start`));
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get("location")!);
    expect(location.hostname).toBe("www.facebook.com");
    expect(location.searchParams.get("config_id")).toBe("CONFIG-123");
    expect(location.searchParams.get("response_type")).toBe("code");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/facebook/callback`);
    const state = location.searchParams.get("state");
    expect(state).toMatch(/^[0-9a-f]{48}$/);
    expect(res.headers.get("set-cookie")).toContain(`fb_oauth_state=${state}`);
    expect(res.headers.get("set-cookie")).toContain("HttpOnly");
    expect(location.toString()).not.toContain(APP_SECRET);
  });

  it("refuse le retour si le state ne correspond pas au cookie, sans appeler Meta", async () => {
    const fetchMock = mockGraph();
    const res = await runCallback("attacker-state", "victim-state");
    expect(res.headers.get("location")).toContain("connect_error=state");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getStore().getConnection()).toBeUndefined();
  });

  it("refuse le retour sans cookie d'état", async () => {
    const fetchMock = mockGraph();
    const res = await runCallback("abc", null);
    expect(res.headers.get("location")).toContain("connect_error=state");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("gère le refus de l'utilisateur", async () => {
    const fetchMock = mockGraph();
    const res = await callback(
      new Request(`${ORIGIN}/api/auth/facebook/callback?error=access_denied&state=s1`, {
        headers: { cookie: "fb_oauth_state=s1" },
      }),
    );
    expect(res.headers.get("location")).toContain("connect_error=denied");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("échange le code, liste les Pages sans exposer de token au navigateur", async () => {
    const fetchMock = mockGraph();
    const res = await runCallback("s2");
    expect(res.status).toBe(302);
    const location = res.headers.get("location")!;
    expect(location).toContain("?pending=");
    expect(location).not.toContain("TOKEN");

    // Deux appels d'échange (court puis longue durée) + la liste des Pages.
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.includes("fb_exchange_token"))).toBe(true);
    expect(urls.some((u) => u.includes("/me/accounts"))).toBe(true);

    const pendingRes = await pending(new Request(`${ORIGIN}/api/auth/pending?id=${pendingIdFrom(location)}`));
    const body = await pendingRes.json();
    expect(pendingRes.status).toBe(200);
    expect(body.pages).toEqual([
      { id: "PAGE-1", name: "Wayo Ads", igUsername: "wayo.ads", hasInstagram: true },
      { id: "PAGE-2", name: "Sans Instagram", igUsername: null, hasInstagram: false },
    ]);
    expect(JSON.stringify(body)).not.toContain("TOKEN");
    expect(JSON.stringify(body)).not.toContain("SECRET-VALUE");
  });

  it("chiffre le token de Page en base lors du choix de la Page", async () => {
    mockGraph();
    const location = (await runCallback("s3")).headers.get("location")!;
    const pendingId = pendingIdFrom(location);

    const res = await select(
      new Request(`${ORIGIN}/api/auth/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId, pageId: "PAGE-1" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "connected", pageName: "Wayo Ads", igUsername: "wayo.ads" });

    const row = getStore().getConnection()!;
    expect(row.page_id).toBe("PAGE-1");
    expect(row.ig_user_id).toBe("IG-1");
    expect(row.token_enc).not.toContain("PAGE-TOKEN-SECRET-VALUE");
    expect(decryptSecret(row.token_enc, parseEncryptionKey(TEST_KEY_B64)!)).toBe("PAGE-TOKEN-SECRET-VALUE");

    const statusBody = await (await status()).json();
    expect(statusBody).toMatchObject({ connected: true, pageName: "Wayo Ads", igUsername: "wayo.ads" });
    expect(JSON.stringify(statusBody)).not.toContain("TOKEN");
  });

  it("refuse une Page sans compte Instagram lié", async () => {
    mockGraph();
    const location = (await runCallback("s4")).headers.get("location")!;
    const res = await select(
      new Request(`${ORIGIN}/api/auth/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId: pendingIdFrom(location), pageId: "PAGE-2" }),
      }),
    );
    expect(res.status).toBe(422);
    expect((await res.json()).status).toBe("no_instagram");
    expect(getStore().getConnection()).toBeUndefined();
  });

  it("supprime le token avec « Déconnecter »", async () => {
    mockGraph();
    const location = (await runCallback("s5")).headers.get("location")!;
    await select(
      new Request(`${ORIGIN}/api/auth/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId: pendingIdFrom(location), pageId: "PAGE-1" }),
      }),
    );
    expect(getStore().getConnection()).toBeDefined();

    const res = await disconnect();
    expect(await res.json()).toEqual({ status: "disconnected" });
    expect(getStore().getConnection()).toBeUndefined();
    expect(await (await status()).json()).toMatchObject({ connected: false });
  });

  it("renvoie une erreur de configuration claire si la variable de connexion manque", async () => {
    delete process.env.META_LOGIN_CONFIG_ID;
    const res = await start(new Request(`${ORIGIN}/api/auth/facebook/start`));
    expect(res.headers.get("location")).toContain("connect_error=config");
  });
});

describe("Connexion en mode scope (META_LOGIN_MODE=scope)", () => {
  beforeEach(() => {
    process.env.META_LOGIN_MODE = "scope";
    delete process.env.META_LOGIN_CONFIG_ID;
  });

  it("ne met pas config_id et demande les permissions par scope avec auth_type=rerequest", async () => {
    const res = await start(new Request(`${ORIGIN}/api/auth/facebook/start`));
    expect(res.status).toBe(302);
    const url = res.headers.get("location")!;
    const location = new URL(url);
    expect(location.searchParams.has("config_id")).toBe(false);
    expect(location.searchParams.get("response_type")).toBe("code");
    expect(location.searchParams.get("auth_type")).toBe("rerequest");
    expect(location.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/facebook/callback`);
    expect(location.searchParams.get("state")).toMatch(/^[0-9a-f]{48}$/);
    expect(location.searchParams.get("scope")).toBe(
      "instagram_creator_marketplace_messaging,instagram_creator_marketplace_discovery,instagram_basic,pages_show_list,pages_read_user_content,pages_manage_metadata,business_management",
    );
    expect(res.headers.get("set-cookie")).toContain("fb_oauth_state=");
    expect(url).not.toContain(APP_SECRET);
  });

  it("ne exige pas META_LOGIN_CONFIG_ID", async () => {
    const res = await start(new Request(`${ORIGIN}/api/auth/facebook/start`));
    expect(res.headers.get("location")).not.toContain("connect_error");
    expect(res.headers.get("location")).toContain("facebook.com");
  });

  it("refuse un META_LOGIN_MODE inconnu avec une erreur de configuration", async () => {
    process.env.META_LOGIN_MODE = "magic";
    const res = await start(new Request(`${ORIGIN}/api/auth/facebook/start`));
    expect(res.headers.get("location")).toContain("connect_error=config");
  });

  it("garde la vérification du state en mode scope", async () => {
    const fetchMock = mockGraph();
    const res = await runCallback("attacker", "victim");
    expect(res.headers.get("location")).toContain("connect_error=state");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("crée le choix de Page quand toutes les permissions sont accordées", async () => {
    const fetchMock = mockGraph();
    const res = await runCallback("scope-ok");
    expect(res.headers.get("location")).toContain("?pending=");
    const urls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(urls.some((u) => u.includes("/me/permissions"))).toBe(true);
    expect(urls.some((u) => u.includes("/me/accounts"))).toBe(true);
  });

  it("n'enregistre rien et liste les permissions manquantes", async () => {
    mockGraph([
      { permission: "instagram_creator_marketplace_messaging", status: "declined" },
      { permission: "instagram_basic", status: "granted" },
    ]);
    const res = await runCallback("scope-missing");
    const location = res.headers.get("location")!;
    expect(location).toContain("connect_error=permissions");
    expect(location).not.toContain("pending=");

    const missing = new URL(location, ORIGIN).searchParams.get("missing")!.split(",");
    expect(missing).toContain("instagram_creator_marketplace_messaging");
    expect(missing).toContain("business_management");
    expect(missing).not.toContain("instagram_basic");
    expect(location).not.toContain("TOKEN");
    expect(getStore().getConnection()).toBeUndefined();
  });

  it("une permission absente de la réponse compte comme manquante", async () => {
    mockGraph(ALL_GRANTED.filter((p) => p.permission !== "pages_manage_metadata"));
    const res = await runCallback("scope-absent");
    const missing = new URL(res.headers.get("location")!, ORIGIN).searchParams.get("missing");
    expect(missing).toBe("pages_manage_metadata");
  });

  it("garde l'ancien compte si les permissions manquent", async () => {
    seedConnection("OLD-PAGE-TOKEN");
    mockGraph([{ permission: "business_management", status: "declined" }]);
    await runCallback("scope-keep");
    const row = getStore().getConnection()!;
    expect(decryptSecret(row.token_enc, parseEncryptionKey(TEST_KEY_B64)!)).toBe("OLD-PAGE-TOKEN");
  });

  it("remplace l'ancien token par le nouveau token de Page après choix", async () => {
    seedConnection("OLD-PAGE-TOKEN");
    mockGraph();
    const location = (await runCallback("scope-replace")).headers.get("location")!;
    const res = await select(
      new Request(`${ORIGIN}/api/auth/select`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId: pendingIdFrom(location), pageId: "PAGE-1" }),
      }),
    );
    expect(res.status).toBe(200);
    const row = getStore().getConnection()!;
    const plain = decryptSecret(row.token_enc, parseEncryptionKey(TEST_KEY_B64)!);
    expect(plain).toBe("PAGE-TOKEN-SECRET-VALUE");
    expect(plain).not.toBe("OLD-PAGE-TOKEN");
    expect(row.token_enc).not.toContain("PAGE-TOKEN-SECRET-VALUE");
  });
});
