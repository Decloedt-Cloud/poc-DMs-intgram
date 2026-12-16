"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useI18n } from "./i18n-provider";
import { Avatar } from "./ui";
import type { ProfileResponse, SuggestionItem, SuggestionsResponse } from "@/lib/types";
import {
  LatestRequest,
  RATE_LIMIT_COOLDOWN_MS,
  SUGGEST_MIN_CHARS,
  VERIFY_DELAY_MS,
  VERIFY_MIN_CHARS,
  nextActiveIndex,
  validateSearchUsername,
} from "@/lib/search-policy";

type OkProfile = Extract<ProfileResponse, { status: "ok" }>;

type ProfileView =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; data: OkProfile }
  | { kind: "rate_limited" }
  | { kind: "error" };

type Option = { username: string; source: "recent" | "tester" | "profile" };

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** Lance la recherche du messaging_id pour le compte choisi. */
  onSelect: (username: string) => void;
};

const LISTBOX_ID = "search-listbox";
const HINT_ID = "search-hint";
const optionId = (index: number) => `search-option-${index}`;

const ICON_BOLT = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor"><path d="M9 1 3 9h4l-1 6 6-8H8z" /></svg>
);
const ICON_CHECK = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="M3.5 8.5l3 3 6-7" /></svg>
);
const ICON_QUESTION = (
  <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="8" cy="8" r="6.5" /><path d="M6.2 6.3a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.4" /><circle cx="8" cy="11.6" r=".6" fill="currentColor" /></svg>
);

function normalizeQuery(raw: string): string {
  return raw.trim().replace(/^@/, "").toLowerCase();
}

/** Met en évidence les lettres trouvées dans le texte. */
function highlight(text: string, query: string): ReactNode {
  if (query === "") return text;
  const index = text.toLowerCase().indexOf(query);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark className="rounded bg-accent/30 text-ink">{text.slice(index, index + query.length)}</mark>
      {text.slice(index + query.length)}
    </>
  );
}

/** Photo de profil, ou initiales si elle manque ou ne charge pas. */
function PhotoAvatar({ name, username, url }: { name: string | null; username: string; url: string | null }) {
  const [broken, setBroken] = useState(false);
  if (url !== null && !broken) {
    return (
      // Avatar distant Instagram : next/image exigerait une liste de domaines distants.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        width={44}
        height={44}
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-line-soft"
      />
    );
  }
  return <Avatar label={name ?? username} size={44} />;
}

function Badge({ tone, icon, label, tip }: { tone: string; icon: ReactNode; label: string; tip?: string }) {
  return (
    <span title={tip} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${tone}`}>
      <span aria-hidden="true">{icon}</span>
      <span>{label}</span>
      {tip && <span className="sr-only">{tip}</span>}
    </span>
  );
}

/**
 * Champ de recherche avec suggestions (pattern combobox ARIA).
 * Suggestions locales dès 2 caractères ; vérification du username exact après 600 ms
 * (3 caractères minimum) ; une limite Meta suspend la vérification seulement.
 */
export default function SearchCombobox({ value, onChange, onSelect }: Props) {
  const { t, lang } = useI18n();
  const [suggestions, setSuggestions] = useState<SuggestionItem[]>([]);
  const [profile, setProfile] = useState<ProfileView>({ kind: "idle" });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [suspended, setSuspended] = useState(false);
  const [suggestRequest] = useState(() => new LatestRequest());
  const [profileRequest] = useState(() => new LatestRequest());
  const verifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const query = normalizeQuery(value);
  const candidate = validateSearchUsername(value);
  const showProfile = candidate !== null && candidate.length >= VERIFY_MIN_CHARS;

  useEffect(() => {
    return () => {
      if (verifyTimer.current) clearTimeout(verifyTimer.current);
      if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
      suggestRequest.cancel();
      profileRequest.cancel();
    };
  }, [suggestRequest, profileRequest]);

  async function loadSuggestions(raw: string) {
    const q = normalizeQuery(raw);
    if (q !== "" && q.length < SUGGEST_MIN_CHARS) {
      suggestRequest.cancel();
      setSuggestions([]);
      return;
    }
    const signal = suggestRequest.begin();
    try {
      const res = await fetch(`/api/suggestions?q=${encodeURIComponent(q)}`, { cache: "no-store", signal });
      const data = (await res.json()) as SuggestionsResponse;
      if (suggestRequest.isCurrent(signal)) setSuggestions(data.suggestions);
    } catch {
      if (suggestRequest.isCurrent(signal)) setSuggestions([]);
    }
  }

  function suspendVerification() {
    setSuspended(true);
    if (cooldownTimer.current) clearTimeout(cooldownTimer.current);
    cooldownTimer.current = setTimeout(() => setSuspended(false), RATE_LIMIT_COOLDOWN_MS);
  }

  async function verify(username: string) {
    const signal = profileRequest.begin();
    try {
      const res = await fetch(`/api/profile?username=${encodeURIComponent(username)}`, { cache: "no-store", signal });
      const data = (await res.json()) as ProfileResponse;
      if (!profileRequest.isCurrent(signal)) return;
      if (data.status !== "ok") {
        setProfile({ kind: "error" });
      } else if (data.rateLimited) {
        suspendVerification();
        setProfile({ kind: "rate_limited" });
      } else {
        setProfile({ kind: "done", data });
      }
    } catch {
      if (profileRequest.isCurrent(signal)) setProfile({ kind: "error" });
    }
  }

  function scheduleVerify(raw: string) {
    if (verifyTimer.current) clearTimeout(verifyTimer.current);
    const username = validateSearchUsername(raw);
    if (username === null || username.length < VERIFY_MIN_CHARS || suspended) {
      profileRequest.cancel();
      setProfile({ kind: "idle" });
      return;
    }
    setProfile({ kind: "loading" });
    verifyTimer.current = setTimeout(() => void verify(username), VERIFY_DELAY_MS);
  }

  function handleChange(next: string) {
    onChange(next);
    setOpen(true);
    setActive(-1);
    void loadSuggestions(next);
    scheduleVerify(next);
  }

  function clear() {
    onChange("");
    setSuggestions([]);
    setActive(-1);
    setProfile({ kind: "idle" });
    if (verifyTimer.current) clearTimeout(verifyTimer.current);
    profileRequest.cancel();
    inputRef.current?.focus();
  }

  // Options navigables : suggestions locales, puis le compte vérifié (dernier).
  const doneProfile = showProfile && profile.kind === "done" && profile.data.profileStatus !== "error" ? profile.data : null;
  const options: Option[] = [
    ...suggestions.map((s) => ({ username: s.username, source: s.source })),
    ...(doneProfile && candidate ? [{ username: candidate, source: "profile" as const }] : []),
  ];
  const profileIndex = doneProfile ? suggestions.length : -1;

  function choose(option: Option) {
    onChange(option.username);
    setOpen(false);
    setActive(-1);
    onSelect(option.username);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      setActive((current) => nextActiveIndex(current, options.length, event.key));
      return;
    }
    if (event.key === "Enter" && active >= 0 && options[active]) {
      // Enter choisit l'option active ; sans option active, le formulaire est soumis normalement.
      event.preventDefault();
      choose(options[active]);
      return;
    }
    if (event.key === "Escape" && open) {
      event.preventDefault();
      setOpen(false);
      setActive(-1);
    }
  }

  const rowClass = (index: number) =>
    `flex min-h-14 cursor-pointer items-center gap-3 rounded-xl px-2 py-2 transition duration-150 motion-reduce:transition-none ${
      index === active ? "bg-surface-2 ring-1 ring-accent/60" : "hover:bg-surface-2"
    }`;

  const compact = new Intl.NumberFormat(lang === "fr" ? "fr-FR" : "en-US", { notation: "compact", maximumFractionDigits: 1 });

  return (
    <div
      className={`relative ${
        open
          ? "max-sm:fixed max-sm:inset-0 max-sm:z-50 max-sm:flex max-sm:flex-col max-sm:gap-3 max-sm:overflow-y-auto max-sm:bg-canvas max-sm:p-4"
          : ""
      }`}
    >
      <label htmlFor="search-combobox" className="mb-2 block text-sm font-medium text-muted">
        {t("search.label")}
      </label>
      <div className="relative">
        <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted">
          <circle cx="9" cy="9" r="6" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M13.5 13.5 18 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        <input
          id="search-combobox"
          ref={inputRef}
          type="text"
          name="username"
          role="combobox"
          aria-expanded={open}
          aria-controls={LISTBOX_ID}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? optionId(active) : undefined}
          aria-describedby={HINT_ID}
          value={value}
          onChange={(e) => handleChange(e.target.value)}
          onFocus={() => {
            setOpen(true);
            if (normalizeQuery(value) === "") void loadSuggestions("");
          }}
          onBlur={() => {
            setOpen(false);
            setActive(-1);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t("search.placeholder")}
          autoComplete="off"
          spellCheck={false}
          className="h-14 w-full rounded-2xl bg-surface-2 pl-12 pr-14 text-base text-ink placeholder:text-muted outline-none ring-1 ring-line-soft transition duration-150 focus:ring-2 focus:ring-accent motion-reduce:transition-none"
        />
        {value !== "" && (
          <button
            type="button"
            aria-label={t("search.combo.clear")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-muted transition duration-150 hover:bg-surface hover:text-ink"
          >
            <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
          </button>
        )}
      </div>
      <p id={HINT_ID} className="mt-2 text-xs text-muted">{t("search.combo.hint")}</p>

      {open && (
        <div className="mt-2 rounded-2xl border border-line-soft bg-surface p-2 shadow-2xl shadow-black/30 max-sm:flex max-sm:min-h-0 max-sm:flex-1 max-sm:flex-col max-sm:overflow-y-auto sm:absolute sm:left-0 sm:right-0 sm:z-30">
          <div className="flex items-center justify-between sm:hidden">
            <span className="px-2 text-sm font-semibold text-ink">{t("search.combo.listLabel")}</span>
            <button type="button" onClick={() => setOpen(false)} className="min-h-11 min-w-11 rounded-full px-3 text-sm font-medium text-ink">
              {t("search.combo.close")}
            </button>
          </div>

          <ul id={LISTBOX_ID} role="listbox" aria-label={t("search.combo.listLabel")} className="space-y-1">
            {suggestions.length > 0 && (
              <li role="presentation" className="px-2 pt-1 text-xs font-semibold uppercase tracking-wide text-muted">
                {t("search.combo.recent")}
              </li>
            )}
            {suggestions.map((item, index) => (
              <li
                key={`${item.source}-${item.username}`}
                id={optionId(index)}
                role="option"
                aria-selected={index === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(options[index])}
                className={rowClass(index)}
              >
                <Avatar label={item.username} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-ink">@{highlight(item.username, query)}</p>
                  <p className="text-xs text-muted">
                    {item.source === "tester" ? t("search.combo.sourceTester") : t("search.combo.sourceRecent")}
                  </p>
                </div>
              </li>
            ))}

            {showProfile && (
              <li role="presentation" className="px-2 pt-2 text-xs font-semibold uppercase tracking-wide text-muted">
                {t("search.combo.instagram")}
              </li>
            )}
            {showProfile && (profile.kind === "idle" || profile.kind === "loading") && (
              <li role="presentation" aria-hidden="true" className="flex items-center gap-3 px-2 py-2">
                <span className="h-11 w-11 animate-pulse rounded-full bg-surface-2 motion-reduce:animate-none" />
                <span className="h-4 w-40 animate-pulse rounded bg-surface-2 motion-reduce:animate-none" />
              </li>
            )}
            {doneProfile && candidate && (
              <li
                id={optionId(profileIndex)}
                role="option"
                aria-selected={profileIndex === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(options[profileIndex])}
                className={rowClass(profileIndex)}
              >
                <PhotoAvatar name={doneProfile.profile?.name ?? null} username={candidate} url={doneProfile.profile?.profilePictureUrl ?? null} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-ink">@{highlight(candidate, query)}</p>
                  {doneProfile.profile?.name && <p className="truncate text-sm text-muted">{doneProfile.profile.name}</p>}
                  {doneProfile.profile?.followersCount != null && (
                    <p className="text-xs text-muted">
                      {t("search.combo.followers", { count: compact.format(doneProfile.profile.followersCount) })}
                    </p>
                  )}
                  {doneProfile.profileStatus === "permission_missing" && doneProfile.permission && (
                    <p className="text-xs text-warn">{t("search.combo.permission", { permission: doneProfile.permission })}</p>
                  )}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {doneProfile.dmAvailable === true && (
                    <Badge tone="bg-ok/15 text-ok" icon={ICON_BOLT} label={t("search.combo.dm")} />
                  )}
                  {doneProfile.profile !== null && (
                    <Badge tone="bg-info/15 text-info" icon={ICON_CHECK} label={t("search.combo.pro")} />
                  )}
                  {doneProfile.profile === null && doneProfile.profileStatus === "not_found" && (
                    <Badge tone="bg-surface text-muted ring-1 ring-line-soft" icon={ICON_QUESTION} label={t("search.combo.unknown")} tip={t("search.combo.unknownTip")} />
                  )}
                </div>
              </li>
            )}
            {showProfile && profile.kind === "error" && (
              <li role="presentation" className="px-2 py-2 text-sm text-bad">{t("search.combo.error")}</li>
            )}
            {showProfile && profile.kind === "done" && profile.data.profileStatus === "error" && (
              <li role="presentation" className="px-2 py-2 text-sm text-bad">{t("search.combo.error")}</li>
            )}
            {showProfile && profile.kind === "rate_limited" && (
              <li role="presentation" className="px-2 py-2 text-sm text-warn">{t("search.combo.suspended")}</li>
            )}
            {suspended && profile.kind !== "rate_limited" && (
              <li role="presentation" className="px-2 py-2 text-xs text-warn">{t("search.combo.suspended")}</li>
            )}
            {query.length >= SUGGEST_MIN_CHARS && options.length === 0 && profile.kind !== "loading" && profile.kind !== "idle" && (
              <li role="presentation" className="px-2 py-3 text-sm text-muted">{t("search.combo.noSuggestion")}</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
