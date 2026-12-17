"use client";

import { useCallback, useEffect, useState } from "react";
import type { Invitation, Stats } from "@/lib/store";

export type PhoneState = { current: Invitation | null; ready: number; opened: number; done: number };

export type FeedData = {
  invitations: Invitation[];
  stats: Stats;
  phone: PhoneState;
};

/** Interroge la file toutes les `intervalMs` ms. Les mises à jour d'état passent par des callbacks. */
export function useInvitationsFeed(intervalMs = 2000) {
  const [data, setData] = useState<FeedData | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(() => {
    fetch("/api/invitations", { cache: "no-store" })
      .then((res) => res.json() as Promise<{ status: string } & FeedData>)
      .then((json) => {
        if (json.status !== "ok") throw new Error("bad response");
        setData({ invitations: json.invitations, stats: json.stats, phone: json.phone });
        setFailed(false);
      })
      .catch(() => setFailed(true));
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, intervalMs);
    return () => clearInterval(timer);
  }, [refresh, intervalMs]);

  return { data, failed, refresh };
}

/** Envoie une action sur une invitation ; renvoie le code d'erreur ou null. */
export async function sendAction(id: number, action: string, note?: string): Promise<string | null> {
  try {
    const res = await fetch(`/api/invitations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, note }),
      cache: "no-store",
    });
    const json = (await res.json()) as { status: string; code?: string };
    return json.status === "ok" ? null : (json.code ?? "error");
  } catch {
    return "network";
  }
}

/** Envoie l'invitation automatiquement via le téléphone connecté (ADB). */
export async function sendAdbAction(id: number): Promise<string | null> {
  try {
    const res = await fetch("/api/phone/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
      cache: "no-store",
    });
    const json = (await res.json()) as { status: string; code?: string; message?: string };
    return json.status === "ok" ? null : (json.message || json.code || "error");
  } catch {
    return "network";
  }
}

export async function undoLastAction(): Promise<string | null> {
  try {
    const res = await fetch("/api/invitations/undo", { method: "POST", cache: "no-store" });
    const json = (await res.json()) as { status: string; code?: string };
    return json.status === "ok" ? null : (json.code ?? "error");
  } catch {
    return "network";
  }
}
