import type { MetaConfig } from "./config";
import { callGraph, type FetchLike } from "./meta";

export type ConversationItem = { id: string; updated_time: string | null };

export type MessageItem = {
  id: string;
  created_time: string | null;
  from: string | null;
  message: string | null;
};

export type ApiFailure = {
  message: string;
  code: number | null;
  error_subcode: number | null;
  fbtrace_id: string | null;
};

type Result<T> = { ok: true; value: T } | ({ ok: false } & ApiFailure);

function str(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

/** Conversations de partenariat de la Page (plateforme Instagram). */
export async function listConversations(
  config: MetaConfig,
  fetchImpl?: FetchLike,
): Promise<Result<ConversationItem[]>> {
  const outcome = await callGraph(
    config,
    "GET",
    [config.pageId, "conversations"],
    { platform: "instagram", folder: "partnership" },
    fetchImpl ?? ((input, init) => fetch(input, init)),
  );
  if (outcome.kind === "error") {
    return { ok: false, message: outcome.message, code: outcome.code, error_subcode: outcome.error_subcode, fbtrace_id: outcome.fbtrace_id };
  }

  const data = (outcome.json as { data?: unknown }).data;
  const items: ConversationItem[] = [];
  if (Array.isArray(data)) {
    for (const raw of data) {
      if (typeof raw !== "object" || raw === null) continue;
      const id = str((raw as Record<string, unknown>).id);
      if (id) items.push({ id, updated_time: str((raw as Record<string, unknown>).updated_time) });
    }
  }
  return { ok: true, value: items };
}

/** Messages d'une conversation. Champs demandés : id, created_time, from, to, message. */
export async function listConversationMessages(
  config: MetaConfig,
  conversationId: string,
  fetchImpl?: FetchLike,
): Promise<Result<MessageItem[]>> {
  const outcome = await callGraph(
    config,
    "GET",
    [conversationId, "messages"],
    { fields: "id,created_time,from,to,message" },
    fetchImpl ?? ((input, init) => fetch(input, init)),
  );
  if (outcome.kind === "error") {
    return { ok: false, message: outcome.message, code: outcome.code, error_subcode: outcome.error_subcode, fbtrace_id: outcome.fbtrace_id };
  }

  const data = (outcome.json as { data?: unknown }).data;
  const items: MessageItem[] = [];
  if (Array.isArray(data)) {
    for (const raw of data) {
      if (typeof raw !== "object" || raw === null) continue;
      const m = raw as Record<string, unknown>;
      const from = typeof m.from === "object" && m.from !== null ? (m.from as Record<string, unknown>) : null;
      const id = str(m.id);
      if (!id) continue;
      items.push({
        id,
        created_time: str(m.created_time),
        from: from ? str(from.username) ?? str(from.id) : null,
        message: str(m.message),
      });
    }
  }
  return { ok: true, value: items };
}
