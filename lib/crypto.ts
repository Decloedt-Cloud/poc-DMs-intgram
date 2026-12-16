import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const VERSION = "v1";

/** Clé de 32 octets encodée en base64 (META_TOKEN_ENCRYPTION_KEY). */
export function parseEncryptionKey(keyBase64: string): Buffer | null {
  const key = Buffer.from(keyBase64.trim(), "base64");
  return key.length === 32 ? key : null;
}

/** Chiffre avec AES-256-GCM. Format : v1.iv.tag.ciphertext (base64). */
export function encryptSecret(plain: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(".");
}

/** Déchiffre ; renvoie null si le format est invalide, la clé fausse ou le contenu altéré. */
export function decryptSecret(payload: string, key: Buffer): string | null {
  const parts = payload.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;

  try {
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(parts[1], "base64"));
    decipher.setAuthTag(Buffer.from(parts[2], "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[3], "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    return null;
  }
}
