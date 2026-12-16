"use client";

import { useEffect, useMemo, useState } from "react";
import { useI18n } from "./i18n-provider";
import { BTN_GHOST, BTN_PRIMARY, FIELD, Notice, formatWhen } from "./ui";

const MAX_BYTES = 1000;
const VARIABLE = "{{username}}";
const POLL_MS = 2000;

type Creator = { username: string };

type TestersResponse =
  | { status: "ok"; sandbox: boolean; creators: Creator[] }
  | { status: "config_error" | "meta_error" | "error"; message: string };

type InvitationStatus = "queued" | "sending" | "sent" | "failed" | "not_eligible" | "uncertain";

type Invitation = {
  username: string;
  status: InvitationStatus;
  attempts: number;
  next_attempt_at: string | null;
  message_id: string | null;
  sent_at: string | null;
  error_message: string | null;
  error_code: number | null;
  error_subcode: number | null;
  updated_at: string;
};

type CampaignStatusResponse =
  | { status: "ok"; invitations: Invitation[] }
  | { status: "not_found"; message: string };

const STATUS_TONE: Record<InvitationStatus, string> = {
  queued: "text-muted",
  sending: "text-accent",
  sent: "text-ink",
  failed: "text-bad",
  not_eligible: "text-warn",
  uncertain: "text-warn",
};

function byteLength(text: string): number {
  return new TextEncoder().encode(text).length;
}

function render(template: string, username: string): string {
  return template.split(VARIABLE).join(username);
}

/** Campagne de DM de partenariat vers les testeurs (sandbox) : statuts en direct. */
export default function CampaignPage() {
  const { t, lang } = useI18n();
  const [now, setNow] = useState<Date>(() => new Date(0));
  const [testers, setTesters] = useState<TestersResponse | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [template, setTemplate] = useState("");
  const [campaignId, setCampaignId] = useState<string | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const when = (iso: string | null) =>
    formatWhen(iso, lang, now, { today: t("time.today"), yesterday: t("time.yesterday") });

  useEffect(() => {
    let cancelled = false;
    fetch("/api/testers", { cache: "no-store" })
      .then((res) => res.json() as Promise<TestersResponse>)
      .then((data) => {
        if (!cancelled) {
          setNow(new Date());
          setTesters(data);
        }
      })
      .catch(() => {
        if (!cancelled) setTesters({ status: "error", message: t("campaign.testersError") });
      });
    return () => {
      cancelled = true;
    };
    // Chargement unique : la langue n'impacte pas la requête.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Actualisation toutes les 2 secondes tant qu'une campagne est affichée.
  useEffect(() => {
    if (!campaignId) return;
    let cancelled = false;

    const tick = async () => {
      try {
        const res = await fetch(`/api/campaigns/${campaignId}`, { cache: "no-store" });
        const data = (await res.json()) as CampaignStatusResponse;
        if (!cancelled && data.status === "ok") {
          setNow(new Date());
          setInvitations(data.invitations);
        }
      } catch {
        // Réessai au prochain cycle.
      }
    };

    void tick();
    const timer = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [campaignId]);

  const creators = useMemo<Creator[]>(
    () => (testers && testers.status === "ok" ? testers.creators : []),
    [testers],
  );
  const selectedList = useMemo(
    () => creators.map((c) => c.username).filter((u) => selected.has(u)),
    [creators, selected],
  );

  const previewUser = selectedList[0] ?? "exemple";
  const preview = render(template, previewUser);
  const previewBytes = byteLength(preview);
  const tooLongFor = selectedList.find((u) => byteLength(render(template, u)) > MAX_BYTES);
  const canSend = !submitting && selectedList.length > 0 && template.trim() !== "" && !tooLongFor;

  function toggle(username: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(username)) next.delete(username);
      else next.add(username);
      return next;
    });
  }

  function toggleAll() {
    setSelected((prev) => (prev.size === creators.length ? new Set() : new Set(creators.map((c) => c.username))));
  }

  async function send() {
    const count = selectedList.length;
    if (!window.confirm(t("campaign.confirm", { n: count }))) return;

    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch("/api/campaigns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ usernames: selectedList, text: template }),
        cache: "no-store",
      });
      const data = (await res.json()) as { status: string; campaignId?: string; message?: string };
      if (res.status === 202 && data.campaignId) {
        setInvitations([]);
        setCampaignId(data.campaignId);
      } else {
        setSubmitError(data.message ?? t("campaign.createError"));
      }
    } catch {
      setSubmitError(t("campaign.serverError"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-12 px-4 pb-16 pt-10 sm:px-6">
      <header className="max-w-2xl space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{t("campaign.title")}</h1>
        <p className="text-muted">{t("campaign.subtitle")}</p>
      </header>

      {testers === null && <p className="text-sm text-muted">{t("campaign.loading")}</p>}

      {testers && testers.status !== "ok" && <Notice tone="bad">{testers.message}</Notice>}

      {testers && testers.status === "ok" && (
        <>
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-semibold text-ink">{t("campaign.testers", { n: creators.length })}</h2>
              <button type="button" onClick={toggleAll} disabled={creators.length === 0} className={BTN_GHOST}>
                {selected.size === creators.length && creators.length > 0 ? t("campaign.deselectAll") : t("campaign.selectAll")}
              </button>
            </div>
            {creators.length === 0 ? (
              <p className="text-sm text-muted">{t("campaign.noTesters")}</p>
            ) : (
              <ul className="grid gap-1 sm:grid-cols-2">
                {creators.map((c) => (
                  <li key={c.username}>
                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 font-mono text-sm text-ink transition duration-150 hover:bg-surface-2">
                      <input
                        type="checkbox"
                        checked={selected.has(c.username)}
                        onChange={() => toggle(c.username)}
                        className="h-5 w-5 accent-accent"
                      />
                      @{c.username}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="space-y-5 border-t border-line-soft pt-10">
            <div className="space-y-2">
              <label htmlFor="campaign-text" className="text-sm font-medium text-muted">
                {t("campaign.messageLabel")}
              </label>
              <textarea
                id="campaign-text"
                value={template}
                onChange={(e) => setTemplate(e.target.value)}
                rows={4}
                placeholder={`Hello ${VARIABLE}, …`}
                className={`${FIELD} text-base`}
              />
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("campaign.preview", { username: previewUser })}</p>
              <p className="whitespace-pre-wrap break-words rounded-2xl rounded-tl-sm bg-surface-2 p-4 text-sm leading-relaxed text-ink">
                {preview || "—"}
              </p>
              <p className={`text-xs ${previewBytes > MAX_BYTES || tooLongFor ? "text-bad" : "text-muted"}`}>
                {t("campaign.bytesAfter", { n: previewBytes, max: MAX_BYTES })}
                {tooLongFor && ` · ${t("campaign.tooLong", { username: tooLongFor })}`}
              </p>
            </div>

            <button type="button" disabled={!canSend} onClick={() => void send()} className={`${BTN_PRIMARY} w-full sm:w-auto`}>
              {submitting ? t("campaign.creating") : t("campaign.sendTo", { n: selectedList.length })}
            </button>

            {submitError && <Notice tone="bad">{submitError}</Notice>}
          </section>

          {campaignId && (
            <section className="space-y-4 border-t border-line-soft pt-10">
              <h2 className="font-display text-lg font-semibold text-ink">{t("campaign.statusesTitle")}</h2>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="py-2 pr-3 font-medium">{t("campaign.col.creator")}</th>
                      <th className="py-2 pr-3 font-medium">{t("campaign.col.status")}</th>
                      <th className="py-2 pr-3 font-medium">message_id</th>
                      <th className="py-2 pr-3 font-medium">{t("campaign.col.sentAt")}</th>
                      <th className="py-2 pr-3 font-medium">{t("campaign.col.metaError")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {invitations.map((inv) => (
                      <tr key={inv.username} className="align-top">
                        <td className="py-3 pr-3 font-mono text-ink">@{inv.username}</td>
                        <td className="py-3 pr-3">
                          <span className={`inline-flex items-center gap-2 font-medium ${STATUS_TONE[inv.status]}`}>
                            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-current" />
                            {t(`status.${inv.status}`)}
                          </span>
                          {inv.status === "queued" && inv.next_attempt_at && (
                            <p className="mt-1 text-xs text-muted">{t("campaign.nextTry", { date: when(inv.next_attempt_at) })}</p>
                          )}
                          {inv.status === "uncertain" && <p className="mt-1 text-xs text-warn">{t("status.uncertainNote")}</p>}
                        </td>
                        <td className="py-3 pr-3 font-mono text-xs break-all text-muted">{inv.message_id ?? "—"}</td>
                        <td className="py-3 pr-3 text-xs text-muted">{when(inv.sent_at)}</td>
                        <td className="py-3 pr-3 text-xs text-bad">
                          {inv.error_message ?? "—"}
                          {inv.error_subcode !== null && <span className="block font-mono text-muted">subcode {inv.error_subcode}</span>}
                        </td>
                      </tr>
                    ))}
                    {invitations.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-3 text-muted">{t("campaign.waiting")}</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </main>
  );
}
