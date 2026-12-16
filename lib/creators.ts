import type { MetaConfig } from "./config";
import {
  callGraph,
  extractMessagingId,
  type FetchLike,
} from "./meta";

export const MAX_LIST_PAGES = 20;

export type TesterCreator = { username: string; messagingId: string };

export type ListTestersResult =
  | { ok: true; creators: TesterCreator[] }
  | {
      ok: false;
      message: string;
      code: number | null;
      error_subcode: number | null;
      fbtrace_id: string | null;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Liste les créateurs ayant un messaging_id (parcours paginé, 20 pages max).
 * Les messaging_id restent côté serveur : seuls les usernames sont montrés
 * à l'interface.
 */
export async function listTesterCreators(
  config: MetaConfig,
  fetchImpl?: FetchLike,
): Promise<ListTestersResult> {
  const byUsername = new Map<string, TesterCreator>();
  let after: string | undefined;

  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const params: Record<string, string> = {
      fields: "id,username,messaging_id",
    };
    if (after) params.after = after;

    const outcome = await callGraph(
      config,
      "GET",
      [config.igUserId, "creator_marketplace_creators"],
      params,
      fetchImpl ?? ((input, init) => fetch(input, init)),
    );

    if (outcome.kind === "error") {
      return {
        ok: false,
        message: outcome.message,
        code: outcome.code,
        error_subcode: outcome.error_subcode,
        fbtrace_id: outcome.fbtrace_id,
      };
    }

    const json = isRecord(outcome.json) ? outcome.json : {};
    const data = Array.isArray(json.data) ? json.data : [];

    for (const item of data) {
      if (!isRecord(item) || typeof item.username !== "string") continue;
      const messagingId = extractMessagingId(item);
      if (messagingId === null) continue;
      const username = item.username.toLowerCase();
      if (!byUsername.has(username)) {
        byUsername.set(username, { username, messagingId });
      }
    }

    const paging = isRecord(json.paging) ? json.paging : {};
    const cursors = isRecord(paging.cursors) ? paging.cursors : {};
    const next = cursors.after;
    if (!paging.next || typeof next !== "string" || data.length === 0) break;
    after = next;
  }

  return { ok: true, creators: [...byUsername.values()] };
}
