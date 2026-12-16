// Copie du message dans le presse-papiers : API moderne, puis secours par textarea + execCommand.
// Pure : les accès au navigateur sont injectés (testable sans DOM).

export type CopyOutcome = "clipboard" | "fallback" | "failed";

export type CopyDeps = {
  /** navigator.clipboard.writeText, absent sur certains navigateurs ou contextes non sécurisés. */
  writeText?: (text: string) => Promise<void>;
  /** Copie par textarea temporaire + document.execCommand("copy") ; renvoie true si réussi. */
  execCopy?: (text: string) => boolean;
};

export async function copyText(text: string, deps: CopyDeps): Promise<CopyOutcome> {
  if (deps.writeText) {
    try {
      await deps.writeText(text);
      return "clipboard";
    } catch {
      // Refus ou erreur de l'API : on essaie le secours.
    }
  }
  if (deps.execCopy) {
    try {
      if (deps.execCopy(text)) return "fallback";
    } catch {
      // Secours indisponible : échec propre, géré par l'appelant.
    }
  }
  return "failed";
}
