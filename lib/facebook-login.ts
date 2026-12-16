import { timingSafeEqual } from "node:crypto";
import { parseEncryptionKey } from "./crypto";

export const STATE_COOKIE = "fb_oauth_state";
export const PENDING_TTL_MS = 15 * 60 * 1000;

/**
 * Deux façons de demander les autorisations à Meta :
 * - config : configuration Facebook Login for Business (config_id) ;
 * - scope  : liste de permissions demandée directement (scope), sans config_id.
 */
export type LoginTarget = { mode: "config"; configId: string } | { mode: "scope" };

export type LoginEnv = {
  appId: string;
  appSecret: string;
  graphVersion: string;
  login: LoginTarget;
  encryptionKey: Buffer;
};

/**
 * Variables nécessaires à la connexion ; liste des manquantes si besoin.
 * META_LOGIN_MODE vaut « config » par défaut (comportement d'origine).
 * META_LOGIN_CONFIG_ID n'est exigé qu'en mode config.
 */
export function readLoginEnv(
  env: NodeJS.ProcessEnv,
): { ok: true; value: LoginEnv } | { ok: false; missing: string[] } {
  const modeRaw = (env.META_LOGIN_MODE ?? "").trim().toLowerCase() || "config";
  if (modeRaw !== "config" && modeRaw !== "scope") {
    return { ok: false, missing: ["META_LOGIN_MODE (valeur attendue : config ou scope)"] };
  }

  const names = ["META_APP_ID", "META_APP_SECRET", "META_GRAPH_VERSION", "META_TOKEN_ENCRYPTION_KEY"];
  if (modeRaw === "config") names.push("META_LOGIN_CONFIG_ID");
  const missing = names.filter((n) => !(env[n] ?? "").trim());
  if (missing.length > 0) return { ok: false, missing };

  const encryptionKey = parseEncryptionKey(env.META_TOKEN_ENCRYPTION_KEY!);
  if (!encryptionKey) {
    return { ok: false, missing: ["META_TOKEN_ENCRYPTION_KEY (32 octets en base64)"] };
  }

  const login: LoginTarget =
    modeRaw === "config"
      ? { mode: "config", configId: env.META_LOGIN_CONFIG_ID!.trim() }
      : { mode: "scope" };

  return {
    ok: true,
    value: {
      appId: env.META_APP_ID!.trim(),
      appSecret: env.META_APP_SECRET!.trim(),
      graphVersion: env.META_GRAPH_VERSION!.trim(),
      login,
      encryptionKey,
    },
  };
}

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

/** Comparaison à temps constant de deux chaînes. */
export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

export function stateCookie(value: string): string {
  return `${STATE_COOKIE}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`;
}

export function clearStateCookie(): string {
  return `${STATE_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Redirection 302 vers l'accueil avec un code d'erreur lisible par l'interface. */
export function redirectHome(origin: string, query: string, cookie?: string): Response {
  const headers = new Headers({ Location: `${origin}/${query}` });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status: 302, headers });
}
