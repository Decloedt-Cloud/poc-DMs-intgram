import type { ReactNode } from "react";
import type { Lang } from "@/lib/i18n";

/** Classes partagées : boutons, champs et notices (thème via tokens CSS). */
export const BTN_PRIMARY =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent-strong px-5 text-sm font-semibold text-accent-ink transition duration-150 hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none";

export const BTN_GHOST =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line-soft px-4 text-sm font-medium text-ink transition duration-150 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none";

export const FIELD =
  "w-full rounded-xl bg-surface-2 px-3 py-2.5 text-ink placeholder:text-muted outline-none ring-1 ring-line-soft transition duration-150 focus:ring-2 focus:ring-accent motion-reduce:transition-none";

/** Initiales d'un nom complet, ou des deux premiers caractères d'un username. */
export function initials(label: string): string {
  const parts = label
    .replace(/^@/, "")
    .replace(/[._]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

/** Avatar à initiales (pas d'image : évite les domaines distants). */
export function Avatar({ label, size = 56, accent = false }: { label: string; size?: number; accent?: boolean }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className={`flex shrink-0 items-center justify-center rounded-full font-display font-semibold ${
        accent ? "bg-accent-strong text-accent-ink" : "bg-surface-2 text-ink ring-1 ring-line-soft"
      }`}
    >
      {initials(label)}
    </span>
  );
}

/** Date lisible : « Aujourd'hui, 16:11 », « Hier, 09:02 » ou « 3 déc., 14:20 ». */
export function formatWhen(
  iso: string | null,
  lang: Lang,
  now: Date,
  labels: { today: string; yesterday: string },
): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const locale = lang === "fr" ? "fr-FR" : "en-GB";
  const time = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return `${labels.today}, ${time}`;
  if (date.toDateString() === yesterday.toDateString()) return `${labels.yesterday}, ${time}`;
  return `${date.toLocaleDateString(locale, { day: "numeric", month: "short" })}, ${time}`;
}

type NoticeTone = "info" | "warn" | "bad";

const NOTICE_TONE: Record<NoticeTone, string> = {
  info: "border-line-soft bg-surface-2",
  warn: "border-warn/40 bg-warn/10",
  bad: "border-bad/40 bg-bad/10",
};

/** Message d'état : le sens passe par le texte, jamais par la couleur seule. */
export function Notice({ tone, title, children }: { tone: NoticeTone; title?: string; children?: ReactNode }) {
  return (
    <div className={`space-y-1.5 rounded-xl border p-4 text-sm text-ink ${NOTICE_TONE[tone]}`}>
      {title && <p className="font-semibold">{title}</p>}
      {children}
    </div>
  );
}
