import { connection } from "next/server";
import { getStore } from "@/lib/db";
import { listTesterCreators } from "@/lib/creators";
import { loadConfigFromStore } from "@/lib/route-config";
import { SUGGEST_MIN_CHARS } from "@/lib/search-policy";
import type { SuggestionItem, SuggestionsResponse } from "@/lib/types";

const MAX_SUGGESTIONS = 8;
const TESTER_TTL_MS = 10 * 60 * 1000;

/** Testeurs Meta gardés 10 minutes en mémoire : évite un appel Meta à chaque frappe. */
let testerCache: { at: number; usernames: string[] } | null = null;

async function testerUsernames(config: Parameters<typeof listTesterCreators>[0]): Promise<string[]> {
  if (testerCache && Date.now() - testerCache.at < TESTER_TTL_MS) return testerCache.usernames;
  const result = await listTesterCreators(config);
  const usernames = result.ok ? result.creators.map((c) => c.username) : [];
  testerCache = { at: Date.now(), usernames };
  return usernames;
}

/** Trie : les noms qui commencent par la saisie d'abord, puis les autres. */
function rank(items: SuggestionItem[], query: string): SuggestionItem[] {
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    if (seen.has(item.username)) return false;
    seen.add(item.username);
    return true;
  });
  unique.sort((a, b) => {
    const aStarts = a.username.startsWith(query) ? 0 : 1;
    const bStarts = b.username.startsWith(query) ? 0 : 1;
    return aStarts - bStarts;
  });
  return unique.slice(0, MAX_SUGGESTIONS);
}

/**
 * Suggestions instantanées : comptes déjà cherchés (SQLite) et testeurs Meta.
 * Aucun appel à Meta pour la saisie elle-même ; aucun messaging_id n'est renvoyé.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  const headers = { "Cache-Control": "no-store" };

  const query = (new URL(request.url).searchParams.get("q") ?? "").trim().replace(/^@/, "").toLowerCase();
  const empty: SuggestionsResponse = { status: "ok", suggestions: [] };
  if (query !== "" && (query.length < SUGGEST_MIN_CHARS || !/^[a-z0-9._]+$/.test(query))) {
    return Response.json(empty, { headers });
  }

  const recent: SuggestionItem[] = getStore()
    .listRecentSearches(query, MAX_SUGGESTIONS)
    .map((username) => ({ username, source: "recent" as const }));

  let testers: SuggestionItem[] = [];
  const configResult = loadConfigFromStore();
  if (configResult.ok && configResult.config.sandbox) {
    testers = (await testerUsernames(configResult.config))
      .filter((username) => query === "" || username.includes(query))
      .map((username) => ({ username, source: "tester" as const }));
  }

  return Response.json(
    { status: "ok", suggestions: rank([...recent, ...testers], query) } satisfies SuggestionsResponse,
    { headers },
  );
}
