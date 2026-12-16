import type { CopyDeps } from "./copy";

/** Accès navigateur pour copier : API clipboard, puis textarea temporaire + execCommand. Usage client uniquement. */
export function browserCopyDeps(): CopyDeps {
  return {
    writeText: navigator.clipboard?.writeText
      ? (text: string) => navigator.clipboard.writeText(text)
      : undefined,
    execCopy: (text: string) => {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "0";
      area.style.left = "-9999px";
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, text.length);
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    },
  };
}
