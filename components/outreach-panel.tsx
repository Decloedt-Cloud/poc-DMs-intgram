"use client";

import { useEffect, useState } from "react";
import { useI18n } from "./i18n-provider";
import { BTN_GHOST, BTN_PRIMARY, FIELD, Notice } from "./ui";
import { copyText } from "@/lib/copy";
import { browserCopyDeps } from "@/lib/copy-browser";
import { WAYO_IG_LINK, type Routing } from "@/lib/outreach";
import { OUTREACH_EVENT, type OutreachResolveResponse, type OutreachSendResponse } from "@/lib/outreach-api";
import { isGreetingOnly, validateManualMessage } from "@/lib/manual-dm";

export type Attempt = Extract<OutreachSendResponse, { status: "ok" }>["attempt"];

const TEMPLATE_IDS = ["1", "2", "3"] as const;

async function postResolve(username: string): Promise<OutreachResolveResponse | null> {
  try {
    const res = await fetch("/api/outreach/resolve", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username }),
      cache: "no-store",
    });
    return (await res.json()) as OutreachResolveResponse;
  } catch {
    return null;
  }
}

/**
 * Envoi de DM Instagram uniquement. Deux cas : envoi via l'API (fenêtre de 24 h ou messaging_id),
 * ou attente du premier message du créateur via le lien ig.me. Aucun envoi à froid, aucun email.
 */
export default function OutreachPanel({
  username,
  onAttempt,
}: {
  username: string;
  onAttempt?: (attempt: Attempt) => void;
}) {
  const { t } = useI18n();
  const [resolved, setResolved] = useState<OutreachResolveResponse | null>(null);
  const [text, setText] = useState(`Bonjour ${username}, `);
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkCopy, setLinkCopy] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    let active = true;
    postResolve(username).then((data) => {
      if (active) setResolved(data);
    });
    return () => {
      active = false;
    };
  }, [username]);

  const routing: Routing | null = resolved?.status === "ok" ? resolved.routing : null;
  const sandbox = resolved?.status === "ok" && resolved.sandbox;
  const automatic = routing?.kind === "automatic";
  const validation = validateManualMessage(text);
  const greetingOnly = validation.ok && isGreetingOnly(text, username);
  // Le bouton reste actif dès qu'un message valide est saisi. Si l'envoi auto est impossible,
  // le serveur journalise un statut « blocked » (sans appel à Meta) et l'interface l'explique.
  const canSend = validation.ok && !greetingOnly && !sending;

  async function send() {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, text }),
        cache: "no-store",
      });
      const data = (await res.json()) as OutreachSendResponse;
      if (data.status === "ok") {
        setAttempt(data.attempt);
        onAttempt?.(data.attempt);
        window.dispatchEvent(new Event(OUTREACH_EVENT));
      } else {
        setError(data.message);
      }
    } catch {
      setError(t("outreach.networkError"));
    } finally {
      setSending(false);
    }
  }

  async function copyLink() {
    const outcome = await copyText(WAYO_IG_LINK, browserCopyDeps());
    setLinkCopy(outcome === "failed" ? "failed" : "copied");
  }

  return (
    <section aria-labelledby="outreach-title" className="space-y-5 border-t border-line-soft pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id="outreach-title" className="font-display text-lg font-semibold text-ink">
          {t("outreach.title")}
        </p>
        {sandbox && (
          <span className="rounded-full bg-warn/15 px-2.5 py-1 text-xs font-medium text-warn">
            {t("outreach.sandbox")}
          </span>
        )}
      </div>

      {routing === null && <p className="text-sm text-muted">{t("common.loading")}</p>}

      {automatic && (
        <Notice tone="info">
          <p>{t(`outreach.reason.${routing.reason}`)}</p>
        </Notice>
      )}

      {routing?.kind === "blocked" && (
        <Notice tone="warn" title={t("outreach.waiting.title")}>
          <p>{t("outreach.waiting.body")}</p>
        </Notice>
      )}

      {/* Lien à partager : le premier message du créateur ouvre la fenêtre de 24 h. */}
      <div className="space-y-2">
        <p className="text-sm font-medium text-muted">{t("outreach.linkLabel")}</p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input readOnly value={WAYO_IG_LINK} aria-label={t("outreach.linkLabel")} className={`${FIELD} font-mono text-xs`} />
          <button type="button" onClick={() => void copyLink()} className={BTN_GHOST}>
            {t("outreach.copyLink")}
          </button>
        </div>
        {linkCopy === "copied" && <p className="text-xs text-ok">{t("outreach.linkCopied")}</p>}
        {linkCopy === "failed" && <p className="text-xs text-warn">{t("outreach.linkCopyFailed")}</p>}
      </div>

      <div className="space-y-3">
        <div role="group" aria-label={t("manual.templates")} className="flex flex-wrap gap-2">
          {TEMPLATE_IDS.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => setText(t(`manual.tpl.${id}.text`))}
              className="min-h-9 rounded-full border border-line-soft px-3 text-xs font-medium text-ink transition duration-150 hover:border-accent hover:text-accent"
            >
              {t(`manual.tpl.${id}.label`)}
            </button>
          ))}
        </div>
        <label htmlFor="outreach-text" className="text-sm font-medium text-muted">
          {t("manual.messageLabel")}
        </label>
        <textarea
          id="outreach-text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={4}
          className={`${FIELD} text-sm`}
        />
        <p className={`text-xs ${validation.ok && !greetingOnly ? "text-muted" : "text-bad"}`}>
          {!validation.ok ? validation.message : greetingOnly ? t("manual.greetingOnly") : ""}
        </p>
        <div className="space-y-1">
          <p className="text-sm font-medium text-muted">{t("manual.preview")}</p>
          <p className="whitespace-pre-wrap break-words rounded-xl bg-surface-2 p-3 text-sm text-ink">{text}</p>
        </div>
      </div>

      <div className="space-y-2">
        <button type="button" onClick={() => void send()} disabled={!canSend} className={`${BTN_PRIMARY} w-full sm:w-auto`}>
          {sending ? t("outreach.sending") : t("outreach.sendDm")}
        </button>
        {routing?.kind === "blocked" && <p className="text-xs text-muted">{t("outreach.waiting.hint")}</p>}
        {attempt?.status === "blocked" && (
          <Notice tone="warn">
            <p role="status">{t("outreach.blockedClick", { username })}</p>
          </Notice>
        )}
      </div>

      {error && <p className="text-sm text-bad">{error}</p>}

      {attempt && (
        <div className="space-y-1 rounded-xl bg-surface-2 p-4 text-sm">
          <p className="font-medium text-ink">{t(`outreach.status.${attempt.status}`)}</p>
          {attempt.errorMessage && <p className="text-muted">{attempt.errorMessage}</p>}
        </div>
      )}
    </section>
  );
}
