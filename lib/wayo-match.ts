import { getStore } from "./db";
import { renderTemplate } from "./invitations";
import { sendParallelWave } from "./phone-batch";
import type { CreateResult } from "./store";
import { normalizeUsername } from "./username";

export const WAYO_TEMPLATE =
  "Bonjour {{username}}, nous sommes Wayo Ads. {{detail}} Seriez-vous intéressé(e) par une collaboration ?";

const MAX_CREATORS = 200;

export type MatchRequest = {
  campaign: string;
  send: boolean;
  items: { raw: string; message: string }[];
};

export type MatchParse =
  | { ok: true; request: MatchRequest }
  | { ok: false; code: "invalid_json" | "invalid_creators" };

/** Lit le lot renvoyé par le matching Wayo Ads : un créateur, avec message ou détail. */
export function parseMatchBody(body: unknown): MatchParse {
  if (!body || typeof body !== "object") return { ok: false, code: "invalid_json" };
  const payload = body as { campaign?: unknown; template?: unknown; send?: unknown; creators?: unknown };
  if (!Array.isArray(payload.creators) || payload.creators.length === 0 || payload.creators.length > MAX_CREATORS) {
    return { ok: false, code: "invalid_creators" };
  }
  const template =
    typeof payload.template === "string" && payload.template.trim() !== "" ? payload.template : WAYO_TEMPLATE;
  const items: { raw: string; message: string }[] = [];
  for (const entry of payload.creators) {
    if (!entry || typeof entry !== "object") return { ok: false, code: "invalid_creators" };
    const creator = entry as { username?: unknown; detail?: unknown; message?: unknown };
    if (typeof creator.username !== "string" || creator.username.trim() === "" || creator.username.length > 200) {
      return { ok: false, code: "invalid_creators" };
    }
    const detail = typeof creator.detail === "string" ? creator.detail.trim() : "";
    const normalized = normalizeUsername(creator.username);
    const username = normalized.ok ? normalized.username : creator.username.replace(/^@/, "");
    const message =
      typeof creator.message === "string" && creator.message.trim() !== ""
        ? creator.message
        : renderTemplate(template, { username, detail });
    items.push({ raw: creator.username, message });
  }
  const campaign =
    typeof payload.campaign === "string" && payload.campaign.trim() !== ""
      ? payload.campaign.trim().slice(0, 80)
      : "Wayo Ads";
  return {
    ok: true,
    request: { campaign, send: payload.send !== false, items },
  };
}

export function queuedIds(results: CreateResult[]): number[] {
  return results.flatMap((result) => (result.ok ? [result.id] : []));
}

let sendChain: Promise<void> = Promise.resolve();
let lastSendError: string | null = null;

export function getLastSendError(): string | null {
  return lastSendError;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Envoie la liste sur les téléphones branchés, un lot après l'autre. */
async function drain(ids: number[]): Promise<void> {
  let pending = [...ids];
  let guard = 0;
  while (pending.length > 0 && guard < 500) {
    guard += 1;
    const wave = await sendParallelWave(getStore(), new Date(), pending);
    if (!wave.ok && wave.code === "busy") {
      await sleep(2000);
      continue;
    }
    if (!wave.ok) {
      lastSendError = wave.message;
      return;
    }
    const blocked = wave.results.find((row) => !row.ok && row.message?.includes("paramètres de sécurité"));
    if (blocked?.message) {
      lastSendError = blocked.message;
      return;
    }
    const failed = wave.results.find((row) => !row.ok);
    if (failed?.message) lastSendError = failed.message;
    else lastSendError = null;
    pending = pending.filter((id) => getStore().getInvitation(id)?.status === "ready");
    if (wave.results.length === 0) return;
  }
}

/** Met l'envoi en file : un seul envoi à la fois, les appels suivants attendent. */
export function startMatchSend(ids: number[]): void {
  if (ids.length === 0) return;
  sendChain = sendChain.then(() => drain(ids)).catch((error: unknown) => {
    lastSendError = error instanceof Error ? error.message : String(error);
  });
}
