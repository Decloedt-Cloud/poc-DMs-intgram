import { callGraph, redact, type FetchLike } from "./meta";
import type { MetaConfig } from "./config";
import type { LoginTarget } from "./facebook-login";

export type OAuthParams = {
  appId: string;
  appSecret: string;
  graphVersion: string;
};

/** Permissions exigées pour gérer la messagerie Instagram de partenariat. */
export const REQUIRED_SCOPES = [
  "instagram_creator_marketplace_messaging",
  "instagram_creator_marketplace_discovery",
  "instagram_basic",
  "pages_show_list",
  "pages_read_user_content",
  "pages_manage_metadata",
  "business_management",
] as const;

/**
 * URL de la boîte de connexion Meta.
 * - mode config : config_id (Facebook Login for Business) ;
 * - mode scope : scope=… et auth_type=rerequest, sans config_id.
 * Le state est toujours présent et doit être vérifié au retour.
 */
export function buildLoginUrl(
  params: OAuthParams & { login: LoginTarget; redirectUri: string; state: string },
): string {
  const base = new URLSearchParams({
    client_id: params.appId,
    response_type: "code",
    redirect_uri: params.redirectUri,
    state: params.state,
  });
  if (params.login.mode === "config") {
    base.set("config_id", params.login.configId);
  } else {
    base.set("auth_type", "rerequest");
    // Les virgules restent telles quelles, comme dans la liste des permissions de Meta.
    const scope = `scope=${REQUIRED_SCOPES.join(",")}`;
    return `https://www.facebook.com/${encodeURIComponent(params.graphVersion)}/dialog/oauth?${base.toString()}&${scope}`;
  }
  return `https://www.facebook.com/${encodeURIComponent(params.graphVersion)}/dialog/oauth?${base.toString()}`;
}

export type PermissionCheck =
  | { kind: "granted" }
  | { kind: "missing"; missing: string[] }
  | { kind: "error"; message: string };

/**
 * GET /me/permissions avec le token utilisateur : chaque permission exigée doit
 * être « granted ». Ne renvoie que des noms de permissions, jamais de token.
 */
export async function checkRequiredPermissions(
  userToken: string,
  graphVersion: string,
  appSecret: string,
  required: readonly string[] = REQUIRED_SCOPES,
  fetchImpl?: FetchLike,
): Promise<PermissionCheck> {
  const config: MetaConfig = {
    graphVersion,
    appSecret,
    pageAccessToken: userToken,
    igUserId: "",
    pageId: "",
    sandbox: false,
  };
  const outcome = await callGraph(
    config,
    "GET",
    ["me", "permissions"],
    {},
    fetchImpl ?? ((input, init) => fetch(input, init)),
  );
  if (outcome.kind === "error") {
    return { kind: "error", message: outcome.message };
  }

  const granted = new Set<string>();
  const data = (outcome.json as { data?: unknown }).data;
  if (Array.isArray(data)) {
    for (const raw of data) {
      if (typeof raw !== "object" || raw === null) continue;
      const item = raw as Record<string, unknown>;
      if (typeof item.permission === "string" && item.status === "granted") {
        granted.add(item.permission);
      }
    }
  }

  const missing = required.filter((name) => !granted.has(name));
  return missing.length === 0 ? { kind: "granted" } : { kind: "missing", missing };
}

export type OAuthResult<T> = { ok: true; value: T } | { ok: false; message: string };

async function getJson(url: URL, secrets: string[], fetchImpl: FetchLike): Promise<OAuthResult<unknown>> {
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, message: "Impossible de joindre Meta pendant la connexion." };
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return { ok: false, message: `Réponse Meta illisible (HTTP ${response.status}).` };
  }

  if (typeof json === "object" && json !== null && "error" in json) {
    const err = (json as { error?: { message?: unknown } }).error;
    const message = typeof err?.message === "string" ? err.message : "Erreur Meta inconnue.";
    return { ok: false, message: redact(message, secrets) };
  }
  if (!response.ok) {
    return { ok: false, message: `Meta a renvoyé une erreur HTTP ${response.status}.` };
  }
  return { ok: true, value: json };
}

/**
 * Échange le code contre un token utilisateur court, puis contre un token
 * longue durée (fb_exchange_token). Le secret d'app ne sort jamais du serveur.
 */
export async function exchangeCodeForLongLivedToken(
  params: OAuthParams & { code: string; redirectUri: string },
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<OAuthResult<string>> {
  const secrets = [params.appSecret];
  const base = `https://graph.facebook.com/${encodeURIComponent(params.graphVersion)}/oauth/access_token`;

  const shortUrl = new URL(base);
  shortUrl.search = new URLSearchParams({
    client_id: params.appId,
    client_secret: params.appSecret,
    redirect_uri: params.redirectUri,
    code: params.code,
  }).toString();
  const short = await getJson(shortUrl, secrets, fetchImpl);
  if (!short.ok) return short;
  const shortToken = (short.value as { access_token?: unknown }).access_token;
  if (typeof shortToken !== "string" || shortToken === "") {
    return { ok: false, message: "Meta n'a pas renvoyé de token utilisateur." };
  }

  const longUrl = new URL(base);
  longUrl.search = new URLSearchParams({
    grant_type: "fb_exchange_token",
    client_id: params.appId,
    client_secret: params.appSecret,
    fb_exchange_token: shortToken,
  }).toString();
  const long = await getJson(longUrl, secrets, fetchImpl);
  if (!long.ok) return long;
  const longToken = (long.value as { access_token?: unknown }).access_token;
  if (typeof longToken !== "string" || longToken === "") {
    return { ok: false, message: "Meta n'a pas renvoyé de token longue durée." };
  }

  return { ok: true, value: longToken };
}

export type PageOption = {
  id: string;
  name: string;
  accessToken: string;
  igUserId: string | null;
  igUsername: string | null;
};

/** Pages gérées par l'utilisateur, avec leur compte Instagram lié (s'il existe). */
export async function listManagedPages(
  userToken: string,
  graphVersion: string,
  appSecret: string,
  fetchImpl?: FetchLike,
): Promise<OAuthResult<PageOption[]>> {
  const config: MetaConfig = {
    graphVersion,
    appSecret,
    pageAccessToken: userToken,
    igUserId: "",
    pageId: "",
    sandbox: false,
  };
  const outcome = await callGraph(
    config,
    "GET",
    ["me", "accounts"],
    { fields: "id,name,access_token,instagram_business_account{id,username}" },
    fetchImpl ?? ((input, init) => fetch(input, init)),
  );
  if (outcome.kind === "error") {
    return { ok: false, message: outcome.message };
  }

  const data = (outcome.json as { data?: unknown }).data;
  const pages: PageOption[] = [];
  if (Array.isArray(data)) {
    for (const raw of data) {
      if (typeof raw !== "object" || raw === null) continue;
      const item = raw as Record<string, unknown>;
      if (typeof item.id !== "string" || typeof item.access_token !== "string") continue;
      const ig = item.instagram_business_account as Record<string, unknown> | undefined;
      pages.push({
        id: item.id,
        name: typeof item.name === "string" ? item.name : item.id,
        accessToken: item.access_token,
        igUserId: typeof ig?.id === "string" ? ig.id : null,
        igUsername: typeof ig?.username === "string" ? ig.username : null,
      });
    }
  }
  return { ok: true, value: pages };
}
