"use client";

import { useEffect, useRef, useState } from "react";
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
  locked,
}: {
  invitation: Invitation;
  position: number;
  total: number;
  onChanged: () => void;
  onError: (message: string) => void;
  locked: boolean;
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
          disabled={copyBlocked || busy || locked}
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

type WaveRow = { id: number; username: string; serial: string; ok: boolean; message?: string };

export default function PhonePage() {
  const { t } = useI18n();
  const { data, failed, refresh } = useInvitationsFeed(2000);
  const [error, setError] = useState<string | null>(null);
  const [undoMessage, setUndoMessage] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const [phones, setPhones] = useState<string[] | null>(null);
  const [running, setRunning] = useState(false);
  const [wave, setWave] = useState<WaveRow[] | null>(null);
  const [parallelNote, setParallelNote] = useState<string | null>(null);
  const [autoApi, setAutoApi] = useState(true);
  const stopRef = useRef(false);
  const runningRef = useRef(false);
  const autoRef = useRef(true);

  const apiReadyIds = (data?.invitations ?? [])
    .filter((invitation) => invitation.source === "api" && invitation.status === "ready")
    .map((invitation) => invitation.id);

  useEffect(() => {
    let cancelled = false;
    async function loadPhones() {
      try {
        const res = await fetch("/api/phone/devices", { cache: "no-store" });
        const json = (await res.json()) as { phones?: string[] };
        if (!cancelled) setPhones(json.phones ?? []);
      } catch {
        if (!cancelled) setPhones([]);
      }
    }
    void loadPhones();
    const timer = setInterval(() => void loadPhones(), 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  async function sendParallel(ids?: number[]) {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    setRunning(true);
    setError(null);
    setParallelNote(null);
    try {
      while (!stopRef.current) {
        const res = await fetch("/api/phone/send-parallel", {
          method: "POST",
          headers: ids ? { "Content-Type": "application/json" } : undefined,
          body: ids ? JSON.stringify({ ids }) : undefined,
          cache: "no-store",
        });
        const json = (await res.json()) as {
          status: string;
          message?: string;
          phones?: string[];
          results?: WaveRow[];
          remaining?: number;
        };
        if (json.phones) setPhones(json.phones);
        if (json.status !== "ok") {
          setError(json.message || t("error.action"));
          break;
        }
        setWave(json.results ?? []);
        refresh();
        if (!json.results || json.results.length === 0 || json.remaining === 0) {
          setParallelNote(t("phone.parallelDone"));
          break;
        }
        if (ids) {
          ids = ids.filter((id) => !(json.results ?? []).some((row) => row.id === id && row.ok));
          if (ids.length === 0) {
            setParallelNote(t("phone.parallelDone"));
            break;
          }
        }
      }
    } catch {
      setError(t("error.network"));
    } finally {
      runningRef.current = false;
      setRunning(false);
      refresh();
    }
  }

  useEffect(() => {
    if (!autoRef.current || runningRef.current || !phones?.length || apiReadyIds.length === 0) return;
    void sendParallel(apiReadyIds);
    // L'envoi ne repart que lorsque la liste des créateurs API prêts change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoApi, phones, apiReadyIds.join(",")]);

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
        <p className="text-sm text-muted">
          {phones === null
            ? t("common.loading")
            : phones.length === 0
              ? t("phone.phonesMissing")
              : t("phone.phonesConnected", { count: phones.length })}
        </p>
        <label className="flex items-center gap-2 pt-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={autoApi}
            onChange={(event) => {
              autoRef.current = event.target.checked;
              setAutoApi(event.target.checked);
            }}
          />
          {t("phone.autoApi")}
        </label>
        {autoApi && apiReadyIds.length > 0 && !running && (
          <p className="text-sm text-muted">{t("phone.autoApi.wait", { count: apiReadyIds.length })}</p>
        )}
        <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
          {running ? (
            <button type="button" onClick={() => { stopRef.current = true; }} className={`${BTN_GHOST} min-h-12 text-base`}>
              {t("phone.stopParallel")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sendParallel()}
              disabled={phones !== null && phones.length === 0}
              className={`${BTN_PRIMARY} min-h-12 text-base`}
            >
              {t("phone.sendParallel")}
            </button>
          )}
        </div>
        {running && wave && wave.length > 0 && (
          <p className="text-sm text-ink">{t("phone.parallelRunning", { names: wave.map((row) => `@${row.username}`).join(", ") })}</p>
        )}
        {parallelNote && <p className="text-sm text-muted">{parallelNote}</p>}
        {wave && wave.some((row) => !row.ok) && (
          <Notice tone="bad">
            {wave
              .filter((row) => !row.ok)
              .map((row) => (
                <p key={row.id} className="text-sm">
                  @{row.username} : {row.message}
                </p>
              ))}
          </Notice>
        )}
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
          locked={running}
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
