import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  process.env.POC_DB_PATH = ":memory:";
});

import { POST } from "@/app/api/messaging-id/route";
import { clearAppEnv, resetStore, seedConnection, setAppEnv } from "./helpers";

function req(body: unknown): Request {
  return new Request("http://localhost:4000/api/messaging-id", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

function mockMeta(body: unknown, status = 200) {
  const fetchMock = vi.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("POST /api/messaging-id", () => {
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

  it("renvoie found avec messagingId et sandbox=false", async () => {
    mockMeta({ data: [{ username: "johndoe", messaging_id: "9988" }] });
    const res = await POST(req({ username: "@JohnDoe" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "found",
      username: "johndoe",
      messagingId: "9988",
      sandbox: false,
    });
  });

  it("renvoie not_available sans messagingId", async () => {
    mockMeta({ data: [] });
    const res = await POST(req({ username: "johndoe" }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("not_available");
    expect(body.messagingId).toBeUndefined();
  });

  it("en mode test, renvoie les usernames de Meta quand le créateur est absent, sans token", async () => {
    setAppEnv(true);
    mockMeta({ data: [{ id: "1", username: "wayo_tester", messaging_id: "1" }] });
    const res = await POST(req({ username: "johndoe" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ status: "not_available", availableUsernames: ["wayo_tester"] });
    expect(JSON.stringify(body)).not.toContain("test-token-123");
  });

  it("renvoie meta_error avec les détails Meta", async () => {
    mockMeta(
      { error: { message: "Unsupported get request.", code: 100, error_subcode: 33, fbtrace_id: "XyZ" } },
      400,
    );
    const res = await POST(req({ username: "johndoe" }));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      status: "meta_error",
      message: "Unsupported get request.",
      code: 100,
      error_subcode: 33,
      fbtrace_id: "XyZ",
    });
  });

  it("renvoie invalid_username sans appeler Meta", async () => {
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "pas valide !" }));
    expect(res.status).toBe(400);
    expect((await res.json()).status).toBe("invalid_username");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renvoie config_error en nommant la variable manquante, sans valeur", async () => {
    delete process.env.META_APP_SECRET;
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe" }));
    const body = await res.json();
    expect(res.status).toBe(500);
    expect(body.status).toBe("config_error");
    expect(body.missing).toEqual(["META_APP_SECRET"]);
    expect(JSON.stringify(body)).not.toContain("test-secret");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("renvoie config_error si aucun compte Instagram n'est connecté", async () => {
    resetStore();
    const fetchMock = mockMeta({});
    const res = await POST(req({ username: "johndoe" }));
    const body = await res.json();
    expect(body.status).toBe("config_error");
    expect(body.missing[0]).toContain("connexion Instagram");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
