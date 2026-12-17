"use client";

import { useRef, useState } from "react";
import { useI18n } from "./i18n-provider";
import { BTN_GHOST, BTN_PRIMARY, Notice } from "./ui";
import { sendAction, sendAdbAction, undoLastAction, useInvitationsFeed } from "./use-invitations-feed";
import { validateMessage } from "@/lib/invitations";
import type { Invitation } from "@/lib/store";

/** Carte du créateur courant. Montée avec key=id : son état local repart à zéro à chaque créateur. */
function CurrentCard({
  invitation,
  position,
  total,
  onChanged,
  onError,
}: {
  invitation: Invitation;
  position: number;
  total: number;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const { t } = useI18n();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const [busy, setBusy] = useState(false);

  const username = invitation.username;
  const greeting = validateMessage(invitation.message, username);
  const copyBlocked = !greeting.ok && greeting.reason === "greeting_only";

  async function sendAdb() {
    if (busy) return;
    setBusy(true);
    const error = await sendAdbAction(invitation.id);
    setBusy(false);
    if (error) {
      onError(error === "network" ? t("error.network") : error);
      onChanged(); // Refresh to show the error message in the card if status changed to unreachable
      return;
    }
    onChanged();
  }

  async function resolve(action: "sent" | "skipped" | "unreachable") {
    if (busy) return;
    setBusy(true);
    const error = await sendAction(invitation.id, action);
    setBusy(false);
    if (error) {
      onError(t("error.action"));
      return;
    }
    onChanged();
  }

  return (
    <article className="space-y-5 rounded-2xl border border-line-soft bg-surface p-5 sm:p-6">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-display text-2xl font-semibold text-ink">@{username}</p>
        <p className="text-sm text-muted">{t("phone.position", { current: position, total })}</p>
      </header>

      <div className="space-y-2">
        <label htmlFor="phone-message" className="text-sm font-medium text-muted">
          {t("phone.message")}
        </label>
        <textarea
          id="phone-message"
          ref={textRef}
          readOnly
          value={invitation.message}
          rows={5}
          className="w-full rounded-xl bg-surface-2 p-4 text-base text-ink ring-1 ring-line-soft"
        />
        {copyBlocked && <p className="text-sm text-bad">{t("phone.greetingOnly")}</p>}
        {invitation.error_message && (
          <Notice tone="bad">
            <p className="text-sm">{invitation.error_message}</p>
          </Notice>
        )}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
        <button
          type="button"
          onClick={() => void sendAdb()}
          disabled={copyBlocked || busy}
          className={`${BTN_PRIMARY} min-h-12 text-base`}
        >
          {t("phone.sendAdb")}
        </button>
      </div>

      {invitation.status === "opened" && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <button
              type="button"
              onClick={() => void resolve("sent")}
              disabled={busy}
              className={`${BTN_PRIMARY} min-h-12 text-base`}
            >
              {t("phone.sent")}
            </button>
            <button
              type="button"
              onClick={() => void resolve("skipped")}
              disabled={busy}
              className={`${BTN_GHOST} min-h-12 text-base`}
            >
              {t("phone.skip")}
            </button>
            <button
              type="button"
              onClick={() => void resolve("unreachable")}
              disabled={busy}
              className={`${BTN_GHOST} min-h-12 text-base`}
            >
              {t("phone.unreachable")}
            </button>
          </div>
        </div>
      )}

      {invitation.status === "ready" && (
        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => void resolve("skipped")}
            disabled={busy}
            className={`${BTN_GHOST} min-h-12 text-base`}
          >
            {t("phone.skip")}
          </button>
          <button
            type="button"
            onClick={() => void resolve("unreachable")}
            disabled={busy}
            className={`${BTN_GHOST} min-h-12 text-base`}
          >
            {t("phone.unreachable")}
          </button>
        </div>
      )}
      <p className="text-xs text-muted">{t("phone.nextHint")}</p>
    </article>
  );
}

export default function PhonePage() {
  const { t } = useI18n();
  const { data, failed, refresh } = useInvitationsFeed(2000);
  const [error, setError] = useState<string | null>(null);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);

  async function undo() {
    if (undoBusy) return;
    setUndoBusy(true);
    const code = await undoLastAction();
    setUndoBusy(false);
    setUndoMessage(code ? t("action.undo.none") : t("action.undo.done"));
    refresh();
  }

  const phone = data?.phone;
  const total = phone ? phone.ready + phone.opened + phone.done : 0;

  return (
    <main className="mx-auto w-full max-w-[760px] flex-1 space-y-6 px-4 py-8 sm:px-6">
      <header className="space-y-2">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">{t("phone.title")}</h1>
        <p className="text-sm text-muted">{t("phone.subtitle")}</p>
        <p className="text-xs text-muted">{t("phone.usbHint")}</p>
        {phone && <p className="text-sm text-muted">{t("phone.counts", { ready: phone.ready, done: phone.done })}</p>}
        {failed && <p className="text-sm text-bad">{t("error.network")}</p>}
      </header>

      {error && (
        <Notice tone="bad">
          <p role="alert">{error}</p>
        </Notice>
      )}

      {data && !phone?.current && (
        <Notice tone="info" title={t("phone.empty.title")}>
          <p>{t("phone.empty.body")}</p>
        </Notice>
      )}

      {phone?.current && (
        <CurrentCard
          key={phone.current.id}
          invitation={phone.current}
          position={phone.done + 1}
          total={total}
          onChanged={refresh}
          onError={setError}
        />
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void undo()} disabled={undoBusy} className={`${BTN_GHOST} min-h-12 text-base`}>
          {t("action.undo")}
        </button>
        {undoMessage && <p role="status" className="text-sm text-muted">{undoMessage}</p>}
      </div>
    </main>
  );
}
