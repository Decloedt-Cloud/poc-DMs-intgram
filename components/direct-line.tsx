import { Avatar } from "./ui";

/**
 * « La ligne directe » : le trajet d'un message de @wayo.ads vers le créateur.
 * Étapes : Prêt (25 %) → Accepté par Meta (50 %) → Réception confirmée (75 %, puis fin de ligne).
 * Seule la barre de progression et l'impulsion animent transform / dashoffset ;
 * la réduction des animations est gérée globalement dans globals.css.
 */
export type LineStage = "idle" | "blocked" | "notice" | "ready" | "sending" | "accepted" | "confirmed" | "failed";

/** Résultat réel d'un envoi hors trajet Instagram (email, simulation) : affiché tel quel. */
export type LineNotice = { tone: "ok" | "info" | "warn" | "bad"; text: string };
export type FailStage = "sending" | "delivery";

export type LineLabels = {
  idle: string;
  blocked: string;
  ready: string;
  sending: string;
  accepted: string;
  confirmed: string;
  notSent: string;
  notReceived: string;
};

type Props = {
  stage: LineStage;
  failStage?: FailStage;
  notice?: LineNotice;
  from: string;
  to: string | null;
  labels: LineLabels;
};

const STATIONS = [0.25, 0.5, 0.75];

function progressOf(stage: LineStage, failStage?: FailStage): number {
  switch (stage) {
    case "idle":
    case "blocked":
    case "notice":
      return 0;
    case "ready":
    case "sending":
      return 0.25;
    case "accepted":
      return 0.5;
    case "confirmed":
      return 1;
    case "failed":
      return failStage === "delivery" ? 0.5 : 0.25;
  }
}

function statusTextOf(stage: LineStage, failStage: FailStage | undefined, labels: LineLabels): string {
  switch (stage) {
    case "idle":
      return labels.idle;
    case "blocked":
      return labels.blocked;
    case "notice":
      return ""; // Le texte du bandeau est annoncé directement par le bandeau.
    case "ready":
      return labels.ready;
    case "sending":
      return labels.sending;
    case "accepted":
      return labels.accepted;
    case "confirmed":
      return labels.confirmed;
    case "failed":
      return failStage === "delivery" ? labels.notReceived : labels.notSent;
  }
}

const BANNER_TONES = {
  warn: { box: "border-warn/40 bg-warn/10", text: "text-warn", dot: "bg-warn" },
  ok: { box: "border-ok/40 bg-ok/10", text: "text-ok", dot: "bg-ok" },
  info: { box: "border-info/40 bg-info/10", text: "text-info", dot: "bg-info" },
  bad: { box: "border-bad/40 bg-bad/10", text: "text-bad", dot: "bg-bad" },
} as const;

export default function DirectLine({ stage, failStage, notice, from, to, labels }: Props) {
  if (stage === "blocked" || (stage === "notice" && notice)) {
    // Pas de trajet à dessiner : l'envoi n'a pas suivi la ligne Instagram.
    const tone = stage === "notice" && notice ? BANNER_TONES[notice.tone] : BANNER_TONES.warn;
    const text = stage === "notice" && notice ? notice.text : labels.blocked;
    return (
      <div role="status" className={`flex items-center gap-3 rounded-xl border px-4 py-3 ${tone.box}`}>
        <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
        <p className={`text-sm font-medium ${tone.text}`}>{text}</p>
      </div>
    );
  }
  const progress = progressOf(stage, failStage);
  const failed = stage === "failed";
  const pulseOn = stage === "sending" || stage === "accepted";
  const destination = to ?? "—";

  return (
    <div className="space-y-3">
      {/* Annonce unique pour les lecteurs d'écran, quelle que soit la mise en page. */}
      <p role="status" className="sr-only">
        {statusTextOf(stage, failStage, labels)}
      </p>

      <div className="hidden items-center gap-3 xl:flex">
        <Endpoint name={from} accent />
        <div className="min-w-0 flex-1">
          <Track vertical={false} progress={progress} failed={failed} failStage={failStage} pulseOn={pulseOn} labels={labels} />
        </div>
        <Endpoint name={destination} />
      </div>

      <div className="flex flex-col xl:hidden">
        <Endpoint name={from} accent vertical />
        <Track vertical progress={progress} failed={failed} failStage={failStage} pulseOn={pulseOn} labels={labels} />
        <Endpoint name={destination} vertical />
      </div>
    </div>
  );
}

function Endpoint({ name, accent = false, vertical = false }: { name: string; accent?: boolean; vertical?: boolean }) {
  return (
    <div className={vertical ? "flex items-center gap-3" : "flex w-20 flex-col items-center gap-1.5 text-center"}>
      <Avatar label={name === "—" ? "?" : name} size={56} accent={accent} />
      <span className="max-w-full truncate text-xs text-muted">{name === "—" ? "—" : `@${name}`}</span>
    </div>
  );
}

function Track({
  vertical,
  progress,
  failed,
  failStage,
  pulseOn,
  labels,
}: {
  vertical: boolean;
  progress: number;
  failed: boolean;
  failStage?: FailStage;
  pulseOn: boolean;
  labels: LineLabels;
}) {
  const pathD = vertical ? "M5 0 V1000" : "M0 5 H1000";
  const viewBox = vertical ? "0 0 10 1000" : "0 0 1000 10";
  const pulseOffset = pulseOn ? -0.46 : 0;
  const cutStyle = vertical
    ? { left: 28, top: `${progress * 100}%`, transform: "translate(-50%, -50%)" }
    : { left: `${progress * 100}%`, top: 6, transform: "translate(-50%, -50%)" };

  return (
    <div className={vertical ? "relative h-60 w-full" : "relative h-14 w-full"}>
      <svg
        aria-hidden="true"
        viewBox={viewBox}
        preserveAspectRatio="none"
        className={vertical ? "absolute left-[22px] top-0 h-full w-3 overflow-visible" : "absolute left-0 top-0 h-3 w-full overflow-visible"}
      >
        {/* Trajet en pointillés : le créateur n'est pas encore relié. */}
        <path d={pathD} pathLength={1} fill="none" strokeWidth={2} strokeLinecap="round" strokeDasharray="0.012 0.018" className="stroke-line-soft" />
        {/* Progression : la ligne se trace jusqu'à l'étape atteinte. */}
        <path
          d={pathD}
          pathLength={1}
          fill="none"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeDasharray="1 1"
          style={{ strokeDashoffset: 1 - progress }}
          className={`${failed ? "stroke-bad" : "stroke-accent"} transition-[stroke-dashoffset] duration-500 ease-out`}
        />
        {/* Impulsion : part de l'expéditeur et s'arrête à « Accepté par Meta », jamais au créateur. */}
        <path
          d={pathD}
          pathLength={1}
          fill="none"
          strokeWidth={4}
          strokeLinecap="round"
          strokeDasharray="0.04 2"
          style={{ strokeDashoffset: pulseOffset, opacity: pulseOn ? 1 : 0 }}
          className="stroke-accent transition-[stroke-dashoffset,opacity] duration-[900ms] ease-in-out"
        />
      </svg>

      {STATIONS.map((fraction, index) => {
        const bad = failed && ((failStage === "sending" && index === 1) || (failStage === "delivery" && index === 2));
        const reached = !bad && progress >= fraction - 1e-6;
        const dotTone = bad ? "bg-bad" : reached ? (index === 2 ? "bg-ok" : "bg-accent") : "bg-canvas ring-2 ring-line-soft";
        const labelTone = bad ? "text-bad" : reached ? "text-ink" : "text-muted";
        const text = bad
          ? failStage === "sending"
            ? labels.notSent
            : labels.notReceived
          : [labels.ready, labels.accepted, labels.confirmed][index];
        const dotStyle = vertical
          ? { left: 28, top: `${fraction * 100}%`, transform: "translate(-50%, -50%)" }
          : { left: `${fraction * 100}%`, top: 6, transform: "translate(-50%, -50%)" };
        const labelStyle = vertical
          ? { left: 48, top: `${fraction * 100}%`, transform: "translateY(-50%)" }
          : { left: `${fraction * 100}%`, top: 24, transform: "translateX(-50%)" };

        return (
          <span key={fraction}>
            <span aria-hidden="true" style={dotStyle} className={`absolute h-3.5 w-3.5 rounded-full ${dotTone}`} />
            <span
              style={labelStyle}
              className={`absolute text-xs font-medium leading-tight ${vertical ? "w-44 text-left" : "w-24 text-center"} ${labelTone}`}
            >
              {text}
            </span>
          </span>
        );
      })}

      {failed && (
        <span
          aria-hidden="true"
          style={cutStyle}
          className="absolute flex h-5 w-5 items-center justify-center rounded-full bg-canvas ring-2 ring-bad"
        >
          <svg viewBox="0 0 10 10" className="h-2.5 w-2.5 text-bad" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
            <path d="M2 2l6 6M8 2L2 8" />
          </svg>
        </span>
      )}
    </div>
  );
}
