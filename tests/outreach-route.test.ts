import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

import { POST as resolvePOST } from "@/app/api/outreach/resolve/route";
import { POST } from "@/app/api/outreach/route";
import { getStore } from "@/lib/db";
import { clearAppEnv, resetStore, setAppEnv } from "./helpers";

const BODY = { username: "hamza_dev", text: "Bonjour hamza_dev, proposition Wayo Ads ?" };

function req(path: string, body: unknown): Request {
  return new Request(`http://localhost:4000${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/outreach (DM Instagram uniquement)", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    resetStore();
    fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    clearAppEnv();
    resetStore();
  });

  it("sans message reçu ni messaging_id : bloqué, aucun appel, journal « blocked »", async () => {
    setAppEnv(false);
    const res = await POST(req("/api/outreach", BODY));
    const json = (await res.json()) as { attempt: { status: string; channel: string } };
    expect(res.status).toBe(200);
    expect(json.attempt).toMatchObject({ status: "blocked", channel: "none" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(getStore().listHistory(5)[0]).toMatchObject({ source: "outreach", status: "blocked" });
  });

  it("fenêtre 24 h ouverte (message reçu) en mode test : statut simulé, aucun appel", async () => {
    setAppEnv(true);
    getStore().recordInbound("hamza_dev", "igsid_42", new Date().toISOString());
    const res = await POST(req("/api/outreach", BODY));
    const json = (await res.json()) as { sandbox: boolean; attempt: { status: string } };
    expect(json.sandbox).toBe(true);
    expect(json.attempt.status).toBe("simulated");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("le corps ne peut pas forcer une fenêtre : seul le store compte", async () => {
    setAppEnv(true);
    const res = await POST(req("/api/outreach", { ...BODY, inbound: { receivedAt: new Date().toISOString() } }));
    const json = (await res.json()) as { attempt: { status: string } };
    expect(json.attempt.status).toBe("blocked");
  });

  it("username ou texte invalide : 400", async () => {
    setAppEnv(true);
    expect((await POST(req("/api/outreach", { ...BODY, username: "" }))).status).toBe(400);
    expect((await POST(req("/api/outreach", { ...BODY, text: "   " }))).status).toBe(400);
  });
});

describe("POST /api/outreach/resolve", () => {
  beforeEach(() => resetStore());
  afterEach(() => {
    clearAppEnv();
    resetStore();
  });

  it("indique l'attente sans fenêtre, et l'envoi API avec une fenêtre ouverte", async () => {
    setAppEnv(false);
    const waiting = (await (await resolvePOST(req("/api/outreach/resolve", { username: "hamza_dev" }))).json()) as {
      routing: { kind: string; route: string };
      hasInbound: boolean;
    };
    expect(waiting.routing).toMatchObject({ kind: "blocked", route: "waiting_inbound_ig_me" });
    expect(waiting.hasInbound).toBe(false);

    getStore().recordInbound("hamza_dev", "igsid_42", new Date().toISOString());
    const open = (await (await resolvePOST(req("/api/outreach/resolve", { username: "hamza_dev" }))).json()) as {
      routing: { kind: string; route: string };
      hasInbound: boolean;
    };
    expect(open.routing).toMatchObject({ kind: "automatic", route: "meta_api_24h_or_id" });
    expect(open.hasInbound).toBe(true);
  });
});
