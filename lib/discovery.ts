// Recherche du profil professionnel via Business Discovery (API officielle, côté serveur).
import type { MetaConfig } from "./config";
import { callGraph, fetchMessagingId, type FetchLike, type GraphOutcome } from "./meta";

export type BusinessProfile = {
  username: string;
  name: string | null;
  profilePictureUrl: string | null;
  followersCount: number | null;
  mediaCount: number | null;
};

export type DiscoveryResult =
  | { kind: "found"; profile: BusinessProfile }
  | { kind: "not_found" }
  | { kind: "rate_limited" }
  | { kind: "permission_missing"; permission: string }
  | { kind: "error"; message: string };

/** Codes Meta de limite d'appels (throttling). */
export const RATE_LIMIT_CODES = [4, 17, 32, 613, 80001, 80002];
/** Codes Meta de permission manquante. */
export const PERMISSION_CODES = [10, 200, 210];
/** Permission supposée si Meta ne la nomme pas dans son message. */
export const DEFAULT_DISCOVERY_PERMISSION = "instagram_basic";

const KNOWN_PERMISSIONS = [
  "instagram_basic",
  "instagram_manage_insights",
  "pages_read_engagement",
  "pages_show_list",
  "pages_read_user_content",
  "business_management",
];

/** Nom de permission cité dans le message Meta, s'il y en a un connu. */
export function permissionFromMessage(message: string): string | null {
  const lower = message.toLowerCase();
  return KNOWN_PERMISSIONS.find((name) => lower.includes(name)) ?? null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value.trim() : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Lit la réponse business_discovery. Les champs manquants restent à null :
 * l'absence de nom ou de photo ne fait jamais échouer la recherche.
 */
export function parseBusinessDiscovery(json: unknown): BusinessProfile | null {
  if (typeof json !== "object" || json === null) return null;
  const raw = (json as Record<string, unknown>).business_discovery;
  if (typeof raw !== "object" || raw === null) return null;
  const item = raw as Record<string, unknown>;

  const username = asString(item.username);
  if (username === null) return null;

  return {
    username: username.toLowerCase(),
    name: asString(item.name),
    profilePictureUrl: asString(item.profile_picture_url),
    followersCount: asNumber(item.followers_count),
    mediaCount: asNumber(item.media_count),
  };
}

/** Traduit une erreur Meta en résultat de recherche. */
export function classifyDiscoveryError(error: {
  code: number | null;
  message: string;
  timedOut?: boolean;
}): DiscoveryResult {
  if (error.code !== null && RATE_LIMIT_CODES.includes(error.code)) {
    return { kind: "rate_limited" };
  }
  if (error.code !== null && PERMISSION_CODES.includes(error.code)) {
    return {
      kind: "permission_missing",
      permission: permissionFromMessage(error.message) ?? DEFAULT_DISCOVERY_PERMISSION,
    };
  }
  // Meta renvoie généralement « Invalid parameter » pour un compte personnel ou inexistant.
  if (error.code === 100) return { kind: "not_found" };
  return { kind: "error", message: error.message };
}

/**
 * Appelle GET /{IG_USER_ID}?fields=business_discovery.username(…){…}.
 * Le username doit déjà être validé (^[a-z0-9._]{1,30}$) avant l'appel.
 */
export async function lookupBusinessProfile(
  username: string,
  config: MetaConfig,
  fetchImpl?: FetchLike,
): Promise<DiscoveryResult> {
  const fields =
    `business_discovery.username(${username})` +
    "{username,name,profile_picture_url,followers_count,media_count}";

  const outcome: GraphOutcome = await callGraph(
    config,
    "GET",
    [config.igUserId],
    { fields },
    fetchImpl ?? ((input, init) => fetch(input, init)),
  );

  if (outcome.kind === "error") {
    if (outcome.timedOut || outcome.network) {
      return { kind: "error", message: "Meta n'a pas répondu. Réessayez plus tard." };
    }
    return classifyDiscoveryError(outcome);
  }

  const profile = parseBusinessDiscovery(outcome.json);
  return profile ? { kind: "found", profile } : { kind: "not_found" };
}

export type ProfileStatus = "found" | "not_found" | "permission_missing" | "error";

export type ProfileLookup = {
  username: string;
  profileStatus: ProfileStatus;
  profile: BusinessProfile | null;
  permission: string | null;
  /** true si un messaging_id existe (envoi automatique possible). null si inconnu. */
  dmAvailable: boolean | null;
  /** true si Meta a imposé une limite : rien n'est mis en cache. */
  rateLimited: boolean;
};

/**
 * Profil + disponibilité du DM automatique. Une limite Meta interrompt la
 * vérification (rateLimited) sans rien enregistrer.
 */
export async function resolveProfile(
  username: string,
  config: MetaConfig,
  fetchImpl?: FetchLike,
): Promise<ProfileLookup> {
  const discovery = await lookupBusinessProfile(username, config, fetchImpl);

  if (discovery.kind === "rate_limited") {
    return { username, profileStatus: "error", profile: null, permission: null, dmAvailable: null, rateLimited: true };
  }

  const dm = await fetchMessagingId(username, config, fetchImpl);
  const dmAvailable = dm.status === "found" ? true : dm.status === "not_available" ? false : null;

  switch (discovery.kind) {
    case "found":
      return { username, profileStatus: "found", profile: discovery.profile, permission: null, dmAvailable, rateLimited: false };
    case "not_found":
      return { username, profileStatus: "not_found", profile: null, permission: null, dmAvailable, rateLimited: false };
    case "permission_missing":
      return { username, profileStatus: "permission_missing", profile: null, permission: discovery.permission, dmAvailable, rateLimited: false };
    case "error":
      return { username, profileStatus: "error", profile: null, permission: null, dmAvailable, rateLimited: false };
  }
}
