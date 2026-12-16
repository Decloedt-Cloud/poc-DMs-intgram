import { decryptSecret, parseEncryptionKey } from "./crypto";

/** Variables d'application lues depuis l'environnement (jamais de token ici). */
export const APP_ENV_VARS = [
  "META_GRAPH_VERSION",
  "META_APP_SECRET",
  "META_TOKEN_ENCRYPTION_KEY",
] as const;

export type MetaConfig = {
  graphVersion: string;
  appSecret: string;
  pageAccessToken: string;
  igUserId: string;
  pageId: string;
  sandbox: boolean;
};

/** Compte connecté tel qu'il est stocké : token chiffré. */
export type StoredConnection = {
  page_id: string;
  ig_user_id: string;
  token_enc: string;
};

export type ConfigResult =
  | { ok: true; config: MetaConfig }
  | { ok: false; missing: string[] };

function isSet(env: NodeJS.ProcessEnv, name: string): boolean {
  const value = env[name];
  return typeof value === "string" && value.trim() !== "";
}

/**
 * Configuration pour appeler Meta : variables d'application + compte connecté.
 * Les variables META_PAGE_* ne sont plus utilisées : le token vient de la
 * connexion Facebook Login, stocké chiffré dans SQLite.
 * Ne renvoie que des noms de variables manquantes, jamais des valeurs.
 */
export function loadMetaConfig(
  env: NodeJS.ProcessEnv,
  connection: StoredConnection | undefined,
): ConfigResult {
  const missing: string[] = APP_ENV_VARS.filter((name) => !isSet(env, name));
  if (missing.length > 0) return { ok: false, missing: [...missing] };

  if (!connection) {
    return { ok: false, missing: ["connexion Instagram (bouton « Connecter Instagram »)"] };
  }

  const key = parseEncryptionKey(env.META_TOKEN_ENCRYPTION_KEY!);
  if (!key) {
    return { ok: false, missing: ["META_TOKEN_ENCRYPTION_KEY (format invalide : 32 octets en base64)"] };
  }

  const token = decryptSecret(connection.token_enc, key);
  if (token === null) {
    return {
      ok: false,
      missing: ["META_TOKEN_ENCRYPTION_KEY (le token enregistré ne peut pas être déchiffré : reconnectez Instagram)"],
    };
  }

  return {
    ok: true,
    config: {
      graphVersion: env.META_GRAPH_VERSION!.trim(),
      appSecret: env.META_APP_SECRET!.trim(),
      pageAccessToken: token,
      igUserId: connection.ig_user_id,
      pageId: connection.page_id,
      sandbox: (env.META_SANDBOX ?? "").trim().toLowerCase() === "true",
    },
  };
}
