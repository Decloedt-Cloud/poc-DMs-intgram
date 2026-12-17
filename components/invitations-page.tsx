"use client";

import { useMemo, useState } from "react";
import { useI18n } from "./i18n-provider";
import { BTN_GHOST, BTN_PRIMARY, FIELD, Notice } from "./ui";
import { useInvitationsFeed, undoLastAction, type FeedData } from "./use-invitations-feed";
import { normalizeUsername } from "@/lib/username";
import { parseBatch, progressIndex, PROGRESS_STEPS, renderTemplate, validateMessage } from "@/lib/invitations";
import type { Invitation } from "@/lib/store";

type Draft = { key: number; username: string | null; rawInput: string; detail: string; message: string };

let draftCounter = 0;

function buildDrafts(lines: { raw: string; detail: string }[], template: string): Draft[] {
  return lines.map((line) => {
    const name = normalizeUsername(line.raw);
    const username = name.ok ? name.username : null;
    return {
      key: ++draftCounter,
      username,
      rawInput: line.raw,
      detail: line.detail,
      message: username ? renderTemplate(template, { username, detail: line.detail }) : "",
    };
  });
}

/** Raison de refus d'un brouillon (ou null si valide), avec la même logique que le serveur. */
function draftProblem(draft: Draft): string | null {
  if (!draft.username) return "add.reject.invalid_username";
  const check = validateMessage(draft.message, draft.username);
  if (check.ok) return null;
  return check.reason === "empty" ? "add.reject.empty_message" : `add.reject.${check.reason}`;
}

/** Ligne de progression : Prêt -> Ouvert sur le téléphone -> Envoyé -> A répondu. */
function ProgressLine({ status, label }: { status: Invitation["status"]; label: string }) {
  const { t } = useI18n();
  const reached = progressIndex(status);
  if (reached < 0) {
    return <span className="text-xs text-muted">{t(`status.${status}`)}</span>;
  }
  return (
    <ol aria-label={label} className="flex flex-wrap gap-1.5 text-xs">
      {PROGRESS_STEPS.map((step, index) => (
        <li
          key={step}
          aria-current={index === reached ? "step" : undefined}
          className={`rounded-full px-2 py-0.5 ${
            index <= reached ? "bg-accent-strong/15 font-medium text-ink" : "bg-surface-2 text-muted"
          }`}
        >
          {index < reached ? "✓ " : ""}
          {t(`status.${step}`)}
        </li>
      ))}
    </ol>
  );
}

function StatsBar({ data }: { data: FeedData }) {
  const { t } = useI18n();
  const { stats } = data;
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <div className="rounded-xl bg-surface-2 p-4">
        <dt className="text-xs text-muted">{t("stats.sentToday")}</dt>
        <dd className="font-display text-2xl font-semibold text-ink">{stats.sentToday}</dd>
      </div>
      <div className="rounded-xl bg-surface-2 p-4">
        <dt className="text-xs text-muted">{t("stats.replyRate")}</dt>
        <dd className="font-display text-2xl font-semibold text-ink">{stats.replyRate} %</dd>
        <dd className="text-xs text-muted">
          {t("stats.replyRate.detail", { replied: stats.replied, contacted: stats.contacted })}
        </dd>
      </div>
    </dl>
  );
}

export default function InvitationsPage() {
  const { t } = useI18n();
  const { data, failed, refresh } = useInvitationsFeed(2000);

  const [campaign, setCampaign] = useState("");
  const [single, setSingle] = useState("");
  const [singleDetail, setSingleDetail] = useState("");
  const [batch, setBatch] = useState("");
  const [template, setTemplate] = useState(() => t("add.template.default"));
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "info" | "bad"; text: string; rejected?: string[] } | null>(null);

  const validDrafts = useMemo(() => drafts.filter((d) => draftProblem(d) === null), [drafts]);

  function prepare() {
    const lines = [
      ...(single.trim() ? [{ raw: single.trim(), detail: singleDetail.trim() }] : []),
      ...parseBatch(batch),
    ];
    setDrafts(buildDrafts(lines, template));
    setFeedback(null);
  }

  function updateDraft(key: number, message: string) {
    setDrafts((list) => list.map((d) => (d.key === key ? { ...d, message } : d)));
  }

  function removeDraft(key: number) {
    setDrafts((list) => list.filter((d) => d.key !== key));
  }

  async function invite() {
    if (validDrafts.length === 0 || submitting) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          campaign: campaign.trim() || t("add.campaign"),
          items: validDrafts.map((d) => ({ raw: d.username, message: d.message })),
        }),
        cache: "no-store",
      });
      const json = (await res.json()) as {
        status: string;
        created?: number;
        results?: ({ ok: true } | { ok: false; input: string; reason: string })[];
      };
      if (json.status !== "ok" || !json.results) {
        setFeedback({ tone: "bad", text: t("add.error") });
        return;
      }
      const rejected = json.results.flatMap((r) =>
        r.ok ? [] : [`${r.input} : ${t(`add.reject.${r.reason}`)}`],
      );
      setFeedback({
        tone: rejected.length ? "bad" : "info",
        text: t("add.result.created", { count: json.created ?? 0 }),
        rejected: rejected.length ? rejected : undefined,
      });
      setDrafts([]);
      setSingle("");
      setSingleDetail("");
      setBatch("");
      refresh();
    } catch {
      setFeedback({ tone: "bad", text: t("error.network") });
    } finally {
      setSubmitting(false);
    }
  }

  async function undo() {
    const error = await undoLastAction();
    setFeedback(
      error
        ? { tone: "bad", text: t("action.undo.none") }
        : { tone: "info", text: t("action.undo.done") },
    );
    refresh();
  }

  return (
    <main className="mx-auto w-full max-w-[1440px] flex-1 space-y-8 px-4 py-8 sm:px-6 lg:px-8">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">{t("home.title")}</h1>
        <p className="max-w-2xl text-sm text-muted">{t("home.subtitle")}</p>
      </header>

      {data && <StatsBar data={data} />}

      <section aria-labelledby="add-title" className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-5">
          <h2 id="add-title" className="font-display text-lg font-semibold text-ink">
            {t("add.single.label")}
          </h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1.5 text-sm text-muted">
              {t("add.campaign")}
              <input
                value={campaign}
                onChange={(e) => setCampaign(e.target.value)}
                placeholder={t("add.campaign.placeholder")}
                className={FIELD}
              />
            </label>
            <label className="space-y-1.5 text-sm text-muted">
              {t("add.single.username")}
              <input value={single} onChange={(e) => setSingle(e.target.value)} className={FIELD} />
            </label>
            <label className="space-y-1.5 text-sm text-muted sm:col-span-2">
              {t("add.single.detail")}
              <input value={singleDetail} onChange={(e) => setSingleDetail(e.target.value)} className={FIELD} />
            </label>
          </div>

          <label className="block space-y-1.5 text-sm text-muted">
            {t("add.batch.label")}
            <textarea value={batch} onChange={(e) => setBatch(e.target.value)} rows={5} className={`${FIELD} font-mono text-xs`} />
          </label>
          <p className="text-xs text-muted">{t("add.batch.help")}</p>

          <label className="block space-y-1.5 text-sm text-muted">
            {t("add.template.label")}
            <textarea value={template} onChange={(e) => setTemplate(e.target.value)} rows={4} className={`${FIELD} text-sm`} />
          </label>
          <p className="text-xs text-muted">{t("add.template.help")}</p>

          <button type="button" onClick={prepare} className={BTN_GHOST}>
            {t("add.prepare")}
          </button>
        </div>

        <div className="space-y-4">
          <h2 className="font-display text-lg font-semibold text-ink">{t("add.preview.title")}</h2>
          {drafts.length === 0 && <p className="text-sm text-muted">{t("add.preview.empty")}</p>}
          <ul className="space-y-3">
            {drafts.map((draft) => {
              const problem = draftProblem(draft);
              return (
                <li key={draft.key} className="space-y-2 rounded-xl bg-surface-2 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-mono text-sm text-ink">@{draft.username ?? draft.rawInput}</p>
                    <button type="button" onClick={() => removeDraft(draft.key)} className="text-xs text-muted underline">
                      ✕
                    </button>
                  </div>
                  <label className="sr-only" htmlFor={`draft-${draft.key}`}>
                    {t("add.preview.edit", { username: draft.username ?? draft.rawInput })}
                  </label>
                  <textarea
                    id={`draft-${draft.key}`}
                    value={draft.message}
                    onChange={(e) => updateDraft(draft.key, e.target.value)}
                    rows={3}
                    disabled={!draft.username}
                    className={`${FIELD} text-sm`}
                  />
                  {problem && <p className="text-xs text-bad">{t(problem)}</p>}
                </li>
              );
            })}
          </ul>

          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={invite} disabled={validDrafts.length === 0 || submitting} className={BTN_PRIMARY}>
              {t("add.invite")}
              {validDrafts.length > 0 ? ` (${validDrafts.length})` : ""}
            </button>
          </div>

          {feedback && (
            <Notice tone={feedback.tone}>
              <p role="status">{feedback.text}</p>
              {feedback.rejected && (
                <>
                  <p>{t("add.result.rejected", { count: feedback.rejected.length })}</p>
                  <ul className="list-disc pl-5 text-xs">
                    {feedback.rejected.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </>
              )}
            </Notice>
          )}
        </div>
      </section>

      <section aria-labelledby="queue-title" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="queue-title" className="font-display text-lg font-semibold text-ink">
            {t("queue.title")}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void undo()} className={BTN_GHOST}>
              {t("action.undo")}
            </button>
            {/* Téléchargement d'un fichier par la route API : ce n'est pas une page, Link ne convient pas. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/api/invitations/export" className={BTN_GHOST}>
              {t("export.csv")}
            </a>
          </div>
        </div>
        <p className="text-xs text-muted" aria-live="polite">
          {failed ? t("error.network") : t("queue.refresh")}
        </p>

        {data && data.invitations.length === 0 && <p className="text-sm text-muted">{t("queue.empty")}</p>}
        {data && data.invitations.length > 0 && (
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-left text-sm">
              <thead className="bg-surface-2 text-xs text-muted">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">{t("queue.col.creator")}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{t("queue.col.status")}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{t("queue.col.progress")}</th>
                </tr>
              </thead>
              <tbody>
                {data.invitations.map((row) => (
                  <tr key={row.id} className="border-t border-line-soft align-top">
                    <td className="px-4 py-3">
                      <p className="font-mono text-ink">@{row.username}</p>
                      <p className="text-xs text-muted">{row.campaign}</p>
                    </td>
                    <td className="px-4 py-3 text-ink">{t(`status.${row.status}`)}</td>
                    <td className="px-4 py-3">
                      <ProgressLine status={row.status} label={t("progress.label")} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
