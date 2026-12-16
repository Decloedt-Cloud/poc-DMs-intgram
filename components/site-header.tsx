"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "./i18n-provider";
import ConnectionCard from "./connection-card";
import ThemeToggle from "./theme-toggle";

const LINKS = [
  { href: "/", key: "nav.home" },
  { href: "/campaign", key: "nav.campaign" },
  { href: "/messages", key: "nav.messages" },
] as const;

/** Barre haute fine : marque, navigation, thème, langue et compte connecté. */
export default function SiteHeader() {
  const { t, lang, setLang } = useI18n();
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-40 border-b border-line-soft bg-canvas/95 backdrop-blur">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:px-6 lg:h-14 lg:flex-nowrap lg:px-8">
        <Link href="/" className="flex items-center gap-2 rounded-lg font-display text-base font-semibold tracking-tight text-ink">
          <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-accent" />
          {t("brand.name")}
        </Link>

        {/* Sous 1024 px, la navigation passe sur sa propre ligne pleine largeur. */}
        <nav aria-label={t("nav.main")} className="order-3 flex w-full items-center gap-1 overflow-x-auto lg:order-none lg:w-auto lg:flex-1">
          {LINKS.map((link) => {
            const active = pathname === link.href;
            return (
              <Link
                key={link.href}
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-11 shrink-0 items-center rounded-lg px-3 text-sm font-medium transition duration-150 ${
                  active ? "bg-surface-2 text-ink" : "text-muted hover:text-ink"
                }`}
              >
                {t(link.key)}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <div role="group" aria-label={t("nav.lang")} className="flex overflow-hidden rounded-xl border border-line-soft text-xs font-semibold">
            {(["fr", "en"] as const).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                aria-pressed={lang === code}
                className={`flex min-h-11 min-w-11 items-center justify-center px-3 transition duration-150 ${
                  lang === code ? "bg-ink text-canvas" : "text-muted hover:text-ink"
                }`}
              >
                {code.toUpperCase()}
              </button>
            ))}
          </div>
          <ConnectionCard />
        </div>
      </div>
    </header>
  );
}
