"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n-provider";
import { Avatar, BTN_GHOST, BTN_PRIMARY } from "./ui";

/** Évènement envoyé quand la connexion change, pour que les autres écrans relisent le statut. */
export const CONNECTION_EVENT = "wayo:connection";

export type ConnectionStatus = {
  connected: boolean;
  sandbox: boolean;
  pageName: string | null;
  igUsername: string | null;
};

type PendingPage = { id: string; name: string; igUsername: string | null; hasInstagram: boolean };

/** Compte Instagram : chip d'en-tête, menu Déconnecter, choix de Page après connexion. */
export default function ConnectionCard() {
  const { t } = useI18n();
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [pending, setPending] = useState<{ id: string; pages: PendingPage[] } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const res = await fetch("/api/auth/status", { cache: "no-store" });
    const data = (await res.json()) as ConnectionStatus & { status: string };
    setStatus({
      connected: data.connected,
      sandbox: data.sandbox,
      pageName: data.pageName,
      igUsername: data.igUsername,
    });
    window.dispatchEvent(new Event(CONNECTION_EVENT));
  }, []);

  useEffect(() => {
    // Lecture des paramètres de retour (?pending=… ou ?connect_error=…), puis nettoyage de l'URL.
    const params = new URLSearchParams(window.location.search);
    const pendingId = params.get("pending");
    const errorKey = params.get("connect_error");
    if (pendingId || errorKey) {
      window.history.replaceState(null, "", window.location.pathname);
    }
    const noticeKey =
      errorKey === "permissions"
        ? `connect.error.permissions|${params.get("missing") ?? ""}`
        : `connect.error.${errorKey}`;
    // Lecture unique des paramètres de retour au montage : un setState synchrone ici est voulu.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (errorKey) { setNotice(noticeKey); setOpen(true); }

    void refresh();

    if (pendingId) {
      fetch(`/api/auth/pending?id=${encodeURIComponent(pendingId)}`, { cache: "no-store" })
        .then((res) => res.json())
        .then((data: { status: string; pages?: PendingPage[]; message?: string }) => {
          if (data.status === "ok" && data.pages) {
            setPending({ id: pendingId, pages: data.pages });
            setOpen(true);
          } else {
            setNotice(data.status === "expired" ? "connect.error.expired" : "connect.error.exchange");
            setOpen(true);
          }
        })
        .catch(() => {
          setNotice("connect.error.exchange");
          setOpen(true);
        });
    }
  }, [refresh]);

  // Fermeture du menu : clic à l'extérieur ou touche Échap.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  async function choose(pageId: string) {
    if (!pending) return;
    setBusy(true);
    try {
      const res = await fetch("/api/auth/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pendingId: pending.id, pageId }),
        cache: "no-store",
      });
      const data = (await res.json()) as { status: string; igUsername?: string | null; pageName?: string };
      if (data.status === "connected") {
        setPending(null);
        setNotice(`connect.connectedOk|${data.igUsername ?? data.pageName ?? ""}`);
        await refresh();
      } else {
        setNotice(null);
        setPending(null);
        setNotice("connect.error.exchange");
      }
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
    setBusy(true);
    try {
      await fetch("/api/auth/disconnect", { method: "POST", cache: "no-store" });
      setPending(null);
      setNotice("connect.disconnected");
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const noticeText = notice
    ? notice.startsWith("connect.connectedOk|")
      ? t("connect.connectedOk", { name: notice.split("|")[1] })
      : notice.startsWith("connect.error.permissions|")
        ? t("connect.error.permissions", { missing: notice.split("|")[1] || "—" })
        : t(notice)
    : null;

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-11 items-center gap-2 rounded-xl border border-line-soft px-2.5 text-sm font-medium text-ink transition duration-150 hover:bg-surface-2"
      >
        <Avatar label={status?.igUsername ?? "?"} size={26} accent={status?.connected === true} />
        <span className="max-w-[9rem] truncate">
          {status?.connected ? `@${status.igUsername ?? "instagram"}` : t("connect.title")}
        </span>
        {status?.sandbox && (
          <span className="rounded-full bg-info/15 px-2 py-0.5 text-[11px] font-semibold text-info">{t("badge.test")}</span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("connect.title")}
          className="absolute right-0 z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] space-y-4 rounded-2xl border border-line-soft bg-surface p-5 shadow-2xl shadow-black/40 max-sm:fixed max-sm:left-4 max-sm:right-4 max-sm:top-16 max-sm:w-auto"
        >
          <h2 className="font-display text-base font-semibold text-ink">{t("connect.title")}</h2>

          {noticeText && <p className="rounded-xl bg-surface-2 p-3 text-sm text-ink">{noticeText}</p>}

          {status === null && <p className="text-sm text-muted">{t("common.loading")}</p>}

          {status && status.connected && (
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wide text-muted">{t("connect.connected")}</p>
                <p className="truncate font-mono text-sm text-ink">
                  {status.igUsername ? `@${status.igUsername}` : "—"}
                  {status.pageName ? ` · ${status.pageName}` : ""}
                </p>
              </div>
              <button type="button" onClick={() => void disconnect()} disabled={busy} className={BTN_GHOST}>
                {t("connect.disconnect")}
              </button>
            </div>
          )}

          {status && !status.connected && !pending && (
            <div className="space-y-3">
              <p className="text-sm text-muted">{t("connect.notConnected")}</p>
              <a href="/api/auth/facebook/start" className={`${BTN_PRIMARY} w-full`}>
                {t("connect.connect")}
              </a>
            </div>
          )}

          {pending && (
            <div className="space-y-3">
              <div>
                <p className="text-sm font-semibold text-ink">{t("connect.pickTitle")}</p>
                <p className="text-xs text-muted">{t("connect.pickHelp")}</p>
              </div>
              <ul className="divide-y divide-line-soft rounded-xl border border-line-soft">
                {pending.pages.map((page) => (
                  <li key={page.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{page.name}</p>
                      <p className="truncate font-mono text-xs text-muted">
                        {page.hasInstagram ? `@${page.igUsername ?? "instagram"}` : t("connect.noInstagram")}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !page.hasInstagram}
                      onClick={() => void choose(page.id)}
                      className={BTN_PRIMARY}
                    >
                      {t("connect.choose")}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
