// `npm run phone` : vérifie adb et le téléphone, expose le serveur local au téléphone (adb reverse),
// puis lance le serveur Next.js sur 127.0.0.1:4000. Aucune action n'est faite sur le téléphone lui-même.
import { spawn, spawnSync } from "node:child_process";
import { adbSpawnEnv, reverseArgs, getAdbPath, listPhoneConnections } from "../lib/adb";

const PORT = 4000;
const ADB = getAdbPath();

function runAdb(args: string[]): { stdout: string; stderr: string; status: number | null } | null {
  const result = spawnSync(ADB, args, { encoding: "utf8", env: adbSpawnEnv() });
  if (result.error && (result.error as NodeJS.ErrnoException).code === "ENOENT") return null;
  return { stdout: result.stdout ?? "", stderr: result.stderr ?? "", status: result.status };
}

function fail(message: string): never {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

const listed = listPhoneConnections(ADB);
if (!listed.ok) fail(listed.check.message);

for (const phone of listed.phones) {
  const reverse = runAdb(["-P", String(phone.port), "-s", phone.serial, ...reverseArgs(PORT)]);
  if (!reverse || reverse.status !== 0) {
    fail(`adb reverse a échoué pour ${phone.serial} : ${(reverse?.stderr || "réponse vide").trim()}`);
  }
  console.log(`✔ Téléphone ${phone.serial} connecté et autorisé.`);
}

console.log(`\n✔ ${listed.phones.length} téléphone(s), tunnel adb actif : tcp:${PORT} -> tcp:${PORT}.`);
console.log(`→ Ouvrez sur chaque téléphone : http://localhost:${PORT}/telephone\n`);

const server = spawn(`npx next dev -H 127.0.0.1 -p ${PORT}`, { shell: true, stdio: "inherit" });
server.on("exit", (code) => process.exit(code ?? 0));
