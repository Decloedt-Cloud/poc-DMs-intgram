#!/usr/bin/env tsx
/**
 * Runner Cold DM via ADB.
 * Reçoit un payload JSON sur stdin : { id, username, message, campaign }.
 * Répond par un JSON : { ok: true } ou { ok: false, code: "...", error: "..." }.
 */
import { adbPhoneDriver } from "../lib/phone-driver";

async function main() {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
  }
  const input = Buffer.concat(chunks).toString("utf8");
  if (!input.trim()) {
    console.log(JSON.stringify({ ok: false, code: "empty_input", error: "Aucun payload reçu sur stdin" }));
    return;
  }

  try {
    const payload = JSON.parse(input) as { username?: string; message?: string };
    if (!payload.username || !payload.message) {
      console.log(JSON.stringify({ ok: false, code: "invalid_payload", error: "username et message requis" }));
      return;
    }

    const result = await adbPhoneDriver.sendMessage(payload.username, payload.message);
    if (result.ok) {
      console.log(JSON.stringify({ ok: true }));
    } else {
      console.log(JSON.stringify({ ok: false, code: result.code, error: result.message }));
    }
  } catch (err) {
    console.log(JSON.stringify({
      ok: false,
      code: "runner_crash",
      error: err instanceof Error ? err.message : String(err)
    }));
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
