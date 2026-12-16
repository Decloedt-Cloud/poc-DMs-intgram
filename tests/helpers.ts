import { encryptSecret, parseEncryptionKey } from "@/lib/crypto";
import { getStore } from "@/lib/db";

export const TEST_KEY_B64 = Buffer.alloc(32, 7).toString("base64");

/** Variables d'application minimales pour les appels Meta (fetch simulé). */
export function setAppEnv(sandbox: boolean): void {
  process.env.META_GRAPH_VERSION = "v25.0";
  process.env.META_APP_SECRET = "test-secret";
  process.env.META_TOKEN_ENCRYPTION_KEY = TEST_KEY_B64;
  process.env.META_SANDBOX = sandbox ? "true" : "false";
}

export const APP_ENV_KEYS = [
  "META_GRAPH_VERSION",
  "META_APP_SECRET",
  "META_TOKEN_ENCRYPTION_KEY",
  "META_SANDBOX",
  "META_APP_ID",
  "META_LOGIN_CONFIG_ID",
] as const;

export function clearAppEnv(): void {
  for (const key of APP_ENV_KEYS) delete process.env[key];
}

/** Enregistre un compte connecté dont le token est chiffré, comme le fait le flux OAuth. */
export function seedConnection(
  token = "test-token-123",
  pageId = "586649791188356",
  igUserId = "17841400000000000",
): void {
  const key = parseEncryptionKey(TEST_KEY_B64)!;
  getStore().saveConnection(
    {
      pageId,
      pageName: "Wayo Ads",
      igUserId,
      igUsername: "wayo.ads",
      tokenEnc: encryptSecret(token, key),
    },
    new Date().toISOString(),
  );
}

export function resetStore(): void {
  getStore().clearAll();
}
