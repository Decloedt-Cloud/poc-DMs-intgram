import { getAdbPath, listPhoneConnections } from "./adb";
import { adbPhoneDriver, isPhoneBusy } from "./phone-driver";
import type { Store } from "./store";

export type WaveSend = {
  id: number;
  username: string;
  serial: string;
  ok: boolean;
  message?: string;
};

export type ParallelWave =
  | { ok: true; phones: string[]; results: WaveSend[]; remaining: number }
  | { ok: false; code: "busy" | "device_error"; message: string };

/** Un créateur différent par téléphone, envoyés en même temps. `ids` limite l'envoi à cette liste. */
export async function sendParallelWave(store: Store, now: Date, ids?: number[]): Promise<ParallelWave> {
  const listed = listPhoneConnections(getAdbPath());
  if (!listed.ok) return { ok: false, code: "device_error", message: listed.check.message };
  if (listed.phones.some((phone) => isPhoneBusy(phone.serial))) {
    return { ok: false, code: "busy", message: "Un envoi est déjà en cours sur un de ces téléphones." };
  }

  const claimed = ids
    ? store.claimIds(ids, listed.phones.length, now)
    : store.claimReady(listed.phones.length, now);
  const results = await Promise.all(
    claimed.map(async (invitation, index) => {
      const phone = listed.phones[index];
      const sent = await adbPhoneDriver.sendMessage(invitation.username, invitation.message, phone);
      if (!sent.ok) {
        if (sent.message.includes("paramètres de sécurité")) {
          store.releaseClaim(invitation.id, sent.message);
        } else {
          store.transition(invitation.id, "unreachable", now, { errorMessage: sent.message });
        }
        return {
          id: invitation.id,
          username: invitation.username,
          serial: phone.serial,
          ok: false,
          message: sent.message,
        };
      }
      const done = store.transition(invitation.id, "sent", now);
      return {
        id: invitation.id,
        username: invitation.username,
        serial: phone.serial,
        ok: done.ok,
        message: done.ok ? undefined : "transition_failed",
      };
    }),
  );

  const stillReady = ids
    ? ids.filter((id) => store.getInvitation(id)?.status === "ready").length
    : store.currentForPhone(now).ready;

  return {
    ok: true,
    phones: listed.phones.map((phone) => phone.serial),
    results,
    remaining: stillReady,
  };
}
