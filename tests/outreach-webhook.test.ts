import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

import { GET, POST } from "@/app/api/webhooks/instagram/route";
import { getStore } from "@/lib/db";
import { parseInboundEvents, verifyChallenge, verifySignature } from "@/lib/webhook";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

const SECRET = "test-secret"; // valeur posée par setAppEnv
const VERIFY_TOKEN = "verify-me-123";
const TS = Date.parse("2026-12-15T11:00:00.000Z");

function sign(raw: string): string {
  return "sha256=" + createHmac("sha256", SECRET).update(raw, "utf8").digest("hex");
}

function messagePayload(igsid = "igsid_42", extra: Record<string, unknown> = {}) {
  return {
    object: "instagram",
    entry: [
      {
        id: "page_1",
        time: TS,
        messaging: [
          {
            sender: { id: igsid },
            recipient: { id: "page_1" },
            timestamp: TS,
            message: { mid: "m_in", text: "Bonjour, intéressé !" },
            ...extra,
          },
        ],
      },
    ],
  };
}

function postRaw(raw: string, signature: string | null): Request {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (signature !== null) headers["x-hub-signature-256"] = signature;
  return new Request("http://localhost:4000/api/webhooks/instagram", { method: "POST", headers, body: raw });
}

describe("verifyChallenge (GET de vérification)", () => {
  it("renvoie le challenge quand le jeton correspond", () => {
    const params = new URLSearchParams({ "hub.mode": "subscribe", "hub.verify_token": VERIFY_TOKEN, "hub.challenge": "C1" });
    expect(verifyChallenge(params, VERIFY_TOKEN)).toBe("C1");
  });

  it("refuse un mauvais jeton, un mauvais mode, ou un jeton non configuré", () => {
    const ok = { "hub.mode": "subscribe", "hub.verify_token": VERIFY_TOKEN, "hub.challenge": "C1" };
    expect(verifyChallenge(new URLSearchParams({ ...ok, "hub.verify_token": "x" }), VERIFY_TOKEN)).toBeNull();
    expect(verifyChallenge(new URLSearchParams({ ...ok, "hub.mode": "unsubscribe" }), VERIFY_TOKEN)).toBeNull();
    expect(verifyChallenge(new URLSearchParams(ok), undefined)).toBeNull();
  });
});

describe("verifySignature", () => {
  it("accepte une signature HMAC valide, refuse toute autre", () => {
    const raw = JSON.stringify(messagePayload());
    expect(verifySignature(raw, sign(raw), SECRET)).toBe(true);
    expect(verifySignature(raw + " ", sign(raw), SECRET)).toBe(false);
    expect(verifySignature(raw, null, SECRET)).toBe(false);
    expect(verifySignature(raw, "sha256=abc", SECRET)).toBe(false);
    expect(verifySignature(raw, sign(raw), "")).toBe(false);
  });
});

describe("parseInboundEvents", () => {
  it("extrait les messages entrants et ignore échos, lectures et événements vides", () => {
    const payload = {
      object: "instagram",
      entry: [
        {
          messaging: [
            { sender: { id: "a" }, timestamp: TS, message: { mid: "1", text: "salut" } },
            { sender: { id: "b" }, timestamp: TS, message: { mid: "2", is_echo: true } },
            { sender: { id: "c" }, timestamp: TS, read: { mid: "3" } },
            { sender: { id: "d" }, message: { mid: "4" } },
          ],
        },
      ],
    };
    expect(parseInboundEvents(payload)).toEqual([{ igsid: "a", receivedAt: new Date(TS).toISOString() }]);
    expect(parseInboundEvents({})).toEqual([]);
    expect(parseInboundEvents(null)).toEqual([]);
  });
});

describe("route webhook Instagram", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    setAppEnv(false);
    process.env.META_WEBHOOK_VERIFY_TOKEN = VERIFY_TOKEN;
    resetStore();
    seedConnection();
    fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ username: "Hamza_Dev", id: "igsid_42" }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.META_WEBHOOK_VERIFY_TOKEN;
    clearAppEnv();
    resetStore();
  });

  it("GET : répond au challenge avec le bon jeton, 403 sinon", async () => {
    const url = (token: string) =>
      new Request(
        `http://localhost:4000/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=CH`,
      );
    const ok = await GET(url(VERIFY_TOKEN));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toBe("CH");
    expect((await GET(url("mauvais"))).status).toBe(403);
  });

  it("POST sans signature ou avec une mauvaise signature : 403, rien n'est enregistré", async () => {
    const raw = JSON.stringify(messagePayload());
    expect((await POST(postRaw(raw, null))).status).toBe(403);
    expect((await POST(postRaw(raw, "sha256=" + "0".repeat(64)))).status).toBe(403);
    expect(getStore().getInbound("hamza_dev")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POST signé : enregistre le dernier message reçu (username normalisé) et ouvre la fenêtre 24 h", async () => {
    const raw = JSON.stringify(messagePayload("igsid_42"));
    const res = await POST(postRaw(raw, sign(raw)));
    expect(res.status).toBe(200);
    expect(await res.text()).toBe("EVENT_RECEIVED");

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toContain("/igsid_42");
    expect(url).toContain("fields=username");
    expect(getStore().getInbound("hamza_dev")).toEqual({
      igsid: "igsid_42",
      receivedAt: new Date(TS).toISOString(),
    });
  });

  it("un écho (message envoyé par le compte) n'ouvre aucune fenêtre", async () => {
    const raw = JSON.stringify(messagePayload("igsid_42", { message: { mid: "x", is_echo: true, text: "envoi" } }));
    expect((await POST(postRaw(raw, sign(raw)))).status).toBe(200);
    expect(getStore().getInbound("hamza_dev")).toBeNull();
  });

  it("username non résolu : rien n'est enregistré, la réponse reste 200 (évite les retries infinis)", async () => {
    fetchMock.mockImplementation(async () => new Response("{}", { status: 400 }));
    const raw = JSON.stringify(messagePayload());
    expect((await POST(postRaw(raw, sign(raw)))).status).toBe(200);
    expect(getStore().getInbound("hamza_dev")).toBeNull();
  });

  it("corps JSON invalide mais signé : 400", async () => {
    const raw = "pas du json";
    expect((await POST(postRaw(raw, sign(raw)))).status).toBe(400);
  });

  it("configuration absente (pas de connexion) : 500 pour que Meta renvoie l'événement", async () => {
    resetStore(); // efface la connexion : la config ne peut pas être chargée
    const raw = JSON.stringify(messagePayload());
    expect((await POST(postRaw(raw, sign(raw)))).status).toBe(500);
  });
});
