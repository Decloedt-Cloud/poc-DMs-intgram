# Wayo Ads · Invitations par téléphone

Outil local pour préparer des invitations Instagram et les envoyer **à la main**, depuis un téléphone branché en USB.
Le PC prépare la file et suit les statuts ; le téléphone affiche un créateur à la fois. L'envoi est toujours fait par l'opérateur dans Instagram.

## Fonctionnement

- **Ordinateur (`/`)** : ajout unitaire ou par lot (un créateur par ligne, format `nom` ou `nom | détail`), modèle avec `{{username}}` et `{{detail}}`, aperçu et édition par créateur, file actualisée toutes les 2 s, envoyés aujourd'hui, taux de réponse, export CSV et annulation de la dernière action.
- **Téléphone (`/telephone`)** : un créateur à la fois. « Copier et ouvrir Instagram » copie d'abord le message ; seulement si la copie réussit, la page passe en « Ouvert sur le téléphone » et ouvre `https://ig.me/m/{username}`. Si la copie échoue, Instagram n'est pas ouvert : le texte est sélectionné et vous appuyez sur Ctrl+C.
- Après retour sur la page, trois choix : **Oui, envoyé**, **Passer**, **Injoignable**. Rien ne s'ouvre automatiquement.
- Progression d'une invitation : `Prêt → Ouvert sur le téléphone → Envoyé → A répondu`. Les statuts `Passé`, `Injoignable` et `Ne pas contacter` sortent la ligne du parcours.

## Règles appliquées côté serveur

- Nom normalisé : `nom`, `@nom` ou URL `instagram.com/nom` → minuscules, validé par `^[a-z0-9._]{1,30}$`.
- Refus avec raison : nom invalide, message vide, message trop long (1000 octets), salutation seule, doublon déjà dans la file, créateur contacté depuis moins de 30 jours, créateur `opted_out`.
- Un `opted_out` retire le créateur de toutes ses lignes : il n'est plus proposé sur le téléphone.
- Chaque action est journalisée : « Annuler la dernière action » rétablit l'état précédent (un opt-out est annulé d'un seul coup).

## Lancer

Prérequis : Node.js, `adb` (Android platform-tools) dans le PATH, débogage USB activé sur le téléphone.

```bash
npm install
npm run phone
```

`npm run phone` vérifie qu'`adb` est présent, qu'un seul téléphone est connecté et autorisé, exécute `adb reverse tcp:4000 tcp:4000`, puis lance le serveur sur `127.0.0.1:4000`. Ouvrez ensuite `http://localhost:4000/telephone` sur le téléphone.

Messages d'erreur couverts : `adb` absent, aucun appareil, plusieurs appareils, téléphone non autorisé, téléphone hors ligne.

Sans téléphone : `npm run dev` lance seulement le serveur sur `127.0.0.1:4000`.

## Données (SQLite `data/poc.db`)

- Table `invitations` : `id`, `campaign`, `username`, `message`, `status`, `opened_at`, `sent_at`, `replied_at`, `note`, `error_message`, `created_at`.
- Table `invitation_events` : journal des actions, base de « Annuler la dernière action ».

### Migration depuis l'ancienne version Meta

Au premier démarrage, la base est migrée sans perte :

- L'ancienne table `invitations` (avec `messaging_id`) est renommée en `legacy_invitations`.
- L'historique `dm_history`, `manual_dm` et `outreach_attempts` est renommé en `legacy_*`.
- Les tables contenant des tokens (`connection`, `pending_connections`) et `inbound_signals` sont supprimées.
- La migration est idempotente.

Une copie de la base avant migration est conservée hors dépôt dans `backups/` (ignoré par Git). Le commit `poc-api-meta` contient l'état Meta complet.

## Variables d'environnement

Aucune. Les variables `META_*` de l'ancienne intégration ne sont plus lues. Supprimez-les de `.env.local` : `META_APP_ID`, `META_APP_SECRET`, `META_GRAPH_VERSION`, `META_LOGIN_CONFIG_ID`, `META_LOGIN_MODE`, `META_SANDBOX`, `META_TOKEN_ENCRYPTION_KEY`.

## API matching Wayo Ads

Après le matching, Wayo Ads envoie les créateurs ici. La page Téléphone, si elle est ouverte et qu'un téléphone est branché, les envoie automatiquement.

```http
POST http://127.0.0.1:4000/api/wayo/match
Content-Type: application/json

{
  "campaign": "Wayo Ads",
  "creators": [
    { "username": "ziko.atif_ne", "detail": "Tes reels" },
    { "username": "amine.allam49", "message": "Bonjour amine.allam49, une collaboration ?" }
  ]
}
```

`detail` remplit `{{detail}}` dans le modèle. `message` remplace le modèle pour ce créateur. `"send": false` ajoute la file sans lancer l'envoi.

La réponse `202` contient les identifiants. Le suivi se fait avec `GET /api/wayo/match?ids=1,2`.

## Ce qui n'est pas fait

- **Aucun envoi automatique.** `lib/phone-driver.ts` définit l'interface `PhoneDriver` avec un stub qui renvoie `not_implemented`. L'automatisation de l'application Instagram sur le téléphone (commandes `adb shell input` ou pilotage d'interface) n'est pas implémentée dans ce projet.
- Pas d'API Meta, pas de webhook, pas de cookies ni de mot de passe Instagram.

## Scripts

| Commande | Rôle |
| --- | --- |
| `npm run phone` | Diagnostic adb, tunnel USB, serveur sur 127.0.0.1:4000 |
| `npm run dev` | Serveur de développement sur 127.0.0.1:4000 |
| `npm run build` / `npm start` | Build de production et démarrage |
| `npm test` | Tests (Vitest) |
| `npm run lint` | ESLint |
| `npm run cold-dm` | Worker d'envoi automatique de cold DMs (`scripts/cold-dm-worker.ts`) |

## Envoi automatique — worker cold DM

Un worker isolé (`scripts/cold-dm-worker.ts`, pilotable avec `npm run cold-dm`) automatise les envois de DM autour de la base SQLite existante (`invitations` et `invitation_events`), sans toucher à l'application Next.js ni aux tests existants.

### Principe

À chaque exécution, le worker sélectionne uniquement les invitations éligibles :

- statut `ready`
- username normalisé (`^[a-z0-9._]{1,30}$`) et absent des lignes `opted_out`
- créateur non contacté (`sent` / `replied`) dans les 30 derniers jours
- message non vide, non réduit à une simple salutation et de longueur valide

Puis, pour chaque invitation sélectionnée :

1. le statut passe à `opened` (`opened_at` renseigné) et l'action est journalisée dans `invitation_events` ;
2. l'exécuteur configuré est appelé avec `{ id, username, message, campaign }` ;
3. succès → le statut passe à `sent` (`sent_at` renseigné, `error_message = NULL`) et l'action est journalisée ;
4. échec ou compte injoignable → le statut passe à `unreachable` (ou `skipped`), `error_message` est renseigné et l'action est journalisée, afin que le bouton « Annuler la dernière action » reste fonctionnel.

Toutes les transitions passent par `store.transition`, donc l'annulation de la dernière action reste cohérente après une exécution du worker.

### Garde-fous d'exécution

- `--limit N` : nombre maximum d'invitations traitées par exécution (défaut : 50).
- `--delay N` : pause en secondes entre deux traitements.
- `--dry-run` : simule la sélection et les transitions sans modifier la base ni appeler l'exécuteur.
- Arrêt immédiat de la boucle si l'exécuteur signale un blocage (`code: "blocked"`), lève une exception ou crash.

### Lancer

1. Simulation (rien n'est envoyé, base non modifiée) :
   ```bash
   npm run cold-dm -- --dry-run --limit 20
   ```
2. Avec un exécuteur externe (ex. `scripts/dm-runner.js` recevant le JSON sur stdin et répondant `{ "ok": true }` ou `{ "ok": false, "code": "...", "error": "..." }`) :
   ```bash
   COLD_DM_RUNNER="node scripts/dm-runner.js" npm run cold-dm -- --limit 20 --delay 2
   # ou
   npm run cold-dm -- --runner "node scripts/dm-runner.js" --limit 20 --delay 2
   ```

Par défaut (aucun exécuteur configuré), le worker est bloquant : il sélectionne et affiche ce qui aurait été traité, puis s'arrête sans envoyer aucun message.

### Contrat de l'exécuteur

L'exécuteur reçoit `{ id, username, message, campaign }` sur l'entrée standard et doit afficher un JSON sur la sortie standard : `{ "ok": true }` en cas de succès, sinon `{ "ok": false, "code": "...", "error": "..." }`. Le code `blocked` (ou un crash du processus) arrête immédiatement la boucle.

### Sécurité de la base

Au démarrage (partagé par l'application Next.js et le worker via `lib/store.ts`), une migration idempotente vérifie et ajoute si besoin les colonnes `error_message`, `sent_at` et `opened_at` sur `invitations` : elle préserve l'historique existant et ne touche pas aux tables `legacy_*`. Les statuts `ready`, `opened`, `sent`, `replied`, `skipped`, `unreachable` et `opted_out` restent intacts.

## Routine d'exploitation — worker cold DM

### 1. Pré-vérifications avant exécution

- Vérifier que `backups/poc-20261216-072610.db` existe et n'est **jamais** écrasée ni modifiée.
- Ne jamais écrire directement dans `data/poc.db` : travailler sur une copie isolée (ex. `D:\_test-cold-dm\poc-test.db`) ou sur une base dédiée.
- Supprimer ou archiver le dossier de test isolé lorsqu'il n'est plus nécessaire :
  ```powershell
  Remove-Item -Recurse -Force D:\_test-cold-dm
  ```
- Règles de sélection actives (appliquées par le worker) :
  - `status = 'ready'` uniquement,
  - `username` normalisé valide (`^[a-z0-9._]{1,30}$`) et absent des lignes `opted_out`,
  - aucun contact (`sent` / `replied`) avec `sent_at` dans les 30 derniers jours,
  - `message` non vide, non réduit à une simple salutation et de longueur valide.

### 2. Paramètres de cadence et sécurité

- Toujours commencer par `--dry-run` pour valider la sélection sans aucune écriture.
- Utiliser `--limit` pour des petits lots (ex. `--limit 5` ou `--limit 10`).
- Utiliser `--delay` pour espacer les envois (ex. `--delay 2` secondes entre deux traitements).
- Le worker s'arrête immédiatement si l'exécuteur retourne `code: "blocked"`, lève une exception ou crash.
- En cas d'anomalie sur un compte (échec non bloquant), le statut passe à `unreachable` avec `error_message` renseigné, et le worker continue avec l'invitation suivante.

### 3. Contrôle post-run et hygiène du dépôt

Après chaque exécution :

1. Vérifier les colonnes de la ligne traitée :
   ```sql
   SELECT id, username, status, opened_at, sent_at, error_message FROM invitations WHERE id = <id>;
   ```
   Attendu succès : `status = 'sent'`, `opened_at` et `sent_at` renseignés, `error_message` NULL.
   Attendu échec : `status = 'unreachable'`, `opened_at` renseigné, `sent_at` NULL, `error_message` rempli.

2. Vérifier la cohérence de `invitation_events` :
   ```sql
   SELECT id, action, before_json, undone, created_at FROM invitation_events WHERE invitation_id = <id> ORDER BY id ASC;
   ```
   Au moins 2 lignes (`opened` puis `sent` / `unreachable`), `before_json` reflète l'état avant chaque action, `undone = 0`.

3. Tester l'annulation (`undoLast`) pour confirmer que le bouton « Annuler la dernière action » reste fonctionnel.

4. Vérifier l'absence de fichiers temporaires dans le dépôt :
   ```bash
   git status --short
   ```
   Aucun fichier `*.db`, log ou script de runner temporaire ne doit apparaître dans le dépôt.

## Tests

- `invitations-rules` : normalisation des noms, salutations, gabarits, lots.
- `invitations-store` : refus (doublon, 30 jours, `opted_out`), statuts, annulation, file du téléphone, statistiques.
- `invitations-route` : codes HTTP des routes, export CSV.
- `migration` : préservation de l'historique, suppression des tokens, idempotence.
- `phone-bridge` : parsing adb et erreurs de connexion, stub du pilote, copie (3 cas).
- `csv` : échappement et protection contre l'injection de formules.
#   p o c - D M s - i n t g r a m  
 