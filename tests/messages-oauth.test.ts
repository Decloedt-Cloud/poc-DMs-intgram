import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof import("next/server")>();
  return { ...original, connection: async () => {} };
});

import { GET as listConversationsRoute } from "@/app/api/conversations/route";
import { GET as listMessagesRoute } from "@/app/api/conversations/[id]/messages/route";
import { GET as historyRoute } from "@/app/api/history/route";
import { getStore } from "@/lib/db";
import { exchangeCodeForLongLivedToken, listManagedPages, buildLoginUrl } from "@/lib/oauth";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

beforeEach(() => {
  setAppEnv(false);
  resetStore();
  seedConnection();
});

afterEach(() => {
  clearAppEnv();
  resetStore();
  vi.unstubAllGlobals();
});

describe("GET /api/conversations", () => {
  it("en mode sandbox, renvoie 'unavailable' sans appeler Meta ni inventer de données", async () => {
    setAppEnv(true);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await listConversationsRoute();
    const body = await res.json();
    expect(body.status).toBe("unavailable");
    expect(body.reason).toBe("sandbox");
    expect(body.message).toContain("Disponible après validation de l'app");
    expect(body.conversations).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("hors sandbox, interroge les conversations de partenariat Instagram", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => jsonResponse({ data: [{ id: "conv-1", updated_time: "2026-12-01T10:00:00+0000" }] }));
    vi.stubGlobal("fetch", fetchMock);

    const body = await (await listConversationsRoute()).json();
    expect(body).toEqual({
      status: "ok",
      conversations: [{ id: "conv-1", updated_time: "2026-12-01T10:00:00+0000" }],
    });
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/586649791188356/conversations");
    expect(url).toContain("platform=instagram");
    expect(url).toContain("folder=partnership");
  });

  it("explique en français un refus de Meta et garde le détail", async () => {
    setAppEnv(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ error: { message: "(#10) Application does not have permission", code: 10, error_subcode: 2018, fbtrace_id: "T1" } }, 403),
      ),
    );
    const body = await (await listConversationsRoute()).json();
    expect(body.status).toBe("unavailable");
    expect(body.reason).toBe("meta");
    expect(body.message).toContain("Advanced Access");
    expect(body.message).toContain("Application does not have permission");
    expect(body.code).toBe(10);
    expect(body.fbtrace_id).toBe("T1");
  });
});

describe("GET /api/conversations/[id]/messages", () => {
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  it("refuse un identifiant de conversation mal formé sans appeler Meta", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const res = await listMessagesRoute(new Request("http://localhost:4000"), ctx("../etc"));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("en mode sandbox, renvoie 'unavailable' sans données", async () => {
    setAppEnv(true);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const body = await (await listMessagesRoute(new Request("http://localhost:4000"), ctx("conv-1"))).json();
    expect(body.status).toBe("unavailable");
    expect(body.messages).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renvoie les messages avec les champs demandés", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
      jsonResponse({
        data: [
          { id: "m1", created_time: "2026-12-01T10:00:00+0000", from: { id: "1", username: "wayo.ads" }, to: {}, message: "Bonjour" },
        ],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const body = await (await listMessagesRoute(new Request("http://localhost:4000"), ctx("conv-1"))).json();
    expect(body.status).toBe("ok");
    expect(body.messages).toEqual([
      { id: "m1", created_time: "2026-12-01T10:00:00+0000", from: "wayo.ads", message: "Bonjour" },
    ]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain("/conv-1/messages");
    expect(url).toContain("fields=id%2Ccreated_time%2Cfrom%2Cto%2Cmessage");
  });
});

describe("GET /api/history", () => {
  it("liste les envois enregistrés, du plus récent au plus ancien", async () => {
    const store = getStore();
    store.insertDmHistory({
      createdAt: "2026-12-01T10:00:00.000Z",
      username: "old",
      text: "a",
      status: "sent",
      messageId: "m1",
      sentAt: "2026-12-01T10:00:00.000Z",
      errorMessage: null,
    });
    store.insertDmHistory({
      createdAt: "2026-12-02T10:00:00.000Z",
      username: "new",
      text: "b",
      status: "failed",
      messageId: null,
      sentAt: null,
      errorMessage: "erreur",
    });
    const body = await (await historyRoute()).json();
    expect(body.items.map((i: { username: string }) => i.username)).toEqual(["new", "old"]);
  });
});

describe("Facebook Login helpers", () => {
  it("buildLoginUrl ne contient ni le secret ni de token", () => {
    const url = buildLoginUrl({
      appId: "123",
      appSecret: "SECRET-XYZ",
      graphVersion: "v25.0",
      login: { mode: "config", configId: "cfg" },
      redirectUri: "http://localhost:4000/api/auth/facebook/callback",
      state: "st",
    });
    expect(url).toContain("client_id=123");
    expect(url).not.toContain("SECRET-XYZ");
  });

  it("exchangeCodeForLongLivedToken fait deux appels et renvoie le token longue durée", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access_token: "SHORT" }))
      .mockResolvedValueOnce(jsonResponse({ access_token: "LONG" }));
    const result = await exchangeCodeForLongLivedToken(
      { appId: "123", appSecret: "SECRET-XYZ", graphVersion: "v25.0", code: "c", redirectUri: "http://x/cb" },
      fetchMock,
    );
    expect(result).toEqual({ ok: true, value: "LONG" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("grant_type=fb_exchange_token");
    expect(String(fetchMock.mock.calls[1][0])).toContain("fb_exchange_token=SHORT");
  });

  it("n'expose jamais le secret d'app dans un message d'erreur", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
      jsonResponse({ error: { message: "Invalid client_secret SECRET-XYZ" } }, 400),
    );
    const result = await exchangeCodeForLongLivedToken(
      { appId: "123", appSecret: "SECRET-XYZ", graphVersion: "v25.0", code: "c", redirectUri: "http://x/cb" },
      fetchMock,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).not.toContain("SECRET-XYZ");
  });

  it("listManagedPages lit les Pages avec et sans compte Instagram", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () =>
      jsonResponse({
        data: [
          { id: "P1", name: "Avec IG", access_token: "T1", instagram_business_account: { id: "IG1", username: "ig1" } },
          { id: "P2", name: "Sans IG", access_token: "T2" },
        ],
      }),
    );
    const result = await listManagedPages("USER-TOKEN", "v25.0", "SECRET-XYZ", fetchMock);
    expect(result).toEqual({
      ok: true,
      value: [
        { id: "P1", name: "Avec IG", accessToken: "T1", igUserId: "IG1", igUsername: "ig1" },
        { id: "P2", name: "Sans IG", accessToken: "T2", igUserId: null, igUsername: null },
      ],
    });
  });

  it("listManagedPages renvoie une erreur propre si Meta refuse", async () => {
    const fetchMock = vi.fn<(url: string) => Promise<Response>>(async () => jsonResponse({ error: { message: "Token expiré" } }, 400));
    const result = await listManagedPages("USER-TOKEN", "v25.0", "SECRET-XYZ", fetchMock);
    expect(result.ok).toBe(false);
  });
});
