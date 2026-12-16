import { describe, expect, it } from "vitest";
import {
  computeAppSecretProof,
  fetchMessagingId,
} from "@/lib/meta";
import type { MetaConfig } from "@/lib/config";

const config: MetaConfig = {
  graphVersion: "v25.0",
  appSecret: "test-secret",
  pageAccessToken: "test-token-123",
  igUserId: "17841400000000000",
  pageId: "586649791188356",
  sandbox: false,
};

function fakeFetch(body: unknown, init: { status?: number } = {}) {
  const calls: string[] = [];
  const impl = async (input: string) => {
    calls.push(input);
    return new Response(JSON.stringify(body), {
      status: init.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { impl, calls };
}

describe("computeAppSecretProof", () => {
  it("correspond au vecteur de référence HMAC-SHA256", () => {
    // HMAC-SHA256(key = "key", message = "The quick brown fox jumps over the lazy dog")
    expect(
      computeAppSecretProof(
        "The quick brown fox jumps over the lazy dog",
        "key",
      ),
    ).toBe("f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8");
  });
});

describe("fetchMessagingId (mode normal)", () => {
  it("construit l'URL Graph avec les bons paramètres", async () => {
    const { impl, calls } = fakeFetch({ data: [] });
    await fetchMessagingId("johndoe", config, impl);

    const url = new URL(calls[0]);
    expect(url.origin + url.pathname).toBe(
      "https://graph.facebook.com/v25.0/17841400000000000/creator_marketplace_creators",
    );
    expect(url.searchParams.get("username")).toBe("johndoe");
    expect(url.searchParams.get("fields")).toBe("id,username,messaging_id");
    expect(url.searchParams.get("access_token")).toBe("test-token-123");
    expect(url.searchParams.get("appsecret_proof")).toBe(
      computeAppSecretProof("test-token-123", "test-secret"),
    );
  });

  it("retourne found pour data[0].messaging_id", async () => {
    const { impl } = fakeFetch({
      data: [{ id: "1", username: "johndoe", messaging_id: "9988776655" }],
    });
    expect(await fetchMessagingId("johndoe", config, impl)).toEqual({
      status: "found",
      username: "johndoe",
      messagingId: "9988776655",
    });
  });

  it("retourne found pour un objet direct", async () => {
    const { impl } = fakeFetch({ id: "1", username: "johndoe", messaging_id: "555" });
    expect(await fetchMessagingId("johndoe", config, impl)).toEqual({
      status: "found",
      username: "johndoe",
      messagingId: "555",
    });
  });

  it("retourne not_available quand messaging_id est absent", async () => {
    const { impl } = fakeFetch({ data: [{ id: "1", username: "johndoe" }] });
    expect(await fetchMessagingId("johndoe", config, impl)).toEqual({
      status: "not_available",
    });
  });

  it("retourne not_available quand data est vide (aucune invention)", async () => {
    const { impl } = fakeFetch({ data: [] });
    expect(await fetchMessagingId("johndoe", config, impl)).toEqual({
      status: "not_available",
    });
  });

  it("retourne meta_error avec code, subcode et fbtrace_id", async () => {
    const { impl } = fakeFetch(
      {
        error: {
          message: "Invalid OAuth access token.",
          type: "OAuthException",
          code: 190,
          error_subcode: 458,
          fbtrace_id: "AbCdEf123",
        },
      },
      { status: 400 },
    );
    expect(await fetchMessagingId("johndoe", config, impl)).toEqual({
      status: "meta_error",
      message: "Invalid OAuth access token.",
      code: 190,
      error_subcode: 458,
      fbtrace_id: "AbCdEf123",
    });
  });

  it("masque le token et le secret si Meta les renvoie dans un message", async () => {
    const { impl } = fakeFetch({
      error: {
        message: "Bad token test-token-123 with key test-secret",
        code: 100,
      },
    });
    const result = await fetchMessagingId("johndoe", config, impl);
    expect(result.status).toBe("meta_error");
    if (result.status !== "meta_error") return;
    expect(result.message).not.toContain("test-token-123");
    expect(result.message).not.toContain("test-secret");
    expect(result.code).toBe(100);
  });

  it("retourne meta_error en cas de timeout", async () => {
    const impl = async () => {
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    };
    expect(await fetchMessagingId("johndoe", config, impl)).toMatchObject({
      status: "meta_error",
      code: null,
    });
  });

  it("retourne meta_error si le réseau échoue", async () => {
    const impl = async () => {
      throw new TypeError("fetch failed");
    };
    const result = await fetchMessagingId("johndoe", config, impl);
    expect(result.status).toBe("meta_error");
  });
});

describe("fetchMessagingId (erreurs de token)", () => {
  it("traduit un token expiré (190/463) avec la marche à suivre", async () => {
    const { impl } = fakeFetch(
      {
        error: {
          message: "Error validating access token: Session has expired",
          code: 190,
          error_subcode: 463,
          fbtrace_id: "A83F",
        },
      },
      { status: 400 },
    );
    const result = await fetchMessagingId("johndoe", config, impl);
    expect(result).toMatchObject({
      status: "meta_error",
      code: 190,
      error_subcode: 463,
      fbtrace_id: "A83F",
    });
    if (result.status !== "meta_error") return;
    expect(result.message).toContain("a expiré");
    expect(result.message).toContain("Connecter Instagram");
  });
});

describe("fetchMessagingId (mode test / sandbox)", () => {
  const sandboxConfig: MetaConfig = { ...config, sandbox: true };

  it("appelle sans username et demande les mêmes champs", async () => {
    const { impl, calls } = fakeFetch({ data: [] });
    await fetchMessagingId("johndoe", sandboxConfig, impl);

    const url = new URL(calls[0]);
    expect(url.searchParams.has("username")).toBe(false);
    expect(url.searchParams.get("fields")).toBe("id,username,messaging_id");
  });

  it("trouve le username exact sans tenir compte de la casse", async () => {
    const { impl } = fakeFetch({
      data: [
        { id: "1", username: "other", messaging_id: "111" },
        { id: "2", username: "FetTah_Allam", messaging_id: "8711832272247370" },
      ],
    });
    expect(await fetchMessagingId("fettah_allam", sandboxConfig, impl)).toEqual({
      status: "found",
      username: "fettah_allam",
      messagingId: "8711832272247370",
    });
  });

  it("ne renvoie pas un username proche (pas de correspondance partielle)", async () => {
    const { impl } = fakeFetch({
      data: [{ id: "1", username: "fettah_allam_2", messaging_id: "999" }],
    });
    expect(await fetchMessagingId("fettah_allam", sandboxConfig, impl)).toEqual({
      status: "not_available",
      availableUsernames: ["fettah_allam_2"],
    });
  });

  it("renvoie not_available avec les usernames reçus de Meta si le username est absent", async () => {
    const { impl } = fakeFetch({
      data: [
        { id: "1", username: "autre", messaging_id: "999" },
        { id: "2", username: "autre", messaging_id: "998" },
        { id: "3", username: "Wayo_Test", messaging_id: "" },
      ],
    });
    expect(await fetchMessagingId("johndoe", sandboxConfig, impl)).toEqual({
      status: "not_available",
      availableUsernames: ["autre", "Wayo_Test"],
    });
  });

  it("ne renvoie jamais le token dans le résultat, même en mode test", async () => {
    const { impl, calls } = fakeFetch({
      data: [{ id: "1", username: "autre", messaging_id: "999" }],
    });
    const result = await fetchMessagingId("johndoe", sandboxConfig, impl);
    expect(calls[0]).toContain("access_token=");
    expect(JSON.stringify(result)).not.toContain(sandboxConfig.pageAccessToken);
    expect(JSON.stringify(result)).not.toContain(sandboxConfig.appSecret);
  });
});
