import { createHmac } from "node:crypto";
import type { MetaConfig } from "./config";

export const META_TIMEOUT_MS = 10_000;

/** Erreurs de token (code 190) traduites en français, avec la marche à suivre. */
export const TOKEN_ERROR_MESSAGES: Record<number, string> = {
  463:
    "Le token d'accès a expiré. Générez un nouveau token (idéalement un token de System User sans expiration), reconnectez Instagram depuis l'accueil (« Connecter Instagram »).",
  467:
    "Le token d'accès est invalide ou a été révoqué. Générez-en un nouveau et reconnectez Instagram depuis l'accueil (« Connecter Instagram »).",
  460:
    "Le mot de passe du compte Facebook a changé, ce token n'est plus valide. Reconnectez Instagram depuis l'accueil (« Connecter Instagram »).",
};

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** HMAC-SHA256 (hex) du token, clé = META_APP_SECRET. */
export function computeAppSecretProof(token: string, appSecret: string): string {
  return createHmac("sha256", appSecret).update(token).digest("hex");
}

export type LookupResult =
  | { status: "found"; username: string; messagingId: string }
  | { status: "not_available"; availableUsernames?: string[] }
  | {
      status: "meta_error";
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
    };

export type GraphOutcome =
  | { kind: "ok"; json: unknown; httpStatus: number }
  | {
      kind: "error";
      timedOut: boolean;
      network?: boolean;
      message: string;
      code: number | null;
      error_subcode: number | null;
      httpStatus: number | null;
      fbtrace_id: string | null;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNullableNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function toNullableString(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** Retire le token et le secret de tout texte renvoyé à l'utilisateur. */
export function redact(text: string, secrets: string[]): string {
  return secrets.reduce(
    (acc, secret) => (secret ? acc.split(secret).join("[masqué]") : acc),
    text,
  );
}

/**
 * Appel générique à l'API Graph. Les paramètres d'authentification sont
 * ajoutés à l'URL ; `body` (JSON) est optionnel.
 * Ne lève jamais d'exception et ne journalise rien.
 */
export async function callGraph(
  config: MetaConfig,
  method: "GET" | "POST",
  pathSegments: string[],
  params: Record<string, string>,
  fetchImpl: FetchLike,
  body?: unknown,
): Promise<GraphOutcome> {
  const secrets = [config.pageAccessToken, config.appSecret];
  const appsecretProof = computeAppSecretProof(
    config.pageAccessToken,
    config.appSecret,
  );

  const path = [config.graphVersion, ...pathSegments]
    .map((segment) => encodeURIComponent(segment))
    .join("/");
  const url = new URL(`https://graph.facebook.com/${path}`);
  url.search = new URLSearchParams({
    ...params,
    access_token: config.pageAccessToken,
    appsecret_proof: appsecretProof,
  }).toString();

  const init: RequestInit = {
    method,
    cache: "no-store",
    signal: AbortSignal.timeout(META_TIMEOUT_MS),
  };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }

  const networkError = (timedOut: boolean): GraphOutcome => ({
    kind: "error",
    timedOut,
    network: true,
    httpStatus: null,
    message: timedOut
      ? "Meta n'a pas répondu dans le délai de 10 secondes."
      : "Impossible de joindre l'API Meta.",
    code: null,
    error_subcode: null,
    fbtrace_id: null,
  });

  let response: Response;
  try {
    response = await fetchImpl(url.toString(), init);
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return networkError(timedOut);
  }

  let json: unknown;
  try {
    json = await response.json();
  } catch {
    return {
      kind: "error",
      timedOut: false,
      httpStatus: response.status,
      message: `Réponse Meta illisible (HTTP ${response.status}).`,
      code: null,
      error_subcode: null,
      fbtrace_id: null,
    };
  }

  if (isRecord(json) && isRecord(json.error)) {
    const err = json.error;
    const code = toNullableNumber(err.code);
    const subcode = toNullableNumber(err.error_subcode);
    const friendly =
      code === 190 && subcode !== null ? TOKEN_ERROR_MESSAGES[subcode] : undefined;

    return {
      kind: "error",
      timedOut: false,
      httpStatus: response.status,
      message:
        friendly ??
        redact(
          toNullableString(err.message) ?? "Erreur inconnue renvoyée par Meta.",
          secrets,
        ),
      code,
      error_subcode: subcode,
      fbtrace_id: toNullableString(err.fbtrace_id),
    };
  }

  if (!response.ok) {
    return {
      kind: "error",
      timedOut: false,
      httpStatus: response.status,
      message: `Meta a renvoyé une erreur HTTP ${response.status}.`,
      code: null,
      error_subcode: null,
      fbtrace_id: null,
    };
  }

  return { kind: "ok", json, httpStatus: response.status };
}

/** Liste des objets créateurs : data[] , data{} ou objet direct. */
function extractCreators(json: unknown): Record<string, unknown>[] {
  if (!isRecord(json)) return [];
  if (Array.isArray(json.data)) return json.data.filter(isRecord);
  if (isRecord(json.data)) return [json.data];
  return [json];
}

/** Extrait un messaging_id exploitable, sans jamais en fabriquer un. */
export function extractMessagingId(
  creator: Record<string, unknown> | undefined,
): string | null {
  if (!creator) return null;
  const raw = creator.messaging_id;

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed === "" ? null : trimmed;
  }

  if (typeof raw === "number" && Number.isSafeInteger(raw)) {
    return String(raw);
  }

  return null;
}

/** Usernames distincts renvoyés par Meta (pour l'aide en mode test). */
function listUsernames(creators: Record<string, unknown>[]): string[] {
  const names = creators
    .map((c) => (typeof c.username === "string" ? c.username.trim() : ""))
    .filter((name) => name !== "");
  return [...new Set(names)].slice(0, 100);
}
/**
 * Cherche le messaging_id d'un username déjà normalisé.
 * - Mode normal : creator_marketplace_creators?username=...
 * - Mode test (META_SANDBOX=true) : liste sans username, puis correspondance
 *   exacte insensible à la casse dans data.
 */
export async function fetchMessagingId(
  username: string,
  config: MetaConfig,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<LookupResult> {
  const params: Record<string, string> = { fields: "id,username,messaging_id" };
  if (!config.sandbox) {
    params.username = username;
  }

  const outcome = await callGraph(
    config,
    "GET",
    [config.igUserId, "creator_marketplace_creators"],
    params,
    fetchImpl,
  );

  if (outcome.kind === "error") {
    return {
      status: "meta_error",
      message: outcome.message,
      code: outcome.code,
      error_subcode: outcome.error_subcode,
      fbtrace_id: outcome.fbtrace_id,
    };
  }

  const creators = extractCreators(outcome.json);
  const creator = config.sandbox
    ? creators.find(
        (c) =>
          typeof c.username === "string" &&
          c.username.toLowerCase() === username.toLowerCase(),
      )
    : creators[0];

  const messagingId = extractMessagingId(creator);
  if (messagingId === null) {
    if (!config.sandbox) return { status: "not_available" };
    // Mode test : on renvoie les usernames reçus de Meta (jamais le token).
    return { status: "not_available", availableUsernames: listUsernames(creators) };
  }

  return { status: "found", username, messagingId };
}
