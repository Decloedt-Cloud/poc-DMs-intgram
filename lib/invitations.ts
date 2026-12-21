// Règles pures des invitations : aucun accès réseau ni base. Utilisables côté client comme serveur.

/** Limite d'un message d'invitation (en octets UTF-8). */
export const MESSAGE_MAX_BYTES = 1000;

const GREETINGS = new Set(["bonjour", "bonsoir", "salut", "hello", "hi", "hey", "coucou", "yo", "hola"]);

export type MessageValidation =
  | { ok: true }
  | { ok: false; reason: "empty" | "too_long" | "greeting_only" };

/** Vrai si le texte ne contient que des salutations (et éventuellement le nom du créateur). */
export function isGreetingOnly(text: string, username: string): boolean {
  const cleaned = text.toLowerCase().split(username.toLowerCase()).join(" ").replace(/[^\p{L}\p{N}\s]/gu, " ");
  const words = cleaned.split(/\s+/).filter(Boolean);
  return words.length === 0 || words.every((word) => GREETINGS.has(word));
}

/** Contrôle d'un message avant ajout à la file : vide, trop long, ou salutation seule. */
export function validateMessage(text: string, username: string): MessageValidation {
  if (text.trim() === "") return { ok: false, reason: "empty" };
  if (Buffer.byteLength(text, "utf8") > MESSAGE_MAX_BYTES) return { ok: false, reason: "too_long" };
  if (isGreetingOnly(text, username)) return { ok: false, reason: "greeting_only" };
  return { ok: true };
}

/** Remplace {{username}} et {{detail}} dans un gabarit. */
export function renderTemplate(template: string, vars: { username: string; detail?: string }): string {
  return template.split("{{username}}").join(vars.username).split("{{detail}}").join(vars.detail ?? "");
}

export type BatchLine = { raw: string; detail: string };

/**
 * Lot : une ligne par créateur. Format « nom » ou « nom | détail » (le détail remplace {{detail}}).
 * Les lignes vides sont ignorées. La normalisation du nom se fait ensuite avec normalizeUsername.
 */
export function parseBatch(text: string): BatchLine[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const bar = line.indexOf("|");
      if (bar < 0) return { raw: line, detail: "" };
      return { raw: line.slice(0, bar).trim(), detail: line.slice(bar + 1).trim() };
    });
}

const HEADER_CELL = /^(nom|name|username|user|instagram|créateur|createur|compte)$/i;

function splitCells(line: string, separator: "," | ";"): string[] {
  const cells: string[] = [];
  let current = "";
  let quoted = false;
  for (const char of line) {
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === separator && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Transforme un .txt ou .csv en texte de lot : un créateur par ligne, « nom | détail ».
 * Un en-tête nom/username est ignoré. La virgule ou le point-virgule sépare le détail.
 */
export function importListText(text: string): string {
  const lines = text
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const body = lines.filter((line, index) => {
    if (index !== 0 || line.includes("|")) return true;
    const separator = line.includes(",") ? "," : line.includes(";") ? ";" : null;
    const first = separator ? splitCells(line, separator)[0] : line;
    return !HEADER_CELL.test(first);
  });
  return body
    .map((line) => {
      if (line.includes("|")) return line;
      const separator = line.includes(",") ? "," : line.includes(";") ? ";" : null;
      if (!separator) return line;
      const [raw, ...rest] = splitCells(line, separator);
      const detail = rest.join(separator).trim();
      return detail ? `${raw} | ${detail}` : raw;
    })
    .filter((line) => line.trim() !== "")
    .join("\n");
}

/** Ligne de progression affichée pour chaque invitation (ordre métier). */
export const PROGRESS_STEPS = ["ready", "opened", "sent", "replied"] as const;

/** Index de l'étape atteinte dans PROGRESS_STEPS, ou -1 si l'invitation est sortie du parcours. */
export function progressIndex(status: string): number {
  return (PROGRESS_STEPS as readonly string[]).indexOf(status);
}
