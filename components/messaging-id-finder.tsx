"use client";

import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import type { MessagingIdResponse, SendDmResponse } from "@/lib/types";
import { useI18n } from "./i18n-provider";
import { CONNECTION_EVENT, type ConnectionStatus } from "./connection-card";
import OutreachPanel, { type Attempt as OutreachAttemptView } from "./outreach-panel";
import { OUTREACH_EVENT } from "@/lib/outreach-api";
import SearchCombobox from "./search-combobox";
import DirectLine, { type FailStage, type LineLabels, type LineNotice, type LineStage } from "./direct-line";
import { Avatar, BTN_GHOST, BTN_PRIMARY, Notice, formatWhen } from "./ui";

type ViewState =
  | { kind: "idle" }
  | { kind: "loading"; username: string }
  | { kind: "result"; username: string; response: MessagingIdResponse }
  | { kind: "error"; username: string; messageKey: string };

type SendState =
  | { kind: "idle" }
  | { kind: "sending" }
  | { kind: "done"; response: SendDmResponse };

type DeliveryValue = "unconfirmed" | "received" | "not_received";

type DbHistoryItem = {
  source: "single" | "campaign" | "manual" | "outreach";
  channel: string | null;
  created_at: string;
  username: string;
  text: string;
  status: string;
  message_id: string | null;
  sent_at: string | null;
};

type FoundResponse = Extract<MessagingIdResponse, { status: "found" }>;

const DM_MAX_BYTES = 1000;
/** Le compteur d'octets n'apparaît qu'au-delà de ce seuil. */
const COUNT_FROM_BYTES = 800;
const QUOTA_MAX = 2;
const QUOTA_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
/** Statuts qui consomment le quota (miroir indicatif de la règle serveur). */
const QUOTA_STATUSES = new Set(["sent", "uncertain", "queued", "sending"]);
const RECENT_LIMIT = 6;

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

/** Lectures réseau sans état React : le composant décide ensuite de ce qu'il affiche. */
async function readConnection(): Promise<ConnectionStatus | null> {
  try {
    const res = await fetch("/api/auth/status", { cache: "no-store" });
    const data = (await res.json()) as ConnectionStatus & { status: string };
    return { connected: data.connected, sandbox: data.sandbox, pageName: data.pageName, igUsername: data.igUsername };
  } catch {
    return null;
  }
}

async function readHistory(): Promise<DbHistoryItem[]> {
  try {
    const res = await fetch("/api/history", { cache: "no-store" });
    const data = (await res.json()) as { status: string; items?: DbHistoryItem[] };
    return data.status === "ok" ? (data.items ?? []) : [];
  } catch {
    return [];
  }
}

function subscribeOnline(callback: () => void): () => void {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

/** Envois récents vers ce créateur (hors DM préparés manuellement), sur 30 jours. */
function countRecentSends(items: DbHistoryItem[], username: string, now: number): number {
  const since = now - QUOTA_WINDOW_MS;
  const key = username.toLowerCase();
  return items.filter(
    (item) =>
      item.source !== "manual" &&
      item.username.toLowerCase() === key &&
      QUOTA_STATUSES.has(item.status) &&
      Date.parse(item.created_at) >= since,
  ).length;
}

/** État de la ligne directe à partir de la recherche, de l'envoi et de la réception. */
function lineState(
  view: ViewState,
  send: SendState,
  delivery: DeliveryValue,
): { stage: LineStage; failStage?: FailStage; notice?: LineNotice } {
  // Pas de messaging_id ou compte hors liste de test : l'envoi automatique est bloqué.
  if (view.kind === "result" && view.response.status === "not_available") return { stage: "blocked" };
  if (view.kind !== "result" || view.response.status !== "found") return { stage: "idle" };
  if (send.kind === "sending") return { stage: "sending" };
  if (send.kind === "done") {
    const response = send.response;
    if (response.status === "sent") {
      if (delivery === "received") return { stage: "confirmed" };
      if (delivery === "not_received") return { stage: "failed", failStage: "delivery" };
      return { stage: "accepted" };
    }
    if (response.status === "timeout") return { stage: "ready" };
    return { stage: "failed", failStage: "sending" };
  }
  return { stage: "ready" };
}

export default function MessagingIdFinder() {
  const { t, lang } = useI18n();
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
  const [input, setInput] = useState("");
  const [view, setView] = useState<ViewState>({ kind: "idle" });
  const [dbHistory, setDbHistory] = useState<DbHistoryItem[] | null>(null);
  const [outreachAttempt, setOutreachAttempt] = useState<OutreachAttemptView | null>(null);
  const [clock, setClock] = useState(0);
  const [copied, setCopied] = useState(false);
  const [messageText, setMessageText] = useState("");
  const [send, setSend] = useState<SendState>({ kind: "idle" });
  const [delivery, setDelivery] = useState<DeliveryValue>("unconfirmed");
  const [connection, setConnection] = useState<ConnectionStatus | null>(null);

  // Statut de connexion : chargé au montage et relu quand le compte change.
  useEffect(() => {
    let active = true;
    const apply = (next: ConnectionStatus | null) => {
      if (active) setConnection(next);
    };
    readConnection().then(apply);
    const onChange = () => {
      void readConnection().then(apply);
    };
    window.addEventListener(CONNECTION_EVENT, onChange);
    return () => {
      active = false;
      window.removeEventListener(CONNECTION_EVENT, onChange);
    };
  }, []);

  // Après un envoi outreach (email ou Instagram) : recharger ACTIVITÉ.
  useEffect(() => {
    const onOutreach = () => {
      void readHistory().then((items) => setDbHistory(items));
    };
    window.addEventListener(OUTREACH_EVENT, onOutreach);
    return () => window.removeEventListener(OUTREACH_EVENT, onOutreach);
  }, []);

  // Historique SQLite : chargé au montage.
  useEffect(() => {
    let active = true;
    readHistory().then((items) => {
      if (!active) return;
      setDbHistory(items);
      setClock(Date.now());
    });
    return () => {
      active = false;
    };
  }, []);

  async function search(rawUsername: string) {
    const trimmed = rawUsername.trim();
    if (trimmed === "") return;

    setCopied(false);
    setSend({ kind: "idle" });
    setDelivery("unconfirmed");
    setOutreachAttempt(null);
    setView({ kind: "loading", username: trimmed });

    let response: MessagingIdResponse;
    try {
      const res = await fetch("/api/messaging-id", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: trimmed }),
        cache: "no-store",
      });
      response = (await res.json()) as MessagingIdResponse;
    } catch {
      setView({ kind: "error", username: trimmed, messageKey: "search.serverError" });
      return;
    }

    setView({ kind: "result", username: trimmed, response });
  }

  async function sendMessage(username: string) {
    setSend({ kind: "sending" });
    setDelivery("unconfirmed");
    let response: SendDmResponse;
    try {
      const res = await fetch("/api/send-dm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, text: messageText }),
        cache: "no-store",
      });
      response = (await res.json()) as SendDmResponse;
    } catch {
      response = {
        status: "send_error",
        message: t("send.networkError"),
        code: null,
        error_subcode: null,
        fbtrace_id: null,
      };
    }
    setSend({ kind: "done", response });
    void readHistory().then((items) => {
      setDbHistory(items);
      setClock(Date.now());
    });
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void search(input);
  }

  async function copyMessagingId(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const activeUsername = view.kind === "idle" ? null : view.username;
  const found = view.kind === "result" && view.response.status === "found" ? view.response : null;
  const now = useMemo(() => new Date(clock), [clock]);
  const textBytes = byteLength(messageText.trim());
  const sends = activeUsername && dbHistory ? countRecentSends(dbHistory, activeUsername, clock) : 0;
  const remaining = Math.max(0, QUOTA_MAX - sends);
  const quotaReached = dbHistory !== null && activeUsername !== null && remaining === 0;
  const canSend =
    found !== null &&
    online &&
    connection?.connected === true &&
    messageText.trim() !== "" &&
    textBytes <= DM_MAX_BYTES &&
    send.kind !== "sending" &&
    dbHistory !== null &&
    remaining > 0;

  const creatorItems = useMemo(() => {
    if (!dbHistory || !activeUsername) return [];
    const key = activeUsername.toLowerCase();
    return dbHistory.filter((item) => item.username.toLowerCase() === key).slice(0, 20);
  }, [dbHistory, activeUsername]);

  const recents = useMemo(() => {
    if (!dbHistory) return [];
    const seen = new Set<string>();
    const list: DbHistoryItem[] = [];
    for (const item of dbHistory) {
      const key = item.username.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(item);
      if (list.length === RECENT_LIMIT) break;
    }
    return list;
  }, [dbHistory]);

  const line =
    view.kind === "result" && view.response.status === "not_available" && outreachAttempt
      ? outreachLine(outreachAttempt, t)
      : lineState(view, send, delivery);
  const lineLabels: LineLabels = {
    idle: t("line.idle"),
    blocked: t("line.blocked"),
    ready: t("line.ready"),
    sending: t("line.sending"),
    accepted: t("line.accepted"),
    confirmed: t("line.confirmed"),
    notSent: t("line.notSent"),
    notReceived: t("line.notReceived"),
  };
  const when = (iso: string | null) =>
    formatWhen(iso, lang, now, { today: t("time.today"), yesterday: t("time.yesterday") });

  function renderBody(): ReactNode {
    if (view.kind === "idle") {
      return (
        <div className="max-w-md space-y-2">
          <p className="font-display text-xl font-semibold text-ink">{t("home.idleTitle")}</p>
          <p className="text-muted">{t("home.idleText")}</p>
        </div>
      );
    }
    if (view.kind === "loading") {
      return (
        <div className="space-y-3" role="status">
          <div className="h-4 w-56 animate-pulse rounded bg-surface-2 motion-reduce:animate-none" />
          <p className="text-sm text-muted">{t("search.loading", { username: view.username })}</p>
        </div>
      );
    }
    if (view.kind === "error") {
      return <Notice tone="bad" title={t("search.error")}>{t(view.messageKey)}</Notice>;
    }
    return renderResult(view.response);
  }

  function renderResult(response: MessagingIdResponse): ReactNode {
    switch (response.status) {
      case "found":
        return renderComposer(response);
      case "not_available":
        return (
          <div className="space-y-6">
            <Notice tone="warn">
              <p>{t("manual.notAvailable")}</p>
            </Notice>
            <details className="group rounded-xl border border-line-soft">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-medium text-muted hover:text-ink">
                {t("details.title")}
                <span aria-hidden="true" className="transition duration-150 group-open:rotate-180">▾</span>
              </summary>
              <div className="space-y-3 border-t border-line-soft px-4 py-4 text-sm">
                <p className="text-muted">{t("search.notAvailableText")}</p>
                {response.availableUsernames !== undefined && (
                  <div>
                    <p className="font-medium text-ink">{t("search.availableTitle")}</p>
                    {response.availableUsernames.length === 0 ? (
                      <p className="mt-1 text-muted">{t("search.availableEmpty")}</p>
                    ) : (
                      <ul className="mt-1 flex flex-wrap gap-2 font-mono text-xs">
                        {response.availableUsernames.map((name) => (
                          <li key={name}>
                            <button
                              type="button"
                              onClick={() => {
                                setInput(name);
                                void search(name);
                              }}
                              className="min-h-11 rounded-lg bg-surface-2 px-3 py-2 text-ink transition duration-150 hover:bg-line-soft/60"
                            >
                              @{name}
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            </details>
            <OutreachPanel username={response.username} onAttempt={setOutreachAttempt} />
          </div>
        );
      case "invalid_username":
        return <Notice tone="bad" title={t("search.invalidTitle")}>{response.message}</Notice>;
      case "config_error":
        return <Notice tone="bad" title={t("search.configTitle")}>{response.message}</Notice>;
      case "meta_error":
        return (
          <Notice tone="bad" title={t("search.metaTitle")}>
            <p>{response.message}</p>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs text-muted">
              <dt>code</dt>
              <dd>{response.code ?? "—"}</dd>
              <dt>error_subcode</dt>
              <dd>{response.error_subcode ?? "—"}</dd>
              <dt>fbtrace_id</dt>
              <dd className="break-all">{response.fbtrace_id ?? "—"}</dd>
            </dl>
          </Notice>
        );
    }
  }

  function renderComposer(response: FoundResponse): ReactNode {
    return (
      <section aria-label={t("composer.label")} className="space-y-7">
        <div className="space-y-3">
          <label htmlFor="dm-text" className="text-sm font-medium text-muted">
            {t("composer.label")}
          </label>
          <textarea
            id="dm-text"
            value={messageText}
            onChange={(event) => setMessageText(event.target.value)}
            rows={5}
            placeholder={t("composer.placeholder")}
            className="min-h-36 w-full resize-y border-0 border-b border-line-soft bg-transparent pb-3 text-lg leading-relaxed text-ink placeholder:text-muted outline-none transition duration-150 focus:border-accent motion-reduce:transition-none"
          />
          {messageText.trim() !== "" && (
            <div className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("composer.preview")}</p>
              <p className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-surface-2 p-4 text-sm leading-relaxed text-ink">
                {messageText}
              </p>
            </div>
          )}
          {textBytes > COUNT_FROM_BYTES && (
            <p className={`text-xs ${textBytes > DM_MAX_BYTES ? "text-bad" : "text-warn"}`}>
              {t("send.bytes", { n: textBytes, max: DM_MAX_BYTES })}
            </p>
          )}
        </div>

        <QuotaMeter loaded={dbHistory !== null} remaining={remaining} />

        {quotaReached && <Notice tone="bad">{t("quota.reached")}</Notice>}
        {connection && !connection.connected && <Notice tone="warn">{t("send.connectFirst")}</Notice>}
        {send.kind === "done" && (
          <SendOutcome response={send.response} historyId={send.response.status === "sent" ? send.response.historyId : 0} delivery={delivery} onDelivery={setDelivery} />
        )}

        <div className="space-y-3 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-30 max-md:border-t max-md:border-line-soft max-md:bg-canvas max-md:px-4 max-md:py-3">
          <button
            type="button"
            disabled={!canSend}
            onClick={() => void sendMessage(response.username)}
            className={`${BTN_PRIMARY} w-full md:w-auto`}
          >
            {send.kind === "sending" ? t("send.sending") : t("send.sendTo", { username: response.username })}
          </button>
        </div>

        <TechnicalDetails
          messagingId={response.messagingId}
          copied={copied}
          onCopy={() => void copyMessagingId(response.messagingId)}
          sendResponse={send.kind === "done" ? send.response : null}
        />
      </section>
    );
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 pb-32 pt-8 sm:px-6 md:pb-14 lg:px-8">
      <header className="mb-8 max-w-2xl space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t("home.title")}</h1>
        <p className="text-muted">{t("home.subtitle")}</p>
      </header>

      {!online && (
        <div className="mb-6">
          <Notice tone="warn" title={t("offline.title")}>
            {t("offline.text")}
          </Notice>
        </div>
      )}

      <div className="grid gap-10 md:grid-cols-[260px_minmax(0,1fr)] md:gap-x-10 xl:grid-cols-[300px_minmax(0,1fr)_320px] xl:gap-x-12">
        {/* Colonne gauche : recherche et créateurs récents. */}
        <aside className="min-w-0 space-y-8">
          <form role="search" onSubmit={handleSubmit}>
            <SearchCombobox value={input} onChange={setInput} onSelect={(username) => { setInput(username); void search(username); }} />
          </form>

          <div className="space-y-3">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wide text-muted">{t("recent.title")}</h2>
            {dbHistory === null && <div className="h-14 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />}
            {dbHistory !== null && recents.length === 0 && <p className="text-sm text-muted">{t("recent.empty")}</p>}
            {recents.length > 0 && (
              <ul className="divide-y divide-line-soft">
                {recents.map((item) => (
                  <li key={item.username}>
                    <button
                      type="button"
                      onClick={() => {
                        setInput(item.username);
                        void search(item.username);
                      }}
                      className="flex min-h-14 w-full items-center gap-3 rounded-lg py-2 text-left transition duration-150 hover:bg-surface-2"
                    >
                      <Avatar label={item.username} size={36} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-ink">@{item.username}</span>
                        <span className="block truncate text-xs text-muted">{itemStatusLabel(item, t)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Centre : la ligne directe, puis le message. */}
        <section aria-labelledby="flow-title" className="min-w-0 space-y-10 md:row-span-2 xl:row-span-1">
          <h2 id="flow-title" className="sr-only">{t("home.flowTitle")}</h2>
          <DirectLine
            stage={line.stage}
            notice={line.notice}
            failStage={line.failStage}
            from={connection?.igUsername ?? "—"}
            to={activeUsername}
            labels={lineLabels}
          />
          <div aria-live="polite" className="min-w-0">
            {renderBody()}
          </div>
        </section>

        {/* Activité du créateur choisi, en chronologie. */}
        <aside aria-labelledby="activity-title" className="min-w-0 space-y-4 md:col-start-1 md:row-start-2 xl:col-start-3 xl:row-start-1">
          <h2 id="activity-title" className="font-display text-sm font-semibold uppercase tracking-wide text-muted">
            {t("activity.title")}
          </h2>
          {activeUsername === null && <p className="text-sm text-muted">{t("activity.pick")}</p>}
          {activeUsername !== null && dbHistory === null && <div className="h-24 animate-pulse rounded-xl bg-surface-2 motion-reduce:animate-none" />}
          {activeUsername !== null && dbHistory !== null && creatorItems.length === 0 && (
            <p className="text-sm text-muted">{t("activity.empty")}</p>
          )}
          {creatorItems.length > 0 && (
            <ol className="ml-1 space-y-5 border-l border-line-soft pl-5">
              {creatorItems.map((item, index) => (
                <li key={`${item.created_at}-${index}`} className="relative">
                  <span aria-hidden="true" className="absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full bg-accent" />
                  <p className="text-xs text-muted">{when(item.sent_at ?? item.created_at)}</p>
                  <p className="font-medium text-ink">{itemStatusLabel(item, t)}</p>
                  <p className="text-xs text-muted">{sourceLabel(item, t)}</p>
                  {item.text && <p className="mt-1 line-clamp-2 text-sm text-ink/90">{item.text}</p>}
                </li>
              ))}
            </ol>
          )}
        </aside>
      </div>
    </main>
  );
}

/**
 * Libellé d'un élément d'activité. Les tentatives d'outreach ont leurs propres statuts :
 * « Accepté par Meta » ne s'affiche que pour l'API Meta, jamais pour un email.
 */
function itemStatusLabel(item: DbHistoryItem, t: (key: string) => string): string {
  if (item.source !== "outreach") return t(`status.${item.status}`);
  return t(`outreach.status.${item.status}`);
}

/** Barre d`étape après un envoi hors Instagram : résultat réel, jamais « Accepté par Meta ». */
function outreachLine(
  attempt: OutreachAttemptView,
  t: (key: string) => string,
): { stage: LineStage; failStage?: FailStage; notice?: LineNotice } {
  if (attempt.status === "simulated") return { stage: "notice", notice: { tone: "info", text: t("line.noticeSimulated") } };
  // Envoi accepté par l'API : la barre passe à « Accepté par Meta ». Jamais « Réception confirmée » automatiquement.
  if (attempt.status === "accepted") return { stage: "accepted" };
  if (attempt.status === "failed") return { stage: "failed", failStage: "sending" };
  if (attempt.status === "waiting_interaction") {
    return { stage: "notice", notice: { tone: "warn", text: t("outreach.waiting.title") } };
  }
  if (attempt.status === "uncertain") {
    return { stage: "notice", notice: { tone: "warn", text: t("line.noticeUncertain") } };
  }
  return { stage: "blocked" };
}

function sourceLabel(item: DbHistoryItem, t: (key: string) => string): string {
  const source = item.source;
  if (source === "single") return t("history.source.single");
  if (source === "manual") return t("history.source.manual");
  // Préparation et envoi manuel d'un cold DM : pas un envoi automatique.
  if (source === "outreach" && item.channel === "manual") return t("history.source.manual");
  if (source === "outreach") return t("history.source.outreach");
  return t("history.source.campaign");
}

/** Quota affiché par deux segments : « 2 messages possibles avant une réponse ». */
function QuotaMeter({ loaded, remaining }: { loaded: boolean; remaining: number }) {
  const { t } = useI18n();
  if (!loaded) return <p className="text-sm text-muted">{t("common.loading")}</p>;
  if (remaining === 0) return null;
  const label = remaining >= QUOTA_MAX ? t("quota.two") : t("quota.one");
  return (
    <div className="space-y-2">
      <p className="text-sm text-ink">{label}</p>
      <div aria-hidden="true" className="flex gap-2">
        {Array.from({ length: QUOTA_MAX }, (_, index) => (
          <span key={index} className={`h-1.5 flex-1 rounded-full ${index < remaining ? "bg-accent" : "bg-surface-2"}`} />
        ))}
      </div>
    </div>
  );
}

/** Résultat d'envoi : « Accepté par Meta », puis confirmation manuelle de la réception. */
function SendOutcome({
  response,
  historyId,
  delivery,
  onDelivery,
}: {
  response: SendDmResponse;
  historyId: number;
  delivery: DeliveryValue;
  onDelivery: (value: DeliveryValue) => void;
}) {
  const { t } = useI18n();

  if (response.status === "sent") {
    return (
      <div className="space-y-4">
        <p className="font-display text-lg font-semibold text-ink">{t("send.sentTitle")}</p>
        <p className="text-sm text-muted">{t("send.notConfirmed")}</p>
        {response.recipientIdDiffers && <p className="text-xs text-warn">{t("send.recipientDiffers")}</p>}
        <DeliveryCheck key={historyId} historyId={historyId} value={delivery} onChange={onDelivery} />
      </div>
    );
  }

  if (response.status === "timeout") {
    return (
      <Notice tone="warn" title={t("send.timeoutTitle")}>
        {response.message}
      </Notice>
    );
  }

  const titleKey =
    response.status === "invalid_input"
      ? "send.invalidTitle"
      : response.status === "config_error"
        ? "search.configTitle"
        : response.status === "quota_reached"
          ? "send.quotaTitle"
          : response.status === "not_available"
            ? "send.notAvailableTitle"
            : response.status === "meta_error"
              ? "send.metaTitle"
              : "send.failTitle";

  return (
    <Notice tone="bad" title={t(titleKey)}>
      <p>{response.message}</p>
      {"error_subcode" in response && response.error_subcode !== null && (
        <p className="font-mono text-xs text-muted">
          code {response.code ?? "—"} · error_subcode {response.error_subcode}
          {response.fbtrace_id ? ` · fbtrace_id ${response.fbtrace_id}` : ""}
        </p>
      )}
    </Notice>
  );
}

/** Confirmation manuelle, faite par l'opérateur après vérification sur le téléphone du créateur. */
function DeliveryCheck({
  historyId,
  value,
  onChange,
}: {
  historyId: number;
  value: DeliveryValue;
  onChange: (value: DeliveryValue) => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function mark(next: "received" | "not_received") {
    setBusy(true);
    setFailed(false);
    try {
      const res = await fetch("/api/send-dm/delivery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: historyId, deliveryStatus: next }),
        cache: "no-store",
      });
      const data = (await res.json()) as { status: string };
      if (data.status === "ok") onChange(next);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm font-medium text-ink">{t("receipt.question")}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => void mark("received")} disabled={busy} className={`${BTN_GHOST} text-ok`}>
          {t("receipt.received")}
        </button>
        <button type="button" onClick={() => void mark("not_received")} disabled={busy} className={`${BTN_GHOST} text-bad`}>
          {t("receipt.notReceived")}
        </button>
      </div>
      <p className="text-xs text-muted">
        {t(value === "received" ? "send.delivery.received" : value === "not_received" ? "send.delivery.notReceived" : "send.delivery.unconfirmed")}
      </p>
      {failed && <p className="text-xs text-bad">{t("send.delivery.error")}</p>}
    </div>
  );
}

/** Identifiants Meta cachés par défaut, avec copie. */
function TechnicalDetails({
  messagingId,
  copied,
  onCopy,
  sendResponse,
}: {
  messagingId: string;
  copied: boolean;
  onCopy: () => void;
  sendResponse: SendDmResponse | null;
}) {
  const { t } = useI18n();
  return (
    <details className="group rounded-xl border border-line-soft">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-sm font-medium text-muted hover:text-ink">
        {t("details.title")}
        <span aria-hidden="true" className="transition duration-150 group-open:rotate-180">▾</span>
      </summary>
      <dl className="space-y-4 border-t border-line-soft px-4 py-4 font-mono text-xs">
        <div className="space-y-1.5">
          <dt className="text-muted">messaging_id</dt>
          <dd className="flex flex-wrap items-center gap-3">
            <code className="break-all text-ink">{messagingId}</code>
            <button type="button" onClick={onCopy} className={`${BTN_GHOST} min-h-9 px-3 text-xs`}>
              {copied ? t("search.copied") : t("search.copy")}
            </button>
          </dd>
        </div>
        {sendResponse && "messageId" in sendResponse && (
          <>
            <div>
              <dt className="text-muted">message_id</dt>
              <dd className="break-all text-ink">{sendResponse.messageId}</dd>
            </div>
            <div>
              <dt className="text-muted">HTTP</dt>
              <dd className="text-ink">{sendResponse.httpStatus}</dd>
            </div>
          </>
        )}
      </dl>
    </details>
  );
}