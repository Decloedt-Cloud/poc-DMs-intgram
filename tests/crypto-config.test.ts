import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, parseEncryptionKey } from "@/lib/crypto";
import { loadMetaConfig, type StoredConnection } from "@/lib/config";
import { isQuotaReached, quotaWindowStart, MAX_MESSAGES_PER_CREATOR } from "@/lib/quota";
import { TEST_KEY_B64 } from "./helpers";

const key = parseEncryptionKey(TEST_KEY_B64)!;
const otherKey = Buffer.alloc(32, 9);

describe("chiffrement des tokens (AES-256-GCM)", () => {
  it("déchiffre ce qui a été chiffré", () => {
    const enc = encryptSecret("EAA-secret-token", key);
    expect(decryptSecret(enc, key)).toBe("EAA-secret-token");
  });

  it("ne contient pas le texte en clair et change à chaque chiffrement", () => {
    const a = encryptSecret("EAA-secret-token", key);
    const b = encryptSecret("EAA-secret-token", key);
    expect(a).not.toContain("EAA-secret-token");
    expect(a).not.toBe(b);
  });

  it("renvoie null avec une mauvaise clé", () => {
    expect(decryptSecret(encryptSecret("x", key), otherKey)).toBeNull();
  });

  it("détecte une altération du contenu", () => {
    const enc = encryptSecret("abc", key);
    const parts = enc.split(".");
    const tampered = [parts[0], parts[1], parts[2], Buffer.from("zzzz").toString("base64")].join(".");
    expect(decryptSecret(tampered, key)).toBeNull();
  });

  it("refuse une clé qui ne fait pas 32 octets", () => {
    expect(parseEncryptionKey(Buffer.alloc(16).toString("base64"))).toBeNull();
  });
});

describe("loadMetaConfig", () => {
  const env = {
    META_GRAPH_VERSION: "v25.0",
    META_APP_SECRET: "app-secret",
    META_TOKEN_ENCRYPTION_KEY: TEST_KEY_B64,
    META_SANDBOX: "true",
  } as unknown as NodeJS.ProcessEnv;

  const connection: StoredConnection = {
    page_id: "P1",
    ig_user_id: "IG1",
    token_enc: encryptSecret("PAGE-TOKEN", key),
  };

  it("liste les variables d'application manquantes, sans valeur", () => {
    const result = loadMetaConfig({ META_APP_SECRET: "x" } as unknown as NodeJS.ProcessEnv, connection);
    expect(result).toEqual({ ok: false, missing: ["META_GRAPH_VERSION", "META_TOKEN_ENCRYPTION_KEY"] });
  });

  it("exige une connexion Instagram", () => {
    const result = loadMetaConfig(env, undefined);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.missing[0]).toContain("connexion Instagram");
  });

  it("construit la configuration à partir du compte connecté", () => {
    const result = loadMetaConfig(env, connection);
    expect(result).toEqual({
      ok: true,
      config: {
        graphVersion: "v25.0",
        appSecret: "app-secret",
        pageAccessToken: "PAGE-TOKEN",
        igUserId: "IG1",
        pageId: "P1",
        sandbox: true,
      },
    });
  });

  it("signale un token impossible à déchiffrer, sans l'afficher", () => {
    const result = loadMetaConfig({ ...env, META_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 9).toString("base64") }, connection);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(JSON.stringify(result)).not.toContain("PAGE-TOKEN");
  });
});

describe("limite par créateur", () => {
  it("bloque à partir de 2 messages", () => {
    expect(MAX_MESSAGES_PER_CREATOR).toBe(2);
    expect(isQuotaReached(1)).toBe(false);
    expect(isQuotaReached(2)).toBe(true);
  });

  it("fenêtre de 30 jours", () => {
    const now = new Date("2026-12-15T12:00:00.000Z");
    expect(quotaWindowStart(now)).toBe("2026-11-15T12:00:00.000Z");
  });
});
