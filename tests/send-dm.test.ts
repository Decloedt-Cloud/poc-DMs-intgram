import { describe, expect, it } from "vitest";
import { sendDm, validateDmText } from "@/lib/send-dm";
import type { MetaConfig } from "@/lib/config";

const config: MetaConfig = {
  graphVersion: "v25.0",
  appSecret: "test-secret",
  pageAccessToken: "test-token-123",
  igUserId: "17841400000000000",
  pageId: "586649791188356",
  sandbox: true,
};

function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = async (input: string, init?: RequestInit) => {
    calls.push({ url: input, init });
    return new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    });
  };
  return { impl, calls };
}

describe("validateDmText", () => {
  it("accepte un texte normal et le trim", () => {
    expect(validateDmText("  Bonjour  ")).toEqual({ ok: true, text: "Bonjour" });
  });

  it.each([[""], ["   \n\t "], [null], [42], [undefined]])(
    "rejette un texte vide ou non textuel : %j",
    (input) => {
      expect(validateDmText(input).ok).toBe(false);
    },
  );

  it("accepte exactement 1000 octets UTF-8", () => {
    // "é" = 2 octets : 500 caractères = 1000 octets
    expect(validateDmText("é".repeat(500))).toMatchObject({ ok: true });
  });

  it("rejette plus de 1000 octets UTF-8 (même si moins de 1000 caractères)", () => {
    const result = validateDmText("é".repeat(501));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain("1002 octets");
  });
});

describe("sendDm", () => {
  it("envoie le bon JSON à /{PAGE_ID}/messages avec folder partnership", async () => {
    const { impl, calls } = fakeFetch({ recipient_id: "123", message_id: "mid.abc" });
    const result = await sendDm("123", "Bonjour", config, impl);

    expect(result).toEqual({ status: "sent", messageId: "mid.abc", recipientId: "123", httpStatus: 200 });
    expect(calls).toHaveLength(1);

    const url = new URL(calls[0].url);
    expect(url.origin + url.pathname).toBe(
      "https://graph.facebook.com/v25.0/586649791188356/messages",
    );
    expect(url.searchParams.get("access_token")).toBe("test-token-123");
    expect(url.searchParams.get("appsecret_proof")).toMatch(/^[0-9a-f]{64}$/);

    expect(calls[0].init?.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      recipient: { id: "123" },
      message: { text: "Bonjour" },
      folder: "partnership",
    });
  });

  it.each([
    [2207092, "Ce créateur n'est pas inscrit au Creator Marketplace."],
    [2207093, "Ce créateur a plus de 250 000 followers : pas de DM de partenariat possible."],
    [2207094, "Limite atteinte : 250 créateurs contactés en 24 heures."],
    [2207095, "Limite atteinte : 2 messages à ce créateur en 30 jours."],
    [2207096, "Ce créateur a été trop sollicité et ne peut pas recevoir de message pour le moment."],
  ])("traduit error_subcode %i en français", async (subcode, expected) => {
    const { impl } = fakeFetch(
      { error: { message: "Meta raw", code: 100, error_subcode: subcode, fbtrace_id: "T1" } },
      400,
    );
    expect(await sendDm("123", "Bonjour", config, impl)).toEqual({
      status: "send_error",
      message: expected,
      code: 100,
      error_subcode: subcode,
      fbtrace_id: "T1",
      httpStatus: 400,
    });
  });

  it("garde le message Meta quand le subcode n'est pas connu", async () => {
    const { impl } = fakeFetch({
      error: { message: "Autre erreur", code: 10, error_subcode: 999, fbtrace_id: "T2" },
    });
    expect(await sendDm("123", "Bonjour", config, impl)).toMatchObject({
      status: "send_error",
      message: "Autre erreur",
    });
  });

  it("ne relance jamais après un timeout et signale que le DM peut être parti", async () => {
    let calls = 0;
    const impl = async () => {
      calls += 1;
      const err = new Error("aborted");
      err.name = "TimeoutError";
      throw err;
    };
    const result = await sendDm("123", "Bonjour", config, impl);
    expect(calls).toBe(1);
    expect(result.status).toBe("timeout");
    if (result.status === "timeout") {
      expect(result.message).toContain("peut-être été envoyé");
    }
  });

  it("renvoie send_error si Meta ne donne pas de message_id", async () => {
    const { impl } = fakeFetch({});
    expect(await sendDm("123", "Bonjour", config, impl)).toMatchObject({
      status: "send_error",
    });
  });

  it("ne fait jamais apparaître le token dans le message d'erreur", async () => {
    const { impl } = fakeFetch(
      { error: { message: "token test-token-123 invalide", code: 190 } },
      400,
    );
    const result = await sendDm("123", "Bonjour", config, impl);
    expect(JSON.stringify(result)).not.toContain("test-token-123");
  });
});
