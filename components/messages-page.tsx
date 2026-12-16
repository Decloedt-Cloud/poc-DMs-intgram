"use client";

import { useEffect, useState } from "react";
import { useI18n } from "./i18n-provider";
import { BTN_GHOST, Notice, formatWhen } from "./ui";

type Unavailable = {
  status: "unavailable";
  reason: "sandbox" | "meta";
  message: string;
  code: number | null;
  error_subcode: number | null;
  fbtrace_id: string | null;
};

type Conversation = { id: string; updated_time: string | null };
type Message = { id: string; created_time: string | null; from: string | null; message: string | null };

type ListResponse =
  | { status: "ok"; conversations: Conversation[] }
  | Unavailable
  | { status: "config_error" | "invalid_input"; message: string };

type MessagesResponse =
  | { status: "ok"; messages: Message[] }
  | Unavailable
  | { status: "config_error" | "invalid_input"; message: string };

function UnavailableBox({ data }: { data: Unavailable }) {
  const { t } = useI18n();
  return (
    <Notice tone="warn" title={data.reason === "sandbox" ? t("messages.unavailableTitle") : t("messages.error")}>
      <p>{data.message}</p>
      {data.reason === "meta" && (
        <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs text-muted">
          <dt>code</dt>
          <dd>{data.code ?? "—"}</dd>
          <dt>error_subcode</dt>
          <dd>{data.error_subcode ?? "—"}</dd>
          <dt>fbtrace_id</dt>
          <dd className="break-all">{data.fbtrace_id ?? "—"}</dd>
        </dl>
      )}
    </Notice>
  );
}

/** Conversations de partenariat et leurs messages (lecture seule). */
export default function MessagesPage() {
  const { t, lang } = useI18n();
  const [now, setNow] = useState<Date>(() => new Date(0));
  const [list, setList] = useState<ListResponse | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<MessagesResponse | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/conversations", { cache: "no-store" })
      .then((res) => res.json() as Promise<ListResponse>)
      .then((data) => {
        if (!cancelled) {
          setNow(new Date());
          setList(data);
        }
      })
      .catch(() => {
        if (!cancelled) setList({ status: "config_error", message: t("campaign.serverError") });
      });
    return () => {
      cancelled = true;
    };
    // Chargement unique au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(id: string) {
    setOpenId(id);
    setMessages(null);
    const res = await fetch(`/api/conversations/${encodeURIComponent(id)}/messages`, { cache: "no-store" });
    setNow(new Date());
    setMessages((await res.json()) as MessagesResponse);
  }

  const when = (iso: string | null) =>
    formatWhen(iso, lang, now, { today: t("time.today"), yesterday: t("time.yesterday") });

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 pb-16 pt-10 sm:px-6">
      <header className="max-w-2xl space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t("messages.title")}</h1>
        <p className="text-muted">{t("messages.subtitle")}</p>
      </header>

      {list === null && <p className="text-sm text-muted">{t("messages.loading")}</p>}

      {list && list.status === "unavailable" && <UnavailableBox data={list} />}
      {list && (list.status === "config_error" || list.status === "invalid_input") && (
        <Notice tone="bad">{list.message}</Notice>
      )}

      {list && list.status === "ok" && (
        <section className="space-y-2">
          {list.conversations.length === 0 ? (
            <p className="text-sm text-muted">{t("messages.empty")}</p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {list.conversations.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="break-all font-mono text-xs text-ink">{c.id}</p>
                    <p className="text-xs text-muted">{when(c.updated_time)}</p>
                  </div>
                  <button type="button" onClick={() => void open(c.id)} className={BTN_GHOST}>
                    {t("messages.open")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {openId && (
        <section className="space-y-4 border-t border-line-soft pt-10">
          <h2 className="font-display text-lg font-semibold text-ink">
            {t("messages.conversation")} <span className="font-mono text-xs text-muted">{openId}</span>
          </h2>
          {messages === null && <p className="text-sm text-muted">{t("common.loading")}</p>}
          {messages && messages.status === "unavailable" && <UnavailableBox data={messages} />}
          {messages && (messages.status === "config_error" || messages.status === "invalid_input") && (
            <Notice tone="bad">{messages.message}</Notice>
          )}
          {messages && messages.status === "ok" &&
            (messages.messages.length === 0 ? (
              <p className="text-sm text-muted">{t("messages.noMessages")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="py-2 pr-3 font-medium">{t("messages.col.from")}</th>
                      <th className="py-2 pr-3 font-medium">{t("messages.col.date")}</th>
                      <th className="py-2 pr-3 font-medium">{t("messages.col.message")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {messages.messages.map((m) => (
                      <tr key={m.id} className="align-top">
                        <td className="py-3 pr-3 font-mono text-xs text-muted">{m.from ?? "—"}</td>
                        <td className="py-3 pr-3 text-xs text-muted">{when(m.created_time)}</td>
                        <td className="py-3 pr-3 break-words text-ink">{m.message ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
        </section>
      )}
    </main>
  );
}
